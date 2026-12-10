import assert from 'node:assert/strict';
import test from 'node:test';
import manifest from '../VISUAL_ASSETS.json' with { type: 'json' };
import { exploreImages, horizontalGalleries, horizontalImages, verticalGalleries, verticalImages } from '../src/data/images.js';
import { loadHorizontalImages } from '../src/features/horizontalStrip.js';
import { initCarousels } from '../src/features/verticalCarousels.js';

const counts = { paisajes: 6, anime: 6, realismo: 6, sfw: 6, nsfw: 15, powerfulNsfw: 12 };

test('carousel and explore tuples follow the recovered manifest and contain only abstract placeholders', () => {
  const galleries = [...verticalGalleries, ...Object.values(horizontalGalleries)];
  const sources = { ...verticalImages, ...horizontalImages };
  const uniqueSlots = new Set();
  assert.deepEqual(manifest.recursosGraficosAprobados, []);
  assert.equal(manifest.logotipo.marcador, 'marca-01');
  assert.equal(manifest.logotipo.recursoPublicable, null);
  for (const [index, original] of manifest.galerias.entries()) {
    const { category, trackId, repetitions, images } = galleries[index];
    assert.equal(category, original.categoria);
    assert.equal(trackId, original.pista);
    assert.equal(repetitions, 2);
    assert.equal(repetitions, original.repeticiones);
    assert.equal(images.length, counts[category]);
    assert.equal(sources[category], images);

    for (const [index, position] of original.posiciones.entries()) {
      const [label, hue, slot, aspectRatio] = images[index];
      assert.ok(typeof label === 'string' && label.length > 0);
      assert.ok(Number.isInteger(hue) && hue >= 0 && hue < 360);
      assert.equal(slot, position.marcador);
      assert.equal(aspectRatio, position.proporcionOriginal.join(' / '));
      assert.equal(position.recursoPublicable, null);
      assert.equal(position.posicion, index + 1);
      assert.ok(!uniqueSlots.has(slot));
      uniqueSlots.add(slot);
    }
  }
  assert.equal(uniqueSlots.size, 51);
  assert.deepEqual(exploreImages.map((image) => image[2]), manifest.explorar.ordenDeclarado);
  assert.equal(exploreImages.length, 24);
  assert.ok(exploreImages.every((image) => !image[2].startsWith('restringida')));
  assert.equal(horizontalGalleries.sfw.cardAspectRatio, '16 / 10');
  assert.equal(horizontalGalleries.nsfw.cardAspectRatio, '1 / 1');
  assert.equal(horizontalGalleries.powerfulNsfw.cardAspectRatio, '1 / 1');
});

function mockGalleryDOM(t, { observers = true } = {}) {
  const watch = [];
  const tracks = new Map();
  const createElement = (tagName) => ({
    tagName,
    children: [],
    attributes: new Map(),
    dataset: {},
    style: new Map(),
    hasChildNodes() { return this.children.length > 0; },
    appendChild(child) { this.children.push(child); },
    replaceChildren(fragment) { this.children = fragment.children; },
    setAttribute(attribute, value) { this.attributes.set(attribute, value); },
  });
  for (const id of ['sfw-horizontal-track', 'paisajes-track', 'anime-track', 'realismo-track']) {
    const track = createElement('div');
    track.style.setProperty = track.style.set;
    track.parentElement = createElement('div');
    tracks.set(id, track);
  }
  const oldDocument = globalThis.document;
  const oldObserver = globalThis.IntersectionObserver;
  globalThis.document = {
    getElementById: (id) => tracks.get(id),
    createElement(tagName) {
      const element = createElement(tagName);
      element.style.setProperty = element.style.set;
      return element;
    },
    createDocumentFragment: () => createElement('fragment'),
  };
  globalThis.IntersectionObserver = observers ? class {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.targets = new Set();
      watch.push(this);
    }
    observe(target) { this.targets.add(target); }
    unobserve(target) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); }
  } : undefined;
  t.after(() => {
    globalThis.document = oldDocument;
    globalThis.IntersectionObserver = oldObserver;
  });
  return { tracks, watch };
}

function assertTiles(track, images) {
  const slots = images.map((image) => image[2]);
  assert.deepEqual(track.children.map((tile) => tile.dataset.visualSlot), [...slots, ...slots]);
  for (const [index, tile] of track.children.entries()) {
    const [label, hue, , aspectRatio] = images[index % images.length];
    assert.equal(tile.tagName, 'div');
    assert.equal(tile.dataset.visualRatio, aspectRatio);
    assert.equal(tile.style.get('--preview-hue'), String(hue));
    if (index < images.length) {
      assert.equal(tile.attributes.get('role'), 'img');
      assert.equal(tile.attributes.get('aria-label'), label);
      assert.equal(tile.attributes.has('aria-hidden'), false);
    } else {
      assert.equal(tile.attributes.get('aria-hidden'), 'true');
      assert.equal(tile.attributes.has('role'), false);
    }
  }
}

test('viewport masks mount each loop once and leave a user-selected horizontal category in place', (t) => {
  const { tracks, watch } = mockGalleryDOM(t);
  const horizontal = tracks.get('sfw-horizontal-track');
  const landscape = tracks.get('paisajes-track');
  initCarousels();
  assert.ok([...tracks.values()].every((track) => track.children.length === 0));
  assert.ok(watch.every((observer) => observer.options.rootMargin === '180px'));
  assert.equal(watch.flatMap((observer) => [...observer.targets]).length, tracks.size);

  const verticalWatcher = watch.find((observer) => observer.targets.has(landscape.parentElement));
  verticalWatcher.callback([{ target: landscape.parentElement, isIntersecting: false }]);
  assert.equal(landscape.children.length, 0);
  verticalWatcher.callback([{ target: landscape.parentElement, isIntersecting: true }]);
  assertTiles(landscape, verticalImages.paisajes);
  assert.equal(verticalWatcher.targets.has(landscape.parentElement), false);
  assert.equal(tracks.get('anime-track').children.length, 0);

  loadHorizontalImages('nsfw');
  assertTiles(horizontal, horizontalImages.nsfw);
  const children = horizontal.children;
  const horizontalWatcher = watch.find((observer) => observer.targets.has(horizontal.parentElement));
  horizontalWatcher.callback([{ target: horizontal.parentElement, isIntersecting: true }]);
  assert.equal(horizontal.children, children);
  assert.equal(horizontal.dataset.currentMode, 'nsfw');
  assert.equal(horizontal.style.get('--carousel-card-aspect'), '1 / 1');

  loadHorizontalImages('powerfulNsfw');
  assertTiles(horizontal, horizontalImages.powerfulNsfw);
  assert.equal(horizontal.dataset.currentMode, 'powerfulNsfw');
  loadHorizontalImages('not-a-mode');
  assertTiles(horizontal, horizontalImages.sfw);
  assert.equal(horizontal.dataset.currentMode, 'sfw');
  assert.equal(horizontal.style.get('--carousel-card-aspect'), '16 / 10');
});

test('the default public category remains available when the browser lacks IntersectionObserver', (t) => {
  const { tracks } = mockGalleryDOM(t, { observers: false });
  initCarousels();
  for (const { trackId, images } of verticalGalleries) assertTiles(tracks.get(trackId), images);
  assertTiles(tracks.get('sfw-horizontal-track'), horizontalImages.sfw);
});
