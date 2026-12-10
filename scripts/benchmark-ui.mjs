import { readdir, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:3000/' },
    output: { type: 'string' },
    revision: { type: 'string' },
    graphics: { type: 'string' },
    profile: { type: 'string' },
    scene: { type: 'string' },
  },
});
if (!values.output || !values.revision) {
  throw new Error('Uso: node scripts/benchmark-ui.mjs --url URL_LOCAL --revision REVISION --output ARCHIVO_JSON');
}

const address = new URL(values.url);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname)
    || address.protocol !== 'http:' || address.username || address.password
    || address.pathname !== '/' || address.search || address.hash) {
  throw new Error('El benchmark requiere la portada en una dirección HTTP de loopback.');
}

const timing = { warmupMs: 1200, sampleMs: 4000, traceMs: 1600 };
const viewports = [
  { name: 'mobile', width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { name: 'desktop', width: 1440, height: 900, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
];
const scenes = [
  { name: 'home_idle', target: '#hero' },
  { name: 'lower_carousel_idle', target: '.sfw-horizontal-container', center: true },
  { name: 'generator_idle', target: '#generator-section', click: '#start-generate-btn' },
];
if (values.graphics && !['low', 'medium', 'high'].includes(values.graphics)) {
  throw new Error('El nivel gráfico debe ser low, medium o high.');
}
const selectedProfiles = values.profile ? viewports.filter(({ name }) => name === values.profile) : viewports;
const selectedScenes = values.scene ? scenes.filter(({ name }) => name === values.scene) : scenes;
if (!selectedProfiles.length || !selectedScenes.length) throw new Error('Perfil o escena de benchmark desconocido.');
const counters = [
  'TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'LayoutCount',
  'RecalcStyleCount', 'JSHeapUsedSize', 'JSHeapTotalSize', 'Nodes', 'JSEventListeners',
];
const traceNames = new Set([
  'Paint', 'PrePaint', 'RasterTask', 'CompositeLayers', 'UpdateLayerTree', 'Commit',
  'ActivateLayerTree', 'DrawFrame', 'BeginFrame', 'SubmitCompositorFrame',
  'LayerTreeHostImpl::DrawLayers', 'UpdateLayoutTree', 'Layout',
]);

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || '/usr/bin/chromium',
});
try {
  const browserCdp = await browser.newBrowserCDPSession();
  const { gpu } = await browserCdp.send('SystemInfo.getInfo');
  const result = {
    schemaVersion: 1,
    revision: values.revision,
    graphics: values.graphics ?? 'default',
    capturedAt: new Date().toISOString(),
    url: address.href,
    environment: {
      chromium: browser.version(),
      node: process.version,
      architecture: process.arch,
      platform: process.platform,
      detectedCpuParallelism: availableParallelism(),
      devDriEntries: await gpuDevices(),
      renderer: gpu.auxAttributes?.glRenderer ?? null,
      gpuDevices: gpu.devices.map(({ vendorId, deviceId, vendorString, deviceString }) => (
        { vendorId, deviceId, vendorString, deviceString }
      )),
      featureStatus: gpu.featureStatus,
    },
    timing,
    results: [],
  };

  for (const profile of selectedProfiles) {
    for (const scene of selectedScenes) {
      const sample = await measure(profile, scene, browserCdp);
      result.results.push(sample);
      console.error(`${profile.name} / ${scene.name}: ${sample.frames.fps} rAF/s, p95 ${sample.frames.p95IntervalMs} ms`);
    }
  }
  await writeFile(resolve(values.output), JSON.stringify(result, null, 2) + '\n');
} finally {
  await browser.close();
}

async function measure(profile, scene, browserCdp) {
  const { name, width, height, deviceScaleFactor, ...emulation } = profile;
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor, ...emulation, reducedMotion: 'no-preference',
  });
  try {
    if (values.graphics) {
      await context.addInitScript(graphics => localStorage.setItem('gisrcorp-graphics', graphics), values.graphics);
    }
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.route(url => url.origin !== address.origin, route => route.abort());
    await page.goto(address.href, { waitUntil: 'load', timeout: 15_000 });
    await page.evaluate(() => document.fonts.ready.then(() => null));
    await position(page, scene);
    await delay(timing.warmupMs);

    const pageCdp = await context.newCDPSession(page);
    await pageCdp.send('Performance.enable', { timeDomain: 'timeTicks' });
    const processBefore = await browserCdp.send('SystemInfo.getProcessInfo');
    const before = await pageMetrics(pageCdp);
    const intervals = await page.evaluate(windowMs => new Promise(done => {
      const frames = [];
      let started;
      let previous;
      function frame(now) {
        started ??= now;
        if (previous !== undefined) frames.push(now - previous);
        previous = now;
        if (now - started < windowMs) requestAnimationFrame(frame);
        else done(frames);
      }
      requestAnimationFrame(frame);
    }), timing.sampleMs);
    const after = await pageMetrics(pageCdp);
    const processAfter = await browserCdp.send('SystemInfo.getProcessInfo');

    const documentState = await inspectDocument(page, scene.target);
    if (!documentState.visible || !documentState.targetInViewport) {
      throw new Error(`La página o el objetivo de la escena ${scene.name} quedó fuera de la vista.`);
    }
    const trace = await captureTrace(browserCdp);
    const duration = intervals.reduce((total, interval) => total + interval, 0);
    const sorted = intervals.toSorted((a, b) => a - b);
    const metrics = Object.fromEntries(counters.map(key => [key,
      before[key] === undefined || after[key] === undefined ? null : round(after[key] - before[key]),
    ]));
    return {
      viewport: { name, width, height, deviceScaleFactor, ...emulation },
      scene: scene.name,
      document: documentState,
      frames: {
        measuredMs: round(duration), intervals: intervals.length, fps: round(1000 * intervals.length / duration),
        p50IntervalMs: round(percentile(sorted, 0.50)), p95IntervalMs: round(percentile(sorted, 0.95)),
        longestIntervalMs: round(sorted.at(-1)),
        over33ms: intervals.filter(interval => interval > 33.34).length,
      },
      chromiumMainThread: {
        delta: metrics,
        taskBusyPercent: metrics.TaskDuration === null ? null : round(100_000 * metrics.TaskDuration / duration),
        end: Object.fromEntries(['JSHeapUsedSize', 'JSHeapTotalSize', 'Nodes', 'JSEventListeners'].map(key => [key, after[key] ?? null])),
      },
      processCpuSeconds: processCpu(processBefore.processInfo, processAfter.processInfo),
      trace: { sampledSeparatelyForMs: timing.traceMs, events: trace },
    };
  } finally {
    await context.close();
  }
}

async function position(page, scene) {
  if (scene.click) await page.locator(scene.click).click();
  const target = page.locator(scene.target).first();
  await target.waitFor({ state: 'visible' });
  if (scene.click || scene.center) {
    await target.evaluate((element, center) => (
      element.scrollIntoView({ behavior: 'instant', block: center ? 'center' : 'start' })
    ), Boolean(scene.center));
  }
}

async function inspectDocument(page, selector) {
  return page.evaluate(targetSelector => {
    const target = document.querySelector(targetSelector);
    const inViewport = element => {
      const rect = element.getBoundingClientRect();
      return rect.x < innerWidth && rect.y < innerHeight && rect.right > 0 && rect.bottom > 0
        && rect.width > 0 && rect.height > 0 && element.checkVisibility({ visibilityProperty: true });
    };
    const animations = document.getAnimations().filter(animation => animation.playState === 'running');
    const targets = new Set(animations.map(animation => animation.effect?.target).filter(node => node instanceof Element));
    return {
      visible: document.visibilityState === 'visible',
      targetInViewport: inViewport(target),
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
      scrollY: Math.round(scrollY),
      elementCount: document.querySelectorAll('*').length,
      runningAnimations: animations.length,
      animatedElements: targets.size,
      animatedElementsInViewport: [...targets].filter(inViewport).length,
    };
  }, selector);
}

async function pageMetrics(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
}

function processCpu(before, after) {
  const initial = new Map(before.map(process => [process.id, process.cpuTime]));
  const totals = {};
  for (const process of after) {
    if (!initial.has(process.id)) continue;
    const name = process.type.toLowerCase();
    totals[name] = (totals[name] ?? 0) + process.cpuTime - initial.get(process.id);
  }
  return Object.fromEntries(Object.entries(totals).map(([name, cpu]) => [name, round(cpu)]));
}

async function captureTrace(cdp) {
  const events = new Map();
  const onData = ({ value }) => {
    for (const { name, ph, dur, pid, tid } of value) {
      if (!traceNames.has(name) || ['E', 'e', 'F'].includes(ph)) continue;
      const aggregate = events.get(name) ?? { count: 0, completeDurationMs: 0, threads: new Set() };
      aggregate.count++;
      aggregate.completeDurationMs += typeof dur === 'number' ? dur / 1000 : 0;
      aggregate.threads.add(`${pid}:${tid}`);
      events.set(name, aggregate);
    }
  };
  const complete = Promise.withResolvers();
  cdp.on('Tracing.dataCollected', onData);
  cdp.once('Tracing.tracingComplete', complete.resolve);
  try {
    await cdp.send('Tracing.start', {
      transferMode: 'ReportEvents',
      traceConfig: { includedCategories: ['devtools.timeline', 'cc', 'viz', 'disabled-by-default-devtools.timeline.frame'] },
    });
    await delay(timing.traceMs);
    await cdp.send('Tracing.end');
    await Promise.race([complete.promise, delay(10_000, null, { ref: false }).then(() => {
      throw new Error('Chromium no completó la captura de trazado.');
    })]);
    return Object.fromEntries([...events.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, event]) => [
      name, { count: event.count, completeDurationMs: round(event.completeDurationMs), threads: event.threads.size },
    ]));
  } finally {
    cdp.off('Tracing.dataCollected', onData);
    cdp.off('Tracing.tracingComplete', complete.resolve);
  }
}

async function gpuDevices() {
  try {
    return await readdir('/dev/dri');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function percentile(sorted, fraction) {
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}
