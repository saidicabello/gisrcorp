import { verticalGalleries } from '../data/images.js';
import { mountGalleryNearViewport, replaceGalleryTiles } from './galleryTrack.js';
import { initHorizontalStrip } from './horizontalStrip.js';

const tileClasses = 'w-full rounded-2xl overflow-hidden flex-shrink-0 border border-white/10';

export function createCarousel(trackId, imageList, repetitions = 2) {
  const track = document.getElementById(trackId);
  if (track) replaceGalleryTiles(track, imageList, { repetitions, tileClasses });
}

export function initCarousels() {
  const mounts = new Map();
  for (const { trackId, images, repetitions } of verticalGalleries) {
    const track = document.getElementById(trackId);
    if (track?.parentElement && !track.hasChildNodes()) {
      mounts.set(track.parentElement, () => {
        if (!track.hasChildNodes()) createCarousel(trackId, images, repetitions);
      });
    }
  }
  mountGalleryNearViewport(mounts);
  initHorizontalStrip();
}
