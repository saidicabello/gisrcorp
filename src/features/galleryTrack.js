export function appendGalleryPhoto(tile, asset) {
  if (!asset) return;
  const image = document.createElement('img');
  image.className = 'gallery-art';
  image.alt = '';
  image.width = asset.width;
  image.height = asset.height;
  image.loading = 'lazy';
  image.decoding = 'async';
  image.addEventListener('error', () => image.remove(), { once: true });
  image.src = new URL(`../restored-assets/${asset.filename}`, import.meta.url).href;
  tile.appendChild(image);
}

export function replaceGalleryTiles(track, images, { repetitions, tileClasses }) {
  const fragment = document.createDocumentFragment();
  for (let repetition = 0; repetition < repetitions; repetition += 1) {
    for (const [label, hue, slot, aspectRatio, asset] of images) {
      const tile = document.createElement('div');
      tile.className = `gallery-preview ${tileClasses}`;
      if (slot) tile.dataset.visualSlot = slot;
      if (aspectRatio) tile.dataset.visualRatio = aspectRatio;
      tile.style.setProperty('--preview-hue', String(hue));
      appendGalleryPhoto(tile, asset);
      if (repetition === 0) {
        tile.setAttribute('role', 'img');
        tile.setAttribute('aria-label', label);
      } else {
        tile.setAttribute('aria-hidden', 'true');
      }
      fragment.appendChild(tile);
    }
  }
  track.replaceChildren(fragment);
}

export function mountGalleryNearViewport(mounts) {
  if (mounts.size === 0) return;
  if (typeof IntersectionObserver === 'undefined') {
    for (const mount of mounts.values()) mount();
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || !mounts.has(target)) continue;
      observer.unobserve(target);
      const mount = mounts.get(target);
      mounts.delete(target);
      mount();
    }
    if (mounts.size === 0) observer.disconnect();
  }, { rootMargin: '180px' });

  for (const target of mounts.keys()) observer.observe(target);
}
