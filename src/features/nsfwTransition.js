import { loadHorizontalImages } from './horizontalStrip.js';

let isNSFWMode = false;

export function isInNSFWMode() {
  return isNSFWMode;
}

function setNSFWMode(active) {
  isNSFWMode = active;
}

const TIMINGS = {
  initialDelay: 1500,
  purpleFadeIn: 1000,
  colorCycleDuration: 3000,
  purpleFadeOut: 1000,
  letterFade: 1000
};

export function transitionToNSFW() {
  const strip = document.querySelector('.sfw-horizontal-strip');
  if (!strip) return;

  const overlay = getOrCreatePurpleOverlay(strip);
  const lettersSFW = strip.querySelector('.letters-sfw');
  const lettersNSFW = strip.querySelector('.letters-nsfw');

  // === Timeline de la transición (manteniendo exactamente los timings originales) ===
  const steps = [
    {
      delay: TIMINGS.initialDelay,
      action: () => startPurpleFade(overlay, lettersSFW)
    },
    {
      delay: TIMINGS.purpleFadeIn,
      action: () => startColorCycling(overlay, lettersNSFW)
    },
    {
      delay: Math.floor(TIMINGS.colorCycleDuration / 2),
      action: () => showNSFWLetters(lettersNSFW)
    },
    {
      delay: Math.ceil(TIMINGS.colorCycleDuration / 2),
      action: () => finishNSFWTransition(overlay, strip)
    }
  ];

  runSteps(steps);
}

function runSteps(steps) {
  let accumulated = 0;
  steps.forEach(step => {
    accumulated += step.delay;
    setTimeout(step.action, accumulated);
  });
}

// === Fases individuales (más fáciles de leer y modificar) ===

function startPurpleFade(overlay, lettersSFW) {
  overlay.style.transition = `opacity ${TIMINGS.purpleFadeIn}ms linear`;
  overlay.style.opacity = '1';

  if (lettersSFW) {
    lettersSFW.style.transition = `opacity ${TIMINGS.letterFade + 200}ms ease`;
    lettersSFW.style.opacity = '0';
  }
}

function startColorCycling(overlay, lettersNSFW) {
  overlay.style.animationPlayState = 'running';

  if (lettersNSFW) {
    lettersNSFW.style.transition = 'none';
    lettersNSFW.style.opacity = '0';
    void lettersNSFW.offsetWidth;
    lettersNSFW.style.transition = `opacity ${TIMINGS.letterFade}ms ease`;
  }
}

function showNSFWLetters(lettersNSFW) {
  if (lettersNSFW) lettersNSFW.style.opacity = '1';
}

function finishNSFWTransition(overlay, strip) {
  // Limpiar overlay
  overlay.style.animationPlayState = 'paused';
  overlay.style.transition = `opacity ${TIMINGS.purpleFadeOut}ms linear`;
  overlay.style.opacity = '0';

  // Cambios finales de estado visual
  loadHorizontalImages('nsfw');
  strip.classList.add('nsfw-mode');
  setNSFWMode(true);
  strip.style.setProperty('--horizontal-strip-height', '304px');

  // Push the generator down if it's already visible (absolute)
  adjustGeneratorForStripExpansion();

  const btn = document.querySelector('#nsfw-toggle-btn');
  if (btn) {
    // Start the gold color appearing gradually over 1 second
    btn.style.setProperty('--gold-opacity', '1');

    // Prepare centering early
    btn.style.display = 'inline-flex';
    btn.style.alignItems = 'center';
    btn.style.justifyContent = 'center';

    // 1 second after gold color finishes: start fading out the old text over 1s
    setTimeout(() => {
      btn.style.transition = 'color 1s linear';
      btn.style.color = 'transparent';
    }, 1000);

    // After gold finishes: lock button size + change text to "Mostrar NSFW Plus"
    setTimeout(() => {
      const currentWidth = btn.offsetWidth;
      const currentHeight = btn.offsetHeight;

      btn.style.width = currentWidth + 'px';
      btn.style.height = currentHeight + 'px';
      btn.style.minWidth = currentWidth + 'px';

      btn.textContent = 'Mostrar NSFW Plus';
      btn.style.transition = 'color 0s linear';
      btn.style.color = 'transparent';

      void btn.offsetWidth;

      btn.style.transition = 'color 1s linear';
      btn.style.color = '#111111';
    }, 2000);
  }
}

function getOrCreatePurpleOverlay(strip) {
  let overlay = strip.querySelector('.nsfw-purple-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'nsfw-purple-overlay';
    strip.appendChild(overlay);
  }
  return overlay;
}

export function triggerGoldHorizontalEffect() {
  const strip = document.querySelector('.sfw-horizontal-strip');
  if (!strip) return;

  // Cleanup any previous "NSFW PLUS" text from previous triggers
  const oldPlusText = strip.querySelector('.nsfw-plus-text');
  if (oldPlusText) oldPlusText.remove();

  // Local timings for this special second-click flow (in ms)
  const TIMINGS = {
    imagesAndGoldFade: 1000,
    lettersFade: 1000,
    plusTextFade: 1000,
    plusTextBlackHold: 1000,
    goldAndImagesFade: 2000,
  };

  // === Phase 1: Fade out images + show gold overlay ===
  const track = strip.querySelector('.sfw-image-track');
  if (track) {
    track.style.transition = `opacity ${TIMINGS.imagesAndGoldFade}ms ease`;
    track.style.opacity = '0';
  }

  let goldOverlay = getOrCreateGoldOverlay(strip);
  goldOverlay.style.transition = 'none';
  goldOverlay.style.opacity = '0';
  void goldOverlay.offsetWidth;
  goldOverlay.style.transition = `opacity ${TIMINGS.imagesAndGoldFade}ms linear`;
  goldOverlay.style.opacity = '1';

  // === Phase 2 + 3: Letters fade → NSFW PLUS (black) → White neon + powerful images ===
  setTimeout(() => {
    fadeOutNSFWLetters(strip, TIMINGS.lettersFade);

    setTimeout(() => {
      const plusText = getOrCreatePlusText(strip);

      // Show "NSFW PLUS" in black
      showBlackPlusText(plusText, TIMINGS.plusTextFade);

      // After 1s black hold → switch to white neon + start revealing powerful carousel
      setTimeout(() => {
        switchPlusTextToWhiteNeon(plusText);

        // Load the special powerful images and fade out gold overlay
        revealPowerfulCarousel(strip, goldOverlay, TIMINGS);
      }, TIMINGS.plusTextFade + TIMINGS.plusTextBlackHold);
    }, TIMINGS.lettersFade);
  }, TIMINGS.imagesAndGoldFade);
}

// === Small step functions for readability ===

function showBlackPlusText(plusText, fadeDuration) {
  plusText.classList.add('black');
  plusText.style.transition = 'none';
  plusText.style.opacity = '0';
  void plusText.offsetWidth;
  plusText.style.transition = `opacity ${fadeDuration}ms ease`;
  plusText.style.opacity = '1';
}

function switchPlusTextToWhiteNeon(plusText) {
  plusText.classList.remove('black');
  plusText.classList.add('white-neon');
}

function revealPowerfulCarousel(strip, goldOverlay, TIMINGS) {
  loadHorizontalImages('powerfulNsfw');

  // Make sure generator is pushed if strip is expanded
  adjustGeneratorForStripExpansion();

  if (goldOverlay) {
    goldOverlay.style.transition = `opacity ${TIMINGS.goldAndImagesFade}ms linear`;
    goldOverlay.style.opacity = '0';
  }

  const imageTrack = strip.querySelector('.sfw-image-track');
  if (imageTrack) {
    imageTrack.style.transition = `opacity ${TIMINGS.goldAndImagesFade}ms ease`;
    imageTrack.style.opacity = '1';
  }
}

// === Helper functions for cleaner flow ===

function getOrCreateGoldOverlay(strip) {
  let overlay = strip.querySelector('.nsfw-gold-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'nsfw-gold-overlay';
    strip.appendChild(overlay);
  }
  return overlay;
}

// Adjusts the position of the static generator when the horizontal strip height changes (NSFW mode)
// Solo empujamos el generador 50px (aunque el strip crezca más visualmente)
export function adjustGeneratorForStripExpansion() {
  const gen = document.getElementById('generator-section');
  if (!gen || gen.classList.contains('hidden') || gen.style.position !== 'absolute') return;

  const strip = document.querySelector('.sfw-horizontal-strip');
  if (!strip) return;

  // Ya no usamos el extra completo del strip.
  // El generador solo baja 50px cuando se activa el modo NSFW.
  const GENERATOR_NSFW_PUSH = 50;

  if (!gen.dataset.baseTop) {
    gen.dataset.baseTop = parseFloat(gen.style.top) || 0;
  }

  const base = parseFloat(gen.dataset.baseTop);
  gen.style.top = (base + GENERATOR_NSFW_PUSH) + 'px';

  // Re-asegurar centrado horizontal con bias a la izquierda
  if (gen.style.position === 'absolute') {
    void gen.offsetWidth;
    const w = gen.offsetWidth;
    let left = (window.innerWidth - w) / 2;
    left = left - 150; // mismo bias de 150px a la izquierda (50px más a la derecha que antes)
    gen.style.left = `${Math.max(20, left)}px`;
    gen.style.right = 'auto';
    gen.style.transform = 'none';
    gen.style.margin = '0';
  }
}

function fadeOutNSFWLetters(strip, duration) {
  const lettersNSFW = strip.querySelector('.letters-nsfw');
  if (lettersNSFW) {
    lettersNSFW.style.transition = `opacity ${duration}ms ease`;
    lettersNSFW.style.opacity = '0';
  }
}

function getOrCreatePlusText(strip) {
  let plusText = strip.querySelector('.nsfw-plus-text');
  if (!plusText) {
    plusText = document.createElement('div');
    plusText.className = 'nsfw-plus-text';
    plusText.textContent = 'NSFW PLUS';
    strip.appendChild(plusText);
  }
  return plusText;
}
