import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const manifest = JSON.parse(readFileSync(new URL('../../VISUAL_ASSETS.json', import.meta.url), 'utf8'));
const vertical = '#paisajes-track';
const horizontal = '#sfw-horizontal-track';
const control = '#graphics-quality';

test.use({ reducedMotion: 'no-preference' });

function mask(page, track) {
  return page.locator(track).locator('xpath=..');
}

function scrollTo(locator) {
  return locator.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
}

function scrollTop(page) {
  return page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
}

async function expectRunning(page, selector, isRunning) {
  await expect(page.locator(`${selector}[data-carousel-active]`)).toHaveCount(isRunning ? 1 : 0);
  await expect.poll(() => page.locator(selector).evaluate(element => {
    const style = getComputedStyle(element);
    return style.animationName !== 'none' && style.animationPlayState === 'running';
  })).toBe(isRunning);
}

async function loopTiming(track, name, axis) {
  return track.evaluate((element, { name, axis }) => {
    const loop = element.getAnimations().find(animation => animation.animationName === name);
    if (!loop) return null;
    const timing = loop.effect.getTiming();
    const originalTime = loop.currentTime;
    function sample(time) {
      loop.currentTime = time;
      const transform = getComputedStyle(element).transform;
      const matrix = new DOMMatrixReadOnly(transform === 'none' ? undefined : transform);
      return axis === 'x' ? matrix.m41 : matrix.m42;
    }
    const direction = Math.sign(sample(timing.duration / 2) - sample(0));
    loop.currentTime = originalTime;
    return { duration: timing.duration, iterations: timing.iterations, direction };
  }, { name, axis });
}

function simulateTabVisibility(page, hidden) {
  return page.evaluate(value => {
    Object.defineProperties(document, {
      hidden: { configurable: true, value },
      visibilityState: { configurable: true, value: value ? 'hidden' : 'visible' },
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

async function expectManifestGallery(page, category) {
  const gallery = manifest.galerias.find(entry => entry.categoria === category);
  const track = page.locator(`#${gallery.pista}`);
  const cards = track.locator(':scope > .gallery-preview');
  await expect(cards).toHaveCount(gallery.posiciones.length * gallery.repeticiones);
  await expect(track.getByRole('img')).toHaveCount(gallery.posiciones.length);
  const actual = await cards.evaluateAll(elements => elements.map(element => ({
    slot: element.dataset.visualSlot,
    ratio: element.dataset.visualRatio,
    hidden: element.getAttribute('aria-hidden') === 'true',
    labelled: Boolean(element.getAttribute('aria-label')),
  })));
  const originals = gallery.posiciones.map(entry => ({
    slot: entry.marcador, ratio: entry.proporcionOriginal.join(' / '), hidden: false, labelled: true,
  }));
  const duplicates = originals.map(entry => ({ ...entry, hidden: true, labelled: false }));
  expect(actual).toEqual([...originals, ...duplicates]);
  await expect(track.locator('img')).toHaveCount(0);
}

test('graphics levels persist and only High adds a bounded ambient pool', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const selector = page.locator(control);
  const html = page.locator('html');
  const particles = page.locator('#hero-particles .home-particle');
  const ambient = page.locator('#hero-particles');
  await expect(selector).toHaveAccessibleName(/calidad|gráfic/i);

  for (const quality of ['low', 'medium', 'high']) {
    await selector.selectOption(quality);
    await expect(html).toHaveAttribute('data-graphics', quality);
    await page.reload();
    await expect(selector).toHaveValue(quality);
    await expect(html).toHaveAttribute('data-graphics', quality);
    await scrollTop(page);
    if (quality === 'high') {
      await expect(ambient).toBeVisible();
      await expect.poll(() => particles.count()).toBeGreaterThan(0);
      expect(await particles.count()).toBeLessThanOrEqual(6);
      await simulateTabVisibility(page, true);
      await expect(ambient).toBeHidden();
      await simulateTabVisibility(page, false);
      await expect(ambient).toBeVisible();
    } else {
      await expect(ambient).toBeHidden();
    }
  }
  await selector.selectOption('low');
  await expect(ambient).toBeHidden();
});

test('carousel loops keep their period and direction and pause outside the viewport or on a hidden tab', async ({ page }) => {
  const viewportHeight = 520;
  await page.setViewportSize({ width: 1024, height: viewportHeight });
  await page.goto('/');
  await page.locator(control).selectOption('medium');
  await scrollTop(page);
  await expect.poll(() => mask(page, vertical).evaluate(element => element.getBoundingClientRect().top)).toBeGreaterThan(viewportHeight);
  await expectRunning(page, vertical, false);

  await scrollTo(mask(page, vertical));
  await expectRunning(page, vertical, true);
  expect(await loopTiming(page.locator(vertical), 'vertical-scroll', 'y')).toEqual({
    duration: 38_000, iterations: Infinity, direction: -1,
  });
  await scrollTop(page);
  await expectRunning(page, vertical, false);

  await scrollTo(mask(page, horizontal));
  await expectRunning(page, horizontal, true);
  expect(await loopTiming(page.locator(horizontal), 'horizontal-scroll', 'x')).toEqual({
    duration: 45_000, iterations: Infinity, direction: -1,
  });
  await simulateTabVisibility(page, true);
  await expect(page.locator('html[data-page-hidden]')).toHaveCount(1);
  await expectRunning(page, horizontal, false);
  await simulateTabVisibility(page, false);
  await expect(page.locator('html[data-page-hidden]')).toHaveCount(0);
  await expectRunning(page, horizontal, true);
});

test('system reduced motion overrides High and keeps both static directions scrollable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto('/');
  await page.locator(control).selectOption('high');
  await scrollTo(mask(page, horizontal));
  await expectRunning(page, horizontal, true);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html[data-motion-reduced]')).toHaveCount(1);
  await expect(page.locator(control)).toHaveValue('high');
  await expect(page.locator('#hero-particles')).toBeHidden();
  const axes = [
    [horizontal, 'overflow-x', 'scrollLeft', 'ArrowRight'],
    [vertical, 'overflow-y', 'scrollTop', 'ArrowDown'],
  ];
  for (const [track, overflow, offset, key] of axes) {
    const viewport = mask(page, track);
    await scrollTo(viewport);
    await expect(page.locator(track).locator(':scope > .gallery-preview').first()).toBeVisible();
    await expectRunning(page, track, false);
    await expect(viewport).toHaveCSS(overflow, /^(auto|scroll)$/);
    await viewport.focus();
    await expect(viewport).toBeFocused();
    await viewport.press(key);
    await expect.poll(() => viewport.evaluate((element, property) => element[property], offset)).toBeGreaterThan(0);
  }

  await page.reload();
  await expect(page.locator(control)).toHaveValue('high');
  await expect(page.locator('html[data-motion-reduced]')).toHaveCount(1);
  await scrollTo(mask(page, horizontal));
  await expectRunning(page, horizontal, false);
  await mask(page, horizontal).evaluate(element => { element.scrollLeft = 250; });
  await expect.poll(() => mask(page, horizontal).evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.locator('html[data-motion-reduced]')).toHaveCount(0);
  await expect.poll(() => mask(page, horizontal).evaluate(element => element.scrollLeft)).toBe(0);
  await expectRunning(page, horizontal, true);
});

test('mobile galleries and the Explore view follow the visual manifest', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto('/');
  await page.locator(control).selectOption('low');

  for (const category of ['paisajes', 'anime', 'realismo', 'sfw']) {
    const { pista } = manifest.galerias.find(entry => entry.categoria === category);
    await scrollTo(mask(page, `#${pista}`));
    await expectManifestGallery(page, category);
  }

  const ageButton = page.locator('#nsfw-toggle-btn');
  await ageButton.click();
  await expect(page.locator('#age-gate-modal')).toBeVisible();
  await expect(page.locator(horizontal)).toHaveAttribute('data-current-mode', 'sfw');
  await page.locator('#birth-month').selectOption('1');
  await page.locator('#birth-year').fill('1990');
  await page.locator('#confirm-age').check();
  await page.locator('#age-gate-form button[type="submit"]').click();
  await expect(page.locator('#age-gate-modal')).toBeHidden();
  await expect(page.locator(horizontal)).toHaveAttribute('data-current-mode', 'nsfw');
  await expectManifestGallery(page, 'nsfw');

  await ageButton.click();
  await expect(page.locator(horizontal)).toHaveAttribute('data-current-mode', 'powerfulNsfw');
  await expectManifestGallery(page, 'powerfulNsfw');
  await expect(ageButton).toBeDisabled();
  await expect(ageButton).toHaveText('Galería abstracta Plus activa');

  await test.step('Explore loads public slots once, filters them, and resets on reopening', async () => {
    await page.setViewportSize({ width: 820, height: 620 });
    const open = page.getByRole('button', { name: 'Explorar', exact: true });
    const view = page.locator('#explore-view');
    const search = view.locator('#explore-search-input');
    const cards = view.locator('#explore-grid [data-visual-slot]');
    const expectedSlots = [...manifest.explorar.ordenDeclarado].sort();
    const readSlots = () => cards.evaluateAll(elements => elements.map(element => element.dataset.visualSlot));

    async function openAndLoadAll() {
      await open.click();
      await expect(search).toBeFocused();
      await expect(search).toHaveValue('');
      await expect(cards).toHaveCount(manifest.explorar.primerLote);
      await view.evaluate(element => element.scrollTo({ top: element.scrollHeight, behavior: 'instant' }));
      await expect(cards).toHaveCount(24);
      expect((await readSlots()).sort()).toEqual(expectedSlots);
    }

    await openAndLoadAll();
    await search.fill('Paisaje');
    await expect(cards).toHaveCount(6);
    await expect(view.getByRole('img', { name: /^Paisaje/i })).toHaveCount(6);
    expect((await readSlots()).sort()).toEqual(expectedSlots.filter(slot => slot.startsWith('paisaje-')));
    await view.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expect(view).toBeHidden();
    await openAndLoadAll();
  });
});
