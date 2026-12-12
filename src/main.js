import '@fortawesome/fontawesome-free/css/fontawesome.min.css'
import '@fortawesome/fontawesome-free/css/solid.min.css'
import '@fortawesome/fontawesome-free/css/brands.min.css'
import '@fontsource-variable/inter'
import '@fontsource-variable/space-grotesk'
import './style.css'
import './visual-v2/portada.css'
import { hasVerifiedNSFW } from './features/age/ageVerification.js'
import { initCarousels } from './features/verticalCarousels.js'
import { appendGalleryPhoto } from './features/galleryTrack.js'
import { transitionToNSFW, isInNSFWMode, triggerGoldHorizontalEffect } from './features/nsfwTransition.js'
import { CATEGORY_STEP_LIMITS, calculateResolution, getPixelLimit, validateResolution } from './features/generatorResolution.js'
import { exploreImages } from './data/images.js'
import { allowsDecorativeMotion, initGraphicsSettings } from './features/graphics.js'

const IMAGE_DEMO_NOTICE = 'La generación todavía requiere conectar un proveedor.';



window.showNSFWContent = async () => {
  if (isInNSFWMode() && hasVerifiedNSFW()) {
    triggerGoldHorizontalEffect();
    return;
  }
  const { showAgeGateModal } = await import('./features/age/AgeGateModal.js');
  showAgeGateModal(() => {
    if (isInNSFWMode()) triggerGoldHorizontalEffect();
    else transitionToNSFW();
  });
};

// === NAVIGATION & UI ===

function scrollToGenerator() {
  const generatorSection = document.getElementById('generator-section');
  if (!generatorSection) return;
  const wasHidden = generatorSection.classList.contains('hidden');
  generatorSection.classList.remove('hidden');
  if (wasHidden) {
    initModelCategories(generatorSection);
  }
  const behavior = allowsDecorativeMotion() ? 'smooth' : 'instant';
  generatorSection.scrollIntoView({ block: 'start', behavior });
  generatorSection.focus({ preventScroll: true });
}


// Make the function available for the inline onclick in HTML
window.scrollToGenerator = scrollToGenerator;

// === Pop-out Generator (versión flotante MEJORADA) ===
// Resizable, minimizable (sin cerrar del todo), 100% movable en toda la página (fixed + drag libre)
// "Llevar a otras pestañas/secciones": como es position:fixed + drag actualiza top/left en coordenadas de viewport,
// el generador se queda donde lo dejes mientras scrollease el contenido principal (franjas, carruseles, etc.).
// Puedes arrastrarlo libremente por toda la pantalla. Eso es lo más cercano y útil que se puede hacer en una landing SPA.

let floatingGenerator = null;
let floatingPrevSize = null; // para restaurar tamaño al des-minimizar

function popOutGenerator() {
  if (floatingGenerator) {
    floatingGenerator.style.zIndex = '9999';
    return;
  }

  floatingGenerator = document.createElement('div');
  floatingGenerator.className = 'floating-generator fixed z-[9999] glass rounded-3xl p-4 sm:p-8 w-[1100px] text-white shadow-2xl';
  floatingGenerator.setAttribute('role', 'dialog');
  floatingGenerator.setAttribute('aria-label', 'Generador flotante de imágenes');
  floatingGenerator.style.border = '1px solid rgba(255,255,255,0.12)';

  floatingGenerator.innerHTML = `
    <div class="flex justify-between items-center mb-4 cursor-move" id="float-header">
      <div>
        <div class="font-semibold text-2xl tracking-tight">Generador</div>
        <div class="text-white/60 text-sm -mt-0.5">Vista previa del generador.</div>
      </div>
      <div class="flex gap-x-2 text-sm">
        <button id="minimize-float" type="button" class="px-3 py-1 hover:text-white/70" aria-label="Minimizar" title="Minimizar la ventana">−</button>
        <button id="close-float" type="button" class="px-3 py-1 hover:text-white/70" aria-label="Cerrar" title="Cerrar">×</button>
      </div>
    </div>

    <div class="generator-content grid grid-cols-1 lg:grid-cols-12 gap-6">

      <!-- Prompt -->
      <div class="lg:col-span-8">
        <label class="block text-sm text-white/70 mb-2 tracking-widest">PROMPT</label>
        <textarea id="float-prompt" rows="8"
                  class="w-full bg-black/40 border border-white/15 rounded-2xl p-5 text-[15px] resize-y focus:outline-none focus:border-white/40"
                  placeholder="Describe con mucho detalle lo que quieres generar..."></textarea>
      </div>

      <!-- Negative Prompt -->
      <div class="lg:col-span-4">
        <label class="block text-sm text-white/70 mb-2 tracking-widest">NEGATIVE PROMPT</label>
        <textarea id="float-negative" rows="8"
                  class="w-full bg-black/40 border border-white/15 rounded-2xl p-5 text-[14px] resize-y focus:outline-none focus:border-white/40"
                  placeholder="lowres, bad anatomy, bad hands, text, error..."></textarea>
      </div>

      <!-- Model -->
      <div class="lg:col-span-3">
        <label class="block text-sm text-white/70 mb-2 tracking-widest">MODELO</label>
        <select id="float-model" class="w-full bg-black/40 border border-white/15 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-white/40">
          <option>Realistic Vision V6</option>
          <option>SDXL 1.0</option>
          <option>Pony Diffusion V6</option>
          <option>Anything V5</option>
          <option>Animagine XL 3.1</option>
          <option>EpicRealism</option>
        </select>
      </div>

      <!-- Sampler -->
      <div class="lg:col-span-3">
        <label class="block text-sm text-white/70 mb-2 tracking-widest">SAMPLER</label>
        <select id="float-sampler" class="w-full bg-black/40 border border-white/15 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-white/40">
          <option>DPM++ 2M Karras</option>
          <option>Euler a</option>
          <option>DDIM</option>
          <option>DPM++ SDE Karras</option>
          <option>UniPC</option>
        </select>
      </div>

      <!-- Steps -->
      <div class="lg:col-span-2">
        <label class="block text-sm text-white/70 mb-2 tracking-widest">STEPS</label>
        <div class="flex gap-2">
          <input type="range" id="float-steps" min="10" max="150" step="1" value="30" class="flex-1 accent-[#c026d3]">
          <input type="number" id="float-steps-num" value="30" class="w-16 bg-black/40 border border-white/15 rounded-lg px-2 py-1 text-center text-sm">
        </div>
      </div>

      <!-- CFG Scale -->
      <div class="lg:col-span-2">
        <label class="block text-sm text-white/70 mb-2 tracking-widest">CFG SCALE</label>
        <div class="flex gap-2">
          <input type="range" id="float-cfg" min="1" max="20" step="0.5" value="7" class="flex-1 accent-[#c026d3]">
          <input type="number" id="float-cfg-num" value="7" step="0.5" class="w-16 bg-black/40 border border-white/15 rounded-lg px-2 py-1 text-center text-sm">
        </div>
      </div>

      <!-- Resolution -->
      <div class="lg:col-span-2">
        <label class="block text-sm text-white/70 mb-2 tracking-widest">RESOLUCIÓN</label>
        <div class="flex gap-2">
          <input type="number" value="1024" class="w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-sm text-center">
          <span class="flex items-center text-white/50">×</span>
          <input type="number" value="1024" class="w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-sm text-center">
        </div>
      </div>

    </div>

    <button id="float-generate" type="button" class="mt-6 w-full py-4 rounded-2xl text-lg font-semibold animated-purple-btn tracking-[0.5px]">
      Generar Imagen
    </button>
    <p id="float-generate-status" class="mt-2 text-sm text-white/75" role="status" hidden></p>

    <!-- Resize handle -->
    <div class="resize-handle" id="float-resize-handle"></div>
  `;

  document.body.appendChild(floatingGenerator);

  // Posición inicial (fixed, se puede mover libremente por toda la pantalla)
  floatingGenerator.style.left = '50%';
  floatingGenerator.style.transform = 'translateX(-50%)';
  floatingGenerator.style.right = 'auto';

  // Drag por el header (funciona en estado normal y minimizado)
  const header = floatingGenerator.querySelector('#float-header');
  makeDraggable(floatingGenerator, header);

  // Wire sliders
  wireRangeAndNumber(floatingGenerator, '#float-steps', '#float-steps-num', 1, 150);
  wireRangeAndNumber(floatingGenerator, '#float-cfg', '#float-cfg-num', 1, 20);
  floatingGenerator.querySelector('#float-generate').onclick = () => {
    const status = floatingGenerator.querySelector('#float-generate-status');
    status.textContent = IMAGE_DEMO_NOTICE;
    status.hidden = false;
  };

  // Close
  floatingGenerator.querySelector('#close-float').onclick = () => {
    floatingGenerator.remove();
    floatingGenerator = null;
    floatingPrevSize = null;
  };

  // Minimize (sin cerrar - se convierte en barra compacta arrastrable)
  floatingGenerator.querySelector('#minimize-float').onclick = () => {
    toggleMinimizeFloating();
  };

  // Resize
  setupFloatingResize(floatingGenerator);
}

// Toggle entre tamaño completo y minimizado (barra pequeña) - sin destruir el DOM
function toggleMinimizeFloating() {
  if (!floatingGenerator) return;

  const content = floatingGenerator.querySelector('.generator-content');
  const handle = floatingGenerator.querySelector('#float-resize-handle');
  const header = floatingGenerator.querySelector('#float-header');
  const titleArea = header ? header.querySelector('div:first-child') : null;

  if (floatingGenerator.classList.contains('minimized')) {
    // === Restaurar tamaño completo ===
    floatingGenerator.classList.remove('minimized');
    if (content) content.style.display = '';
    if (handle) handle.style.display = '';

    if (floatingPrevSize) {
      floatingGenerator.style.width = floatingPrevSize.width;
      floatingGenerator.style.height = floatingPrevSize.height;
    } else {
      floatingGenerator.style.width = '1100px';
      floatingGenerator.style.height = 'auto';
    }

    // Restaurar el header original si fue modificado
    if (header && header.dataset.originalHtml) {
      header.innerHTML = header.dataset.originalHtml;
      // Re-wire los botones originales
      const newMinBtn = header.querySelector('#minimize-float');
      const newCloseBtn = header.querySelector('#close-float');
      if (newMinBtn) newMinBtn.onclick = () => toggleMinimizeFloating();
      if (newCloseBtn) newCloseBtn.onclick = () => { floatingGenerator.remove(); floatingGenerator = null; floatingPrevSize = null; };

      // Re-attach drag al header
      makeDraggable(floatingGenerator, header);
    }

    // Re-setup resize
    setupFloatingResize(floatingGenerator);

  } else {
    // === Minimizar a barra compacta ===
    floatingPrevSize = {
      width: floatingGenerator.style.width || '1100px',
      height: floatingGenerator.style.height || '720px'
    };

    floatingGenerator.classList.add('minimized');
    if (content) content.style.display = 'none';
    if (handle) handle.style.display = 'none';

    floatingGenerator.style.height = '46px';
    floatingGenerator.style.width = '340px';

    // Guardar HTML original del header para restaurar
    if (header && !header.dataset.originalHtml) {
      header.dataset.originalHtml = header.innerHTML;
    }

    // Convertir el header visualmente en barra minimizada (sin reemplazar todo para poder restaurar fácil)
    if (header) {
      header.style.cursor = 'move';
      // Ocultamos el contenido extra del header y mostramos solo lo esencial
      header.innerHTML = `
        <div class="minimized-bar w-full">
          <div class="title">
            <i class="fa-solid fa-magic"></i>
            <span>Generador flotante</span>
          </div>
          <div class="controls">
            <button id="restore-float" type="button" aria-label="Restaurar tamaño" title="Restaurar tamaño">⤢</button>
            <button id="close-min-float" type="button" aria-label="Cerrar" title="Cerrar">×</button>
          </div>
        </div>
      `;

      // Listeners para la barra minimizada
      const restore = header.querySelector('#restore-float');
      const closeM = header.querySelector('#close-min-float');

      if (restore) restore.onclick = (e) => { e.stopImmediatePropagation(); toggleMinimizeFloating(); };
      if (closeM) closeM.onclick = (e) => { e.stopImmediatePropagation(); floatingGenerator.remove(); floatingGenerator = null; floatingPrevSize = null; };

      // Drag de toda la barra minimizada
      makeDraggable(floatingGenerator, header);
    }
  }
}

function followPointer(event, paint, finish = () => {}) {
  const handle = event.currentTarget;
  const pointer = event.pointerId;
  const { clientX: startX, clientY: startY } = event;
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let frame = 0;
  let x = 0;
  let y = 0;

  event.preventDefault();
  handle.setPointerCapture(pointer);
  handle.addEventListener('pointermove', move => {
    if (move.pointerId !== pointer) return;
    x = move.clientX - startX;
    y = move.clientY - startY;
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      paint(x, y);
    });
  }, options);
  function stop(end) {
    if (end.pointerId !== pointer) return;
    listeners.abort();
    cancelAnimationFrame(frame);
    paint(x, y);
    finish();
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    handle.addEventListener(type, stop, options);
  }
}

function setupFloatingResize(element) {
  const handle = element.querySelector('#float-resize-handle');
  if (!handle) return;
  handle.onpointerdown = event => {
    if (event.button !== 0) return;
    const { left, top, width, height } = element.getBoundingClientRect();
    const maxWidth = Math.min(1400, window.innerWidth - Math.max(0, left));
    const maxHeight = Math.min(900, window.innerHeight - Math.max(0, top));
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
    element.style.transform = 'none';
    element.classList.add('is-resizing');
    followPointer(event, (x, y) => {
      element.style.width = `${Math.min(maxWidth, Math.max(620, width + x))}px`;
      element.style.height = `${Math.min(maxHeight, Math.max(420, height + y))}px`;
    }, () => element.classList.remove('is-resizing'));
  };
}

// Make popOut available for the "Sacar a flotante" inline button (ES modules)
window.popOutGenerator = popOutGenerator;

function wireRangeAndNumber(container, rangeSel, numSel, minVal, maxVal) {
  const range = container.querySelector(rangeSel);
  const num = container.querySelector(numSel);
  if (!range || !num) return;

  // Slider -> Number
  range.addEventListener('input', () => {
    num.value = range.value;
  });

  // Number -> Slider (with clamping)
  num.addEventListener('input', () => {
    let val = parseFloat(num.value);
    if (isNaN(val)) val = minVal;
    range.value = Math.min(Number(range.max || maxVal), Math.max(Number(range.min || minVal), val));
    num.value = range.value;
  });

  // Initial sync
  num.value = range.value;
}

// === MODEL CATEGORIES FOR GENERATOR ===

const MODEL_CATEGORIES = {
  gratuitos: [
    "Realistic Vision V6",
    "SDXL 1.0",
    "EpicRealism",
    "Anything V5",
    "DreamShaper V8"
  ],
  nsfw: [
    "Pony Diffusion V6",
    "Animagine XL 3.1",
    "RealPony NSFW",
    "AutismMix NSFW",
    "Deliberate V6",
    "Pony Realism"
  ],
  plus: [
    "Flux.1 Dev",
    "SD3.5 Large",
    "Juggernaut XL v9",
    "RealVisXL V5.0",
    "CyberRealistic",
    "Photon V1"
  ]
};

function initModelCategories(container) {
  const select = container.querySelector('#static-model');
  const tabs = container.querySelectorAll('#model-category-tabs .model-tab');
  if (!select || tabs.length === 0) return;

  // Prevent duplicate initialization if generator is reopened
  if (select.dataset.categoriesInitialized === 'true') return;
  select.dataset.categoriesInitialized = 'true';
  wireRangeAndNumber(container, '#static-steps', '#static-steps-num', 10, 150);
  wireRangeAndNumber(container, '#static-cfg', '#static-cfg-num', 1, 20);

  function populateSelect(category) {
    select.innerHTML = '';
    const models = MODEL_CATEGORIES[category] || MODEL_CATEGORIES.gratuitos;

    models.forEach(modelName => {
      const option = document.createElement('option');
      option.value = modelName;
      option.textContent = modelName;
      select.appendChild(option);
    });
  }

  function setActiveTab(activeTab) {
    tabs.forEach(tab => {
      const isActive = tab === activeTab;
      tab.classList.toggle('active', isActive);
    });
  }

  // Update the "Generar Imagen" button style based on selected category
  function updateGenerateButtonStyle(category) {
    const btn = container.querySelector('#static-generate-btn');
    if (!btn) return;

    // Remove all possible button styles + lock
    btn.classList.remove('generate-btn-neutral', 'generate-btn-nsfw', 'generate-btn-plus', 'btn-locked');

    // Remove previous lock icon if exists
    const existingIcon = btn.querySelector('.lock-icon');
    if (existingIcon) existingIcon.remove();

    if (category === 'gratuitos') {
      btn.classList.add('generate-btn-neutral');
    } else if (category === 'nsfw') {
      btn.classList.add('generate-btn-nsfw', 'btn-locked');
      addLockIcon(btn);
    } else if (category === 'plus') {
      btn.classList.add('generate-btn-plus', 'btn-locked');
      addLockIcon(btn);
    }
  }

  function addLockIcon(btn) {
    // Remove old icon if exists
    const oldIcon = btn.querySelector('.lock-icon');
    if (oldIcon) oldIcon.remove();

    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-lock lock-icon mr-2 text-black';
    btn.prepend(icon);

    // Remove previous listeners if any (using a flag)
    if (btn._lockHoverListeners) {
      btn.removeEventListener('mouseenter', btn._lockHoverListeners.enter);
      btn.removeEventListener('mouseleave', btn._lockHoverListeners.leave);
    }

    const enterHandler = () => {
      if (btn.classList.contains('btn-locked')) {
        icon.classList.remove('fa-lock', 'text-black');
        icon.classList.add('fa-ban', 'text-red-500');
      }
    };

    const leaveHandler = () => {
      if (btn.classList.contains('btn-locked')) {
        icon.classList.remove('fa-ban', 'text-red-500');
        icon.classList.add('fa-lock', 'text-black');
      }
    };

    btn.addEventListener('mouseenter', enterHandler);
    btn.addEventListener('mouseleave', leaveHandler);

    btn._lockHoverListeners = { enter: enterHandler, leave: leaveHandler };
  }

  // Click handlers for tabs
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const category = tab.dataset.category;
      populateSelect(category);
      setActiveTab(tab);
      updateGenerateButtonStyle(category);
    });
  });

  // Initialize with "Gratuitos" by default
  const defaultTab = container.querySelector('#model-category-tabs .model-tab[data-category="gratuitos"]');
  if (defaultTab) {
    populateSelect('gratuitos');
    setActiveTab(defaultTab);
    updateGenerateButtonStyle('gratuitos');
  }

  // === Advanced Generator Controls (Aspect Ratio, Resolution Lock, Format, Quality, Batch) ===
  initAdvancedGeneratorControls(container);
}

function makeDraggable(element, handle) {
  handle.onpointerdown = event => {
    if (event.button !== 0 || event.target.closest('button')) return;
    const rect = element.getBoundingClientRect();
    let left = rect.left;
    let top = rect.top;
    const maxLeft = Math.max(0, window.innerWidth - rect.width);
    const maxTop = Math.max(0, window.innerHeight - rect.height);
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
    element.style.transform = 'none';
    followPointer(event, (x, y) => {
      left = Math.max(0, Math.min(maxLeft, rect.left + x));
      top = Math.max(0, Math.min(maxTop, rect.top + y));
      element.style.transform = `translate(${left - rect.left}px, ${top - rect.top}px)`;
    }, () => {
      element.style.left = `${left}px`;
      element.style.top = `${top}px`;
      element.style.transform = 'none';
    });
  };
}

function createMinimizedButton() {
  const btn = document.createElement('button');
  btn.className = 'fixed bottom-6 right-6 z-[9999] px-4 py-2 rounded-2xl glass text-sm flex items-center gap-x-2';
  btn.innerHTML = `<i class="fa-solid fa-magic"></i> <span>Generador</span>`;
  btn.onclick = () => {
    if (floatingGenerator) {
      floatingGenerator.style.display = 'block';
    } else {
      popOutGenerator();
    }
    btn.remove();
  };
  document.body.appendChild(btn);
}

function exitGeneratorMode() {
  const generator = document.getElementById('generator-section')
  const hero = document.getElementById('hero')
  const backBtn = document.getElementById('back-btn')
  const credits = document.getElementById('credits-header')

  if (generator) generator.classList.add('hidden')
  if (hero) hero.style.display = 'flex'
  if (backBtn) backBtn.classList.add('hidden')
  if (credits) credits.classList.add('hidden')
}

// Make the function available for the inline onclick in HTML
window.exitGeneratorMode = exitGeneratorMode;

function openProfileModal() {
  alert('Funcionalidad de Login/Perfil se migrará en la siguiente fase.')
}

// === INIT ===
function init() {
  initCarousels()
  initGraphicsSettings()

  const backBtn = document.getElementById('back-btn')
  if (backBtn) backBtn.classList.add('hidden')

  // Wire the free models promo box + modal interactions (reliable, no inline onclick)
  setupFreeModelsModal()

  // Sección de encuestas interactiva (debajo del promo)
  setupEncuestas()

  // Set initial active nav
  if (window.location.hash === '#explore') {
    setActiveNav('explore')
  } else if (window.location.hash === '#suscripciones') {
    setActiveNav('suscripciones')
  } else {
    setActiveNav('home')
  }

  // Attach click handler for home icon to ensure it always returns to principal, even from explore view
  const homeIcon = document.getElementById('home-icon');
  if (homeIcon) {
    homeIcon.addEventListener('click', (e) => {
      e.preventDefault();
      goToHome();
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init)
} else {
  init()
}

// === Advanced Generator Controls (Aspect Ratios, Resolution Lock, Formats, Quality, Batch) ===
function initAdvancedGeneratorControls(container) {
  const widthInput = container.querySelector('#static-width');
  const heightInput = container.querySelector('#static-height');
  const lockBtn = container.querySelector('#lock-ratio-btn');
  const aspectTabs = container.querySelectorAll('#aspect-ratio-tabs .aspect-tab');
  const formatTabs = container.querySelectorAll('#output-format-tabs .format-tab');
  const qualityRange = container.querySelector('#static-quality');
  const qualityNum = container.querySelector('#static-quality-num');
  const qualityValue = container.querySelector('#quality-value');
  const randomSeedBtn = container.querySelector('#random-seed-btn');
  const seedInput = container.querySelector('#static-seed');
  const qualityTabs = [...container.querySelectorAll('#quality-preset-tabs .quality-tab')];
  const categoryTabs = [...container.querySelectorAll('#model-category-tabs .model-tab')];
  const generateButton = container.querySelector('#static-generate-btn');
  const warning = container.querySelector('#resolution-warning');
  const stepsRange = container.querySelector('#static-steps');
  const stepsNumber = container.querySelector('#static-steps-num');
  const batch = container.querySelector('#static-batch');

  if (!widthInput || !heightInput) return;

  let ratioLocked = true;
  let baseRatio = 1;

  const selectedCategory = () => categoryTabs.find(tab => tab.classList.contains('active')).dataset.category;
  const selectedQuality = () => qualityTabs.find(tab => tab.classList.contains('active')).dataset.quality;

  function showResolutionStatus(onGenerate = false) {
    const error = validateResolution(widthInput.valueAsNumber, heightInput.valueAsNumber,
      getPixelLimit(selectedQuality(), selectedCategory()));
    warning.textContent = error || (onGenerate ? IMAGE_DEMO_NOTICE : '');
    warning.classList.toggle('hidden', !warning.textContent);
  }

  function applyResolutionPreset() {
    const { ratio } = [...aspectTabs].find(tab => tab.classList.contains('active')).dataset;
    const { width, height } = calculateResolution(ratio, selectedQuality(), selectedCategory());
    widthInput.value = width;
    heightInput.value = height;
    const [aspectWidth, aspectHeight] = ratio.split(':').map(Number);
    baseRatio = aspectWidth / aspectHeight;
    showResolutionStatus();
  }

  function applyCategoryLimits() {
    const category = selectedCategory();
    const maxSteps = CATEGORY_STEP_LIMITS[category];
    stepsRange.max = maxSteps;
    stepsNumber.max = maxSteps;
    stepsNumber.value = stepsRange.value;
    batch.disabled = category === 'gratuitos';
    if (batch.disabled) batch.value = '1';
    applyResolutionPreset();
  }

  for (const tabs of [aspectTabs, qualityTabs]) {
    tabs.forEach(tab => tab.addEventListener('click', () => {
      tabs.forEach(item => item.classList.toggle('active', item === tab));
      applyResolutionPreset();
    }));
  }
  categoryTabs.forEach(tab => tab.addEventListener('click', applyCategoryLimits));
  generateButton.addEventListener('click', () => showResolutionStatus(true));

  // Resolution Lock
  if (lockBtn) {
    lockBtn.addEventListener('click', () => {
      ratioLocked = !ratioLocked;
      lockBtn.setAttribute('aria-pressed', String(ratioLocked));
      const icon = lockBtn.querySelector('i');
      if (icon) icon.className = ratioLocked ? 'fa-solid fa-lock text-xs' : 'fa-solid fa-lock-open text-xs';
      const ratio = widthInput.valueAsNumber / heightInput.valueAsNumber;
      if (ratioLocked && Number.isFinite(ratio) && ratio > 0) baseRatio = ratio;
    });
  }

  // Keep ratio when editing
  function handleDimensionChange(changedInput, otherInput, factor) {
    const value = changedInput.valueAsNumber;
    if (ratioLocked && Number.isSafeInteger(value) && value > 0) {
      otherInput.value = Math.max(1, Math.floor(value * factor));
    }
    showResolutionStatus();
  }

  widthInput.addEventListener('input', () => handleDimensionChange(widthInput, heightInput, 1 / baseRatio));
  heightInput.addEventListener('input', () => handleDimensionChange(heightInput, widthInput, baseRatio));

  // Format Tabs + Quality visibility
  function updateQualityVisibility(format) {
    const qualityContainer = qualityRange ? qualityRange.closest('div') : null;
    if (!qualityContainer) return;

    if (format === 'png') {
      qualityContainer.style.opacity = '0.4';
      qualityRange.disabled = true;
      qualityNum.disabled = true;
    } else {
      qualityContainer.style.opacity = '1';
      qualityRange.disabled = false;
      qualityNum.disabled = false;
    }
  }

  formatTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      formatTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      updateQualityVisibility(tab.dataset.format);
    });
  });

  // Initial quality visibility
  const initialFormat = container.querySelector('#output-format-tabs .format-tab.active')?.dataset.format || 'png';
  updateQualityVisibility(initialFormat);

  // Quality sync
  if (qualityRange && qualityNum && qualityValue) {
    qualityRange.addEventListener('input', () => {
      qualityNum.value = qualityRange.value;
      qualityValue.textContent = qualityRange.value;
    });
    qualityNum.addEventListener('input', () => {
      qualityRange.value = qualityNum.value;
      qualityValue.textContent = qualityNum.value;
    });
  }

  // Random Seed
  if (randomSeedBtn && seedInput) {
    randomSeedBtn.addEventListener('click', () => {
      seedInput.value = Math.floor(Math.random() * 9999999999);
    });
  }

  applyCategoryLimits();
}

// === Free Models Modal (floating WOW view) ===
let modelsEntrance;
document.addEventListener('gisr:graphicschange', () => {
  if (!allowsDecorativeMotion()) modelsEntrance?.cancel();
});

function showFreeModelsModal() {
  const modal = document.getElementById('free-models-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  if (allowsDecorativeMotion()) {
    modelsEntrance = modal.querySelector('.premium-modal-content')?.animate(
      [{ opacity: 0, transform: 'scale(.98)' }, { opacity: 1, transform: 'scale(1)' }],
      { duration: 180, easing: 'ease-out' }
    );
  }
}

function hideFreeModelsModal() {
  modelsEntrance?.cancel();
  document.getElementById('free-models-modal')?.classList.add('hidden');
}

function useFreeModel(modelName) {
  hideFreeModelsModal();
  scrollToGenerator();

  const gen = document.getElementById('generator-section');
  if (!gen) return;
  const freeTab = gen.querySelector('#model-category-tabs [data-category="gratuitos"]');
  const select = gen.querySelector('#static-model');
  freeTab?.click();
  if (select && MODEL_CATEGORIES.gratuitos.includes(modelName)) select.value = modelName;
}

function setupFreeModelsModal() {
  // Promo box click -> open modal (the reliable way, survives module timing)
  const promo = document.getElementById('free-promo-box');
  if (promo) {
    promo.addEventListener('click', () => {
      showFreeModelsModal();
    });
  }

  const modal = document.getElementById('free-models-modal');
  if (!modal) return;

  // Backdrop click (on the dark overlay itself) closes
  modal.addEventListener('click', (e) => {
    if (e.target.id === 'free-models-modal') {
      hideFreeModelsModal();
    }
  });

  // Stop propagation on the content card so backdrop doesn't fire
  const contentBox = modal.querySelector('.premium-modal-content');
  if (contentBox) {
    contentBox.addEventListener('click', (e) => e.stopPropagation());
  }

  // X close button
  const closeX = document.getElementById('free-modal-close');
  if (closeX) {
    closeX.addEventListener('click', hideFreeModelsModal);
  }

  // Bottom "Cerrar" button
  const closeBottom = document.getElementById('free-modal-close-bottom');
  if (closeBottom) {
    closeBottom.addEventListener('click', hideFreeModelsModal);
  }

  // "Usar este modelo" buttons on the cards (data-model driven)
  modal.querySelectorAll('.use-model-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const name = btn.dataset.model;
      if (name) useFreeModel(name);
    });

  });
}

// Close with Escape key (works globally)
document.addEventListener('keydown', function(e) {
  if (e.key === 'Escape') {
    const modal = document.getElementById('free-models-modal');
    if (modal && !modal.classList.contains('hidden')) {
      hideFreeModelsModal();
    }
  }
});

// Expose for any remaining inline or debugging (ES module)
window.showFreeModelsModal = showFreeModelsModal;
window.hideFreeModelsModal = hideFreeModelsModal;
window.useFreeModel = useFreeModel;

// ========================================================
// SEARCH / DISCOVERY VIEW - Pinterest style infinite feed
// Activated from top nav magnifying glass
// ========================================================

let searchOrder = [];

let searchCurrentIndex = 0;
let searchObserver = null;

function openExploreView() {
  const mainContent = document.getElementById('main-content');
  const exploreView = document.getElementById('explore-view');
  const grid = document.getElementById('explore-grid');

  if (!exploreView || !grid) return;

  // Hide main landing content
  if (mainContent) mainContent.classList.add('main-hidden');

  // Show explore view (clean notebook-like page)
  exploreView.classList.remove('hidden');
  exploreView.scrollTop = 0;

  // Reset and render initial batch if empty
  if (grid.children.length === 0) {
    loadInitialSearchImages();
  }

  // Focus search input
  setTimeout(() => {
    const input = document.getElementById('explore-search-input');
    if (input) input.focus();
  }, 300);

  // Wire search input (filter)
  const input = document.getElementById('explore-search-input');
  if (input && !input._wired) {
    input._wired = true;
    input.addEventListener('input', () => {
      filterSearchImages(input.value);
    });
  }

  // Update URL so it "feels" like a real page change (SPA navigation)
  if (window.location.hash !== '#explore') {
    history.pushState({ view: 'explore' }, '', '#explore');
  }

  // set active nav
  setActiveNav('explore');
}

function closeExploreView() {
  const mainContent = document.getElementById('main-content');
  const exploreView = document.getElementById('explore-view');

  if (exploreView) exploreView.classList.add('hidden');
  if (mainContent) mainContent.classList.remove('main-hidden');

  // Optional: clear search input
  const input = document.getElementById('explore-search-input');
  if (input) input.value = '';
  searchObserver?.disconnect();
  document.getElementById('explore-grid')?.replaceChildren();

  // Restore clean URL (remove the #explore "page")
  if (window.location.hash === '#explore') {
    history.replaceState({}, '', window.location.pathname + window.location.search);
  }

  setActiveNav('home');
}

function goToHome() {
  // Close any open special views
  closeExploreView();
  closeSuscripcionesView();
  // ensure main is visible
  const mainContent = document.getElementById('main-content');
  if (mainContent) mainContent.classList.remove('main-hidden');
  // clear hash
  if (window.location.hash) {
    history.replaceState({}, '', window.location.pathname + window.location.search);
  }
  // set active
  setActiveNav('home');
}

function setActiveNav(section) {
  // remove active from all
  document.querySelectorAll('.top-nav-icon').forEach(icon => {
    icon.classList.remove('active');
  });

  let activeIcon = null;
  if (section === 'home') {
    activeIcon = document.querySelector('.top-nav-icon[title="Inicio"]');
  } else if (section === 'explore') {
    activeIcon = document.querySelector('.top-nav-icon[title="Explorar"]');
  } else if (section === 'suscripciones') {
    activeIcon = document.querySelector('.top-nav-icon[title="Suscripciones"]');
  }
  if (activeIcon) {
    activeIcon.classList.add('active');
  }
}

function clearExploreSearch() {
  const input = document.getElementById('explore-search-input');
  if (input) input.value = '';
  loadInitialSearchImages();
}

function loadInitialSearchImages() {
  const grid = document.getElementById('explore-grid');
  if (!grid) return;
  searchOrder = [...exploreImages];
  for (let end = searchOrder.length - 1; end > 0; end -= 1) {
    const picked = Math.floor(Math.random() * (end + 1));
    [searchOrder[end], searchOrder[picked]] = [searchOrder[picked], searchOrder[end]];
  }
  const first = searchOrder.slice(0, 16);
  grid.replaceChildren(...first.map(createSearchImageCard));
  searchCurrentIndex = first.length;
  setupSearchInfiniteScroll(grid);
}

function createSearchImageCard([label, hue, slot, aspectRatio, asset]) {
  const wrapper = document.createElement('div');
  wrapper.className = 'search-image-card gallery-preview group';
  wrapper.dataset.visualSlot = slot;
  wrapper.style.setProperty('--preview-hue', hue);
  wrapper.style.aspectRatio = aspectRatio;
  wrapper.setAttribute('role', 'img');
  wrapper.setAttribute('aria-label', label);
  appendGalleryPhoto(wrapper, asset);

  const caption = document.createElement('span');
  caption.className = 'absolute inset-x-0 bottom-0 bg-black/50 p-3 text-xs font-medium opacity-0 group-hover:opacity-100';
  caption.textContent = label;
  wrapper.append(caption);
  return wrapper;
}

function setupSearchInfiniteScroll(grid) {
  searchObserver?.disconnect();
  let sentinel = document.getElementById('explore-sentinel');
  if (!sentinel) {
    sentinel = document.createElement('div');
    sentinel.id = 'explore-sentinel';
    sentinel.style.height = '10px';
    grid.after(sentinel);
  }
  function loadRemaining() {
    const next = searchOrder.slice(searchCurrentIndex, searchCurrentIndex + 10);
    grid.append(...next.map(createSearchImageCard));
    searchCurrentIndex += next.length;
    if (searchCurrentIndex >= searchOrder.length) searchObserver?.disconnect();
  }
  if (!('IntersectionObserver' in window)) {
    loadRemaining();
    return;
  }
  searchObserver = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) loadRemaining();
  }, { root: document.getElementById('explore-view'), rootMargin: '200px' });
  searchObserver.observe(sentinel);
}

function filterSearchImages(query) {
  const grid = document.getElementById('explore-grid');
  if (!grid) return;
  const term = query.toLowerCase().trim();
  if (!term) {
    loadInitialSearchImages();
    return;
  }
  searchObserver?.disconnect();
  const filtered = exploreImages.filter(([label]) => label.toLowerCase().includes(term));
  if (filtered.length) {
    grid.replaceChildren(...filtered.map(createSearchImageCard));
    return;
  }
  const empty = document.createElement('div');
  empty.className = 'col-span-full text-center py-12 text-white/50';
  empty.textContent = `No se encontraron imágenes para "${query}"`;
  grid.replaceChildren(empty);
}

// Make functions available if needed
window.openExploreView = openExploreView;
window.closeExploreView = closeExploreView;
window.goToHome = goToHome;

// ============================================
// SECCIÓN DE ENCUESTAS (debajo del promo)
// Demostración con conteos iniciales y votos locales.
// ============================================

const POLL_KEY = 'gisr_poll_demo_v2';

function getPollData() {
  try {
    const saved = localStorage.getItem(POLL_KEY);
    if (saved) return JSON.parse(saved);
  } catch (e) {}
  return {
    "Realistic Vision V6": 67,
    "SDXL 1.0": 54,
    "EpicRealism": 41,
    "Anything V5": 38,
    "DreamShaper V8": 43
  };
}

function savePollData(data) {
  try {
    localStorage.setItem(POLL_KEY, JSON.stringify(data));
  } catch (e) {}
}

function renderPollOptions(container, data) {
  if (!container) return;
  container.innerHTML = '';

  const total = Object.values(data).reduce((a, b) => a + b, 0);

  MODEL_CATEGORIES.gratuitos.forEach(model => {
    const votes = Number(data[model]) || 0;
    const pct = total > 0 ? Math.round((votes / total) * 100) : 0;

    const row = document.createElement('div');
    row.className = 'poll-option group flex items-center gap-2 cursor-pointer p-1 rounded-2xl hover:bg-white/5 transition';
    row.innerHTML = `
      <div class="flex-1">
        <div class="flex items-center justify-between text-xs mb-0.5">
          <span class="font-medium">${model}</span>
          <span class="text-emerald-400 tabular-nums">${votes} <span class="text-white/50">(${pct}%)</span></span>
        </div>
        <div class="h-1.5 bg-white/10 rounded-full overflow-hidden">
          <div class="h-1.5 bg-gradient-to-r from-emerald-400 to-emerald-300 transition-all" style="width: ${pct}%"></div>
        </div>
      </div>
      <button type="button" class="vote-btn text-[10px] px-2 py-0.5 rounded-xl bg-emerald-400/90 hover:bg-emerald-400 text-black font-bold transition">Votar</button>
    `;

    row.querySelector('.vote-btn').addEventListener('click', () => attemptVote(model));
    container.appendChild(row);
  });
}

function attemptVote(model) {
  const container = document.getElementById('poll-options');
  const data = getPollData();
  data[model] = (Number(data[model]) || 0) + 1;
  savePollData(data);
  renderPollOptions(container, data);
  updatePollTotal(data);
  document.getElementById('poll-feedback').textContent = 'Voto añadido en este navegador.';
}

function updatePollTotal(data) {
  const totalEl = document.getElementById('poll-total-votes');
  if (!totalEl) return;
  const total = Object.values(data).reduce((a, b) => a + b, 0);
  totalEl.textContent = total;
}

function setupEncuestas() {
  const container = document.getElementById('poll-options');
  if (!container) return;

  const data = getPollData();
  renderPollOptions(container, data);
  updatePollTotal(data);
}

// ========================================================
// 🌿 PARTÍCULAS GLOBALES - Burbujas y figuras para toda la interfaz
// (para que el fondo oscuro no se vea muerto)
// ========================================================

// ========================================================
// HASH-BASED NAVIGATION for the explore view
// This makes it feel like a real "redirect" to a new page (#explore)
// without full page reload. Back button works, URL changes.
// Modern SPAs (Pinterest, TikTok, etc.) do exactly this.
// ========================================================

function handleHashNavigation() {
  const hash = window.location.hash;

  if (hash === '#explore') {
    const exploreView = document.getElementById('explore-view');
    if (exploreView && exploreView.classList.contains('hidden')) {
      openExploreView();
    }
  } else if (hash === '#suscripciones') {
    const susView = document.getElementById('suscripciones-view');
    if (susView && susView.classList.contains('hidden')) {
      openSuscripcionesView();
    }
  } else {
    // Close any special views when hash is cleared or unknown
    const exploreView = document.getElementById('explore-view');
    const susView = document.getElementById('suscripciones-view');

    if (exploreView && !exploreView.classList.contains('hidden')) {
      closeExploreView();
    }
    if (susView && !susView.classList.contains('hidden')) {
      closeSuscripcionesView();
    }
  }
}

window.addEventListener('hashchange', handleHashNavigation);

// Check on initial page load (in case user bookmarks #explore or refreshes)
window.addEventListener('load', () => {
  // Clean up old #search hash if present (to keep main page URL clean)
  if (window.location.hash === '#search') {
    history.replaceState({}, '', window.location.pathname + window.location.search);
  }
  if (window.location.hash === '#explore') {
    // Small delay to ensure everything is initialized
    setTimeout(() => {
      const exploreView = document.getElementById('explore-view');
      if (exploreView && exploreView.classList.contains('hidden')) {
        openExploreView();
      }
    }, 150);
  }
  if (window.location.hash === '#suscripciones') {
    setTimeout(() => {
      const susView = document.getElementById('suscripciones-view');
      if (susView && susView.classList.contains('hidden')) {
        openSuscripcionesView();
      }
    }, 150);
  }
});

// Also expose a direct "navigate" helper
window.navigateToExplore = () => {
  window.location.hash = '#explore';
};

// ========================================================
// SUSCRIPCIONES VIEW - Página completa de planes y pagos
// 3 tiers con colores neón cíclicos, ofertas, beneficios, etc.
// ========================================================

let currentBilling = 'monthly';

function openSuscripcionesView() {
  const mainContent = document.getElementById('main-content');
  const exploreView = document.getElementById('explore-view');
  const susView = document.getElementById('suscripciones-view');

  if (!susView) return;

  // Hide everything else
  if (mainContent) mainContent.classList.add('main-hidden');
  if (exploreView) exploreView.classList.add('hidden');

  // Show suscripciones
  susView.classList.remove('hidden');

  // Set URL
  if (window.location.hash !== '#suscripciones') {
    history.pushState({ view: 'suscripciones' }, '', '#suscripciones');
  }

  // Set active nav (fire icon)
  setActiveNav('suscripciones');

  // Ensure prices are correct
  updatePrices();
}

function closeSuscripcionesView() {
  const susView = document.getElementById('suscripciones-view');
  if (susView) susView.classList.add('hidden');

  // Go back to main
  const mainContent = document.getElementById('main-content');
  if (mainContent) mainContent.classList.remove('main-hidden');

  // Clear hash if it was suscripciones
  if (window.location.hash === '#suscripciones') {
    history.replaceState({}, '', window.location.pathname + window.location.search);
  }

  setActiveNav('home');
}

function switchBilling(type) {
  currentBilling = type;

  // Update toggle buttons
  const monthlyBtn = document.getElementById('billing-monthly');
  const annualBtn = document.getElementById('billing-annual');

  if (monthlyBtn && annualBtn) {
    if (type === 'monthly') {
      monthlyBtn.classList.add('bg-white/10', 'active-billing');
      annualBtn.classList.remove('bg-white/10', 'active-billing');
    } else {
      annualBtn.classList.add('bg-white/10', 'active-billing');
      monthlyBtn.classList.remove('bg-white/10', 'active-billing');
    }
  }

  updatePrices();
}

function updatePrices() {
  const basic = document.getElementById('price-basic');
  const nsfw = document.getElementById('price-nsfw');
  const plus = document.getElementById('price-plus');

  const periodBasic = document.getElementById('period-basic');
  const periodNsfw = document.getElementById('period-nsfw');
  const periodPlus = document.getElementById('period-plus');

  if (!basic || !nsfw || !plus) return;

  const isAnnual = currentBilling === 'annual';

  if (isAnnual) {
    basic.textContent = '0';
    nsfw.textContent = '95.88';
    plus.textContent = '191.88';

    if (periodBasic) periodBasic.textContent = '/año';
    if (periodNsfw) periodNsfw.textContent = '/año';
    if (periodPlus) periodPlus.textContent = '/año';
  } else {
    basic.textContent = '0';
    nsfw.textContent = '9.99';
    plus.textContent = '19.99';

    if (periodBasic) periodBasic.textContent = '/mes';
    if (periodNsfw) periodNsfw.textContent = '/mes';
    if (periodPlus) periodPlus.textContent = '/mes';

    // reset offers for monthly
    const labelNsfw = document.getElementById('offer-label-nsfw');
    const textNsfw = document.getElementById('offer-text-nsfw');
    const labelPlus = document.getElementById('offer-label-plus');
    const textPlus = document.getElementById('offer-text-plus');

    if (labelNsfw) labelNsfw.textContent = 'Oferta de lanzamiento';
    if (textNsfw) textNsfw.textContent = 'Primer mes a $4.99 • Luego normal';
    if (labelPlus) labelPlus.textContent = 'Oferta anual';
    if (textPlus) textPlus.textContent = 'Primeros 3 meses a $12.99 • Ahorra $84/año';
  }

  // For annual, adjust offers
  if (isAnnual) {
    const labelNsfw = document.getElementById('offer-label-nsfw');
    const textNsfw = document.getElementById('offer-text-nsfw');
    const labelPlus = document.getElementById('offer-label-plus');
    const textPlus = document.getElementById('offer-text-plus');

    if (labelNsfw) labelNsfw.textContent = 'Oferta anual';
    if (textNsfw) textNsfw.textContent = 'Ahorra 20% pagando anual • $95.88/año';
    if (labelPlus) labelPlus.textContent = 'Oferta anual';
    if (textPlus) textPlus.textContent = 'Ahorra 20% pagando anual • $191.88/año';
  }
}

function subscribePlan(plan) {
  const susView = document.getElementById('suscripciones-view');

  // Create a nice fake checkout modal
  const modal = document.createElement('div');
  modal.className = 'fixed inset-0 z-[999] flex items-center justify-center bg-black/80 p-4';

  let planName = '';
  let price = '';
  let color = '';

  if (plan === 'basico') {
    planName = 'Básico';
    price = currentBilling === 'monthly' ? '$0' : '$0';
    color = 'text-white';
  } else if (plan === 'nsfw') {
    planName = 'NSFW';
    price = currentBilling === 'monthly' ? '$9.99' : '$95.88';
    color = 'text-violet-300';
  } else {
    planName = 'PLUS';
    price = currentBilling === 'monthly' ? '$19.99' : '$191.88';
    color = 'text-yellow-300';
  }

  modal.innerHTML = `
    <div class="w-full max-w-md glass rounded-3xl p-8 border border-white/10">
      <div class="flex justify-between items-start mb-6">
        <div>
          <h3 class="text-2xl font-semibold">Suscripción ${planName}</h3>
          <p class="text-sm text-white/50">Facturación ${currentBilling}</p>
        </div>
        <div class="text-right">
          <div class="text-3xl font-bold ${color}">${price}</div>
          <div class="text-xs text-white/50">${currentBilling === 'monthly' ? '/mes' : '/año'}</div>
        </div>
      </div>

      <div class="mb-6 text-sm">
        <div class="flex items-center justify-between py-2 border-b border-white/10">
          <span>Plan seleccionado</span>
          <span class="font-medium">${planName}</span>
        </div>
        <div class="flex items-center justify-between py-2 border-b border-white/10">
          <span>Próximo cobro</span>
          <span>15 de ${new Date().toLocaleString('es', {month:'long'})}</span>
        </div>
      </div>

      <p class="mb-6 text-sm text-white/60">Simulación de pago sin cargos ni datos bancarios.</p>

      <div class="flex gap-3">
        <button onclick="this.closest('.fixed').remove()" class="flex-1 py-3 rounded-2xl border border-white/20 hover:bg-white/5 font-medium">Cancelar</button>
        <button onclick="completeSubscription('${plan}', this)" class="flex-1 py-3 rounded-2xl bg-emerald-400 text-black font-extrabold tracking-wider hover:bg-emerald-300">Simular pago</button>
      </div>

      <div class="text-[10px] text-center text-white/40 mt-4">La contratación y la política de privacidad estarán disponibles al habilitar el servicio.</div>
    </div>
  `;

  document.body.appendChild(modal);
}

function completeSubscription(plan, btn) {
  btn.textContent = '¡Procesando!';
  btn.disabled = true;

  setTimeout(() => {
    btn.closest('.fixed').remove();

    // Show success toast
    const toast = document.createElement('div');
    toast.className = 'fixed bottom-6 left-1/2 -translate-x-1/2 glass px-6 py-3 rounded-3xl text-sm flex items-center gap-3 z-[999] border border-emerald-400/30';
    toast.innerHTML = `
      <i class="fa-solid fa-check-circle text-emerald-400"></i>
      <span>Simulación completada para el plan <strong>${plan.toUpperCase()}</strong>.</span>
    `;
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.transition = 'all 0.3s';
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 300);
    }, 2800);

    // Optionally close the suscripciones view and go back to main
    closeSuscripcionesView();
  }, 1400);
}

function buyCreditPack(credits, price) {
  const modal = document.createElement('div');
  modal.className = 'fixed inset-0 z-[999] flex items-center justify-center bg-black/80 p-4';

  modal.innerHTML = `
    <div class="w-full max-w-sm glass rounded-3xl p-7 border border-white/10">
      <h3 class="text-2xl font-semibold mb-1">Pack de ${credits} Créditos</h3>
      <div class="text-4xl font-bold text-emerald-400 mb-4">$${price}</div>

      <div class="text-sm mb-6 text-white/70">
        Simulación de compra sin cargos ni cambios en el saldo.
      </div>

      <div class="flex gap-3">
        <button onclick="this.closest('.fixed').remove()" class="flex-1 py-3 rounded-2xl border border-white/20 hover:bg-white/5 font-medium">Cancelar</button>
        <button onclick="completeCreditPurchase(${credits}, ${price}, this)" class="flex-1 py-3 rounded-2xl bg-emerald-400 text-black font-extrabold tracking-wider hover:bg-emerald-300">Simular compra</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
}

function completeCreditPurchase(credits, price, btn) {
  btn.textContent = 'Procesando...';
  btn.disabled = true;

  setTimeout(() => {
    btn.closest('.fixed').remove();

    const toast = document.createElement('div');
    toast.className = 'fixed bottom-6 left-1/2 -translate-x-1/2 glass px-6 py-3 rounded-3xl text-sm flex items-center gap-3 z-[999] border border-emerald-400/30';
    toast.innerHTML = `
      <i class="fa-solid fa-check-circle text-emerald-400"></i>
      <span>Simulación completada: ${credits} créditos (USD ${price}).</span>
    `;
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.transition = 'all 0.3s';
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 300);
    }, 2800);
  }, 1200);
}

// Credit consumption model for image generation
// Base: 512x512 @ 20 steps = 1 crédito
// Scales linearly with pixel area and steps
function calculateCreditCost(width, height, steps) {
  const baseArea = 512 * 512; // 262144
  const baseSteps = 20;
  const areaCost = (width * height) / baseArea;
  const stepsCost = steps / baseSteps;
  return Math.max(1, Math.ceil(areaCost * stepsCost));
}

function switchToSuscripcionesFromHash() {
  const susView = document.getElementById('suscripciones-view');
  if (susView && susView.classList.contains('hidden')) {
    openSuscripcionesView();
  }
}

// Expose
window.openSuscripcionesView = openSuscripcionesView;
window.closeSuscripcionesView = closeSuscripcionesView;
window.navigateToSuscripciones = () => { window.location.hash = '#suscripciones'; };

// Add to the hash handler
// (we'll extend the existing handleExploreHash or add a combined handler)
