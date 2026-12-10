import { verticalImages } from '../data/images.js';
import { initHorizontalStrip } from './horizontalStrip.js';

export function createCarousel(trackId, imageList) {
  const track = document.getElementById(trackId);
  if (!track) return;

  track.innerHTML = '';

  const allImages = [...imageList, ...imageList];

  allImages.forEach(([label, hue, slot]) => {
    const div = document.createElement('div');
    div.className = 'w-full rounded-2xl overflow-hidden flex-shrink-0 border border-white/10';
    div.style.height = '270px';
    div.classList.add('gallery-preview');
    div.dataset.visualSlot = slot;
    div.style.setProperty('--preview-hue', hue);
    div.setAttribute('role', 'img');
    div.setAttribute('aria-label', label);
    track.appendChild(div);
  });
}

export function initCarousels() {
  createCarousel('paisajes-track', verticalImages.paisajes);
  createCarousel('anime-track', verticalImages.anime);
  createCarousel('realismo-track', verticalImages.realismo);
  initHorizontalStrip();
}
