import { horizontalImages } from '../data/images.js';

export function loadHorizontalImages(mode = 'sfw') {
  const track = document.getElementById('sfw-horizontal-track');
  if (!track) return;

  // Small optimization: avoid rebuilding if we're already showing this mode
  if (track.dataset.currentMode === mode) return;

  const imageList = horizontalImages[mode] || horizontalImages.sfw;
  track.innerHTML = '';
  track.dataset.currentMode = mode;

  const allImages = [...imageList, ...imageList];

  allImages.forEach(([label, hue, slot]) => {
    const div = document.createElement('div');
    div.className = 'rounded-xl overflow-hidden flex-shrink-0 border border-white/10';
    div.classList.add('gallery-preview');
    div.dataset.visualSlot = slot;
    div.style.setProperty('--preview-hue', hue);
    div.setAttribute('role', 'img');
    div.setAttribute('aria-label', label);
    track.appendChild(div);
  });
}

export function initHorizontalStrip() {
  const strip = document.querySelector('.sfw-horizontal-strip');
  if (strip) {
    strip.style.setProperty('--horizontal-strip-height', '190px');
  }
  loadHorizontalImages('sfw');
}
