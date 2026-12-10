import { allowsDecorativeMotion } from './graphics.js';
import { loadHorizontalImages } from './horizontalStrip.js';

const PLUS_BUTTON_LABEL = 'Ver galería abstracta Plus';
let galleryMode = 'sfw';
let transitionInProgress = false;

export function isInNSFWMode() {
  return galleryMode !== 'sfw';
}

export function transitionToNSFW() {
  if (transitionInProgress || isInNSFWMode()) return;
  const strip = document.querySelector('.sfw-horizontal-strip');
  if (!strip) return;

  const button = document.getElementById('nsfw-toggle-btn');
  const labels = button && prepareButtonLabels(button);
  const sfwLetters = strip.querySelector('.letters-sfw');
  const nsfwLetters = strip.querySelector('.letters-nsfw');
  let overlay;

  function showGallery() {
    if (galleryMode === 'nsfw') return;
    loadHorizontalImages('nsfw');
    strip.classList.add('nsfw-mode');
    strip.style.setProperty('--horizontal-strip-height', '304px');
    button?.classList.add('is-gold');
    galleryMode = 'nsfw';
  }

  function showPlusLabel() {
    if (!labels) return;
    labels.original.style.visibility = 'hidden';
    labels.original.setAttribute('aria-hidden', 'true');
    labels.plus.style.removeProperty('visibility');
    labels.plus.removeAttribute('aria-hidden');
  }

  function settle() {
    button?.classList.remove('is-transitioning');
    showGallery();
    showPlusLabel();
    overlay?.remove();
  }

  playTimeline(strip, settle, ({ schedule, fade, cycle, finish }) => {
    overlay = createOverlay(strip, 'purple');
    button?.classList.add('is-transitioning');
    let colorCycle;

    schedule(1500, () => {
      fade(overlay, 0, 1, 1000, 'linear');
      fade(sfwLetters, 1, 0, 1200);
    });
    schedule(2500, () => {
      colorCycle = cycle(overlay, 2800);
    });
    schedule(4000, () => fade(nsfwLetters, 0, 1, 1000));
    schedule(5500, () => {
      colorCycle?.pause();
      showGallery();
      fade(overlay, 1, 0, 1000, 'linear');
    });
    schedule(6500, () => fade(labels?.original, 1, 0, 1000, 'linear'));
    schedule(7500, () => {
      showPlusLabel();
      fade(labels?.plus, 0, 1, 1000, 'linear');
    });
    schedule(8500, finish);
  });
}

export function triggerGoldHorizontalEffect() {
  if (transitionInProgress || galleryMode !== 'nsfw') return;
  const strip = document.querySelector('.sfw-horizontal-strip');
  if (!strip) return;

  const track = strip.querySelector('.sfw-image-track');
  const button = document.getElementById('nsfw-toggle-btn');
  const letters = strip.querySelector('.letters-nsfw');
  const plusText = document.createElement('div');
  plusText.className = 'nsfw-plus-text black';
  plusText.textContent = 'Muestras Plus';
  plusText.setAttribute('aria-hidden', 'true');
  strip.appendChild(plusText);
  let overlay;

  function showPlusGallery() {
    if (galleryMode === 'powerfulNsfw') return;
    loadHorizontalImages('powerfulNsfw');
    strip.classList.add('plus-mode');
    plusText.classList.replace('black', 'white-neon');
    if (button) {
      button.textContent = 'Galería abstracta Plus activa';
      button.disabled = true;
    }
    galleryMode = 'powerfulNsfw';
  }

  playTimeline(strip, () => {
    showPlusGallery();
    overlay?.remove();
  }, ({ schedule, fade, cycle, finish }) => {
    overlay = createOverlay(strip, 'gold');
    cycle(overlay, 2200);
    fade(track, 1, 0, 1000);
    fade(overlay, 0, 1, 1000, 'linear');

    schedule(1000, () => fade(letters, 1, 0, 1000));
    schedule(2000, () => fade(plusText, 0, 1, 1000));
    schedule(4000, () => {
      showPlusGallery();
      fade(overlay, 1, 0, 2000, 'linear');
      fade(track, 0, 1, 2000);
    });
    schedule(6000, finish);
  });
}

function prepareButtonLabels(button) {
  const original = document.createElement('span');
  original.className = 'nsfw-toggle-label';
  original.textContent = button.textContent.trim();

  const plus = document.createElement('span');
  plus.className = 'nsfw-toggle-label';
  plus.textContent = PLUS_BUTTON_LABEL;
  plus.style.visibility = 'hidden';
  plus.setAttribute('aria-hidden', 'true');

  button.replaceChildren(original, plus);
  return { original, plus };
}

function createOverlay(strip, color) {
  const overlay = document.createElement('div');
  overlay.className = `nsfw-${color}-overlay`;
  overlay.setAttribute('aria-hidden', 'true');

  const gradient = document.createElement('div');
  gradient.className = 'nsfw-overlay-cycle';
  overlay.appendChild(gradient);
  strip.appendChild(overlay);
  return overlay;
}

function playTimeline(strip, settle, start) {
  if (!allowsDecorativeMotion()) {
    settle();
    return;
  }

  transitionInProgress = true;
  const listeners = new AbortController();
  const timers = [];
  const animations = [];
  const viewportObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    if (!entries[0]?.isIntersecting) finish();
  }) : null;

  function finish() {
    if (!transitionInProgress) return;
    viewportObserver?.disconnect();
    listeners.abort();
    timers.forEach(clearTimeout);
    settle();
    animations.forEach(animation => animation.cancel());
    transitionInProgress = false;
  }

  function settleIfMotionDisabled() {
    if (!allowsDecorativeMotion()) finish();
  }

  const listenerOptions = { signal: listeners.signal };
  document.addEventListener('visibilitychange', settleIfMotionDisabled, listenerOptions);
  document.addEventListener('gisr:graphicschange', settleIfMotionDisabled, listenerOptions);
  viewportObserver?.observe(strip);

  function schedule(delay, step) {
    timers.push(setTimeout(() => {
      if (allowsDecorativeMotion()) step();
      else finish();
    }, delay));
  }

  function animate(element, keyframes, options) {
    if (!element) return;
    const animation = element.animate(keyframes, options);
    animations.push(animation);
    return animation;
  }

  function fade(element, from, to, duration, easing = 'ease') {
    return animate(element, [{ opacity: from }, { opacity: to }], {
      duration,
      easing,
      fill: 'both',
    });
  }

  function cycle(overlay, duration) {
    return animate(overlay.firstElementChild, [
      { opacity: 0, transform: 'translateX(-14%)' },
      { opacity: 1, transform: 'translateX(0)' },
      { opacity: 0, transform: 'translateX(14%)' },
    ], { duration, iterations: Infinity });
  }

  start({ schedule, fade, cycle, finish });
}
