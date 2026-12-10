import { horizontalGalleries } from '../data/images.js';
import { mountGalleryNearViewport, replaceGalleryTiles } from './galleryTrack.js';

const tileClasses = 'rounded-xl overflow-hidden flex-shrink-0 border border-white/10';
const trackId = horizontalGalleries.sfw.trackId;

export function loadHorizontalImages(mode = 'sfw') {
  const track = document.getElementById(trackId);
  if (!track) return;

  const category = Object.hasOwn(horizontalGalleries, mode) ? mode : 'sfw';
  if (track.dataset.currentMode === category) return;

  const { images, repetitions, cardAspectRatio } = horizontalGalleries[category];
  track.style.setProperty('--carousel-card-aspect', cardAspectRatio);
  replaceGalleryTiles(track, images, { repetitions, tileClasses });
  track.dataset.currentMode = category;
}

export function initHorizontalStrip() {
  const track = document.getElementById(trackId);
  const mask = track?.parentElement;
  if (!mask || track.dataset.currentMode) return;
  mountGalleryNearViewport(new Map([[mask, () => {
    if (!track.dataset.currentMode) loadHorizontalImages();
  }]]));
}
