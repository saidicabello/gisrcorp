const storageKey = 'gisrcorp-graphics';
const qualities = new Set(['low', 'medium', 'high']);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const root = document.documentElement;
const particlePositions = [
  [12, 38, -2], [24, 75, -8], [39, 23, -4],
  [58, 46, -11], [72, 79, -7], [91, 31, -13]
];

function defaultQuality() {
  return navigator.connection?.saveData || navigator.deviceMemory <= 4
    || navigator.hardwareConcurrency <= 4 ? 'low' : 'medium';
}

function loadQuality() {
  try {
    const quality = localStorage.getItem(storageKey);
    if (qualities.has(quality)) return quality;
  } catch {
    // Some browsing modes disable storage.
  }
  return defaultQuality();
}

export function allowsDecorativeMotion() {
  return !document.hidden && !reducedMotion.matches && root.dataset.graphics !== 'low';
}

function updateParticles(layer, active) {
  if (!active) {
    if (layer.firstChild) layer.replaceChildren();
    return;
  }
  if (layer.firstChild) return;
  const particles = particlePositions.map(([x, y, delay]) => {
    const dot = document.createElement('span');
    dot.className = 'home-particle';
    dot.style.setProperty('--x', `${x}%`);
    dot.style.setProperty('--y', `${y}%`);
    dot.style.setProperty('--stagger', `${delay}s`);
    return dot;
  });
  layer.replaceChildren(...particles);
}

export function initGraphicsSettings() {
  const picker = document.getElementById('graphics-quality');
  if (!picker) return;
  const targets = new Map();
  for (const track of document.querySelectorAll('.vertical-image-track, .sfw-image-track')) {
    targets.set(track.parentElement, { element: track, attribute: 'data-carousel-active' });
  }
  const hero = document.getElementById('hero');
  const particles = document.getElementById('hero-particles');
  if (hero && particles) targets.set(hero, { element: particles, attribute: 'data-decoration-active', particles: true });

  function updateTarget(state) {
    const carousel = state.attribute === 'data-carousel-active';
    const eligible = !document.hidden && !reducedMotion.matches
      && (carousel || root.dataset.graphics === 'high');
    const active = eligible && state.visible === true;
    state.element.toggleAttribute(state.attribute, active);
    if (state.particles) updateParticles(state.element, active);
  }

  function refreshPolicy() {
    const resumeFromStatic = root.hasAttribute('data-motion-reduced') && !reducedMotion.matches;
    root.toggleAttribute('data-page-hidden', document.hidden);
    root.toggleAttribute('data-motion-reduced', reducedMotion.matches);
    for (const [target, state] of targets) {
      if (resumeFromStatic && state.attribute === 'data-carousel-active') {
        target.scrollTop = 0;
        target.scrollLeft = 0;
      }
      updateTarget(state);
    }
    document.dispatchEvent(new Event('gisr:graphicschange'));
  }

  picker.value = loadQuality();
  root.dataset.graphics = picker.value;
  picker.addEventListener('change', () => {
    if (!qualities.has(picker.value)) return;
    root.dataset.graphics = picker.value;
    try {
      localStorage.setItem(storageKey, picker.value);
    } catch {
      // The selected setting still applies until the page closes.
    }
    refreshPolicy();
  });
  document.addEventListener('visibilitychange', refreshPolicy);
  reducedMotion.addEventListener('change', refreshPolicy);

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const state = targets.get(entry.target);
        state.visible = entry.isIntersecting && entry.intersectionRatio > 0;
        updateTarget(state);
      }
    }, { threshold: [0, 0.01] });
    for (const target of targets.keys()) observer.observe(target);
  } else {
    root.dataset.staticCarousels = '';
  }
  refreshPolicy();
}
