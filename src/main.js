import './style.css'
import { hasVerifiedNSFW } from './features/age/ageVerification.js'
import { showAgeGateModal } from './features/age/AgeGateModal.js'
import { initCarousels } from './features/verticalCarousels.js'
import { transitionToNSFW, isInNSFWMode, triggerGoldHorizontalEffect, adjustGeneratorForStripExpansion } from './features/nsfwTransition.js'
import { CATEGORY_STEP_LIMITS, calculateResolution, getPixelLimit, validateResolution } from './features/generatorResolution.js'
import { verticalImages, horizontalImages } from './data/images.js'



// === VERTICAL CAROUSELS ===


// === HORIZONTAL STRIP ===




// === AGE VERIFICATION ===




// === GLOBALS ===
window.showNSFWContent = () => {
  if (isInNSFWMode() && hasVerifiedNSFW()) {
    // Second click on the gold button: fade horizontal images + gold overlay on strip (both 1s simultaneous)
    triggerGoldHorizontalEffect();
  } else {
    showAgeGateModal(() => {
      if (isInNSFWMode()) triggerGoldHorizontalEffect();
      else transitionToNSFW();
    });
  }
}

// === NAVIGATION & UI ===

// Change this value to control how many pixels the button scrolls down
const SCROLL_TO_GENERATOR_OFFSET = 1050;

// Este Y marca el "punto de referencia" en el documento.
// El botón "Comenzar a Generar" scrollea para que este punto quede cómodo en pantalla.
const GENERATOR_TARGET_CENTER_Y = 1500;

// Solo afecta a la interfaz del generador (la caja grande que aparece).
// Con 50 aquí, la interfaz queda 50px más abajo que el punto de scroll marcado arriba.
// El scroll del botón NO se mueve.
const GENERATOR_VISUAL_OFFSET = 150;

function scrollToGenerator() {
  // Always scroll to the same document position so the generator appears in a consistent spot,
  // no matter where the user currently is on the page.
  // We scroll so that GENERATOR_TARGET_CENTER_Y ends up in a comfortable part of the viewport.
  const targetScrollY = GENERATOR_TARGET_CENTER_Y - Math.round(window.innerHeight * 0.35);
  window.scrollTo({
    top: Math.max(0, targetScrollY),
    behavior: 'smooth'
  });

  // Después de ~1.1s de apretar el botón, mostramos la sección estática del generador
  // (con un pequeño offset visual abajo si GENERATOR_VISUAL_OFFSET > 0).
  // La movemos a body para que el absolute top use coordenadas del documento.
  setTimeout(() => {
    const generatorSection = document.getElementById('generator-section');
    if (!generatorSection) return;

    // Mover a body para que el posicionamiento absolute sea relativo al origen del documento (0,0)
    if (generatorSection.parentElement !== document.body) {
      document.body.appendChild(generatorSection);
    }

    generatorSection.classList.remove('hidden');
    generatorSection.style.position = 'absolute';
    generatorSection.style.zIndex = '60';

    // Forzar layout para medir la altura real después de mostrarse
    void generatorSection.offsetHeight;

    // Medir altura real (más preciso que estimado)
    const actualHeight = generatorSection.offsetHeight || 620;

    // Centro del generador = GENERATOR_TARGET_CENTER_Y + offset visual
    // (el scroll apunta al Y puro, pero la caja aparece un poco más abajo)
    const top = GENERATOR_TARGET_CENTER_Y + GENERATOR_VISUAL_OFFSET - (actualHeight / 2);

    // Centrado horizontal + bias manual a la izquierda (el usuario quiere que esté más a la izquierda)
    void generatorSection.offsetWidth; // force layout
    const elementWidth = generatorSection.offsetWidth;
    let centeredLeft = (window.innerWidth - elementWidth) / 2;
    centeredLeft = centeredLeft - 150; // bias de 150px a la izquierda (50px más a la derecha que antes)
    generatorSection.style.left = `${Math.max(20, centeredLeft)}px`;
    generatorSection.style.right = 'auto';
    generatorSection.style.transform = 'none';
    generatorSection.style.margin = '0';
    generatorSection.style.top = `${Math.max(0, top)}px`;

    // Asegurar que haya espacio para scrollear más allá de esta sección
    document.body.style.paddingBottom = '3400px';

    // React to current strip height (in case NSFW is already active)
    adjustGeneratorForStripExpansion();

    // Darle vida al generador con burbujas y figuras verde-azul (fondo espléndido)
    spawnGeneratorParticles();

    // Wire sliders <-> numbers for static generator (once it's visible)
    setTimeout(() => {
      initModelCategories(generatorSection);
    }, 50);
  }, 1100);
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
  floatingGenerator.className = 'floating-generator fixed z-[9999] glass rounded-3xl p-8 w-[1100px] text-white shadow-2xl';
  floatingGenerator.style.backdropFilter = 'blur(28px)';
  floatingGenerator.style.background = 'rgba(15, 15, 18, 0.72)';
  floatingGenerator.style.border = '1px solid rgba(255,255,255,0.12)';
  floatingGenerator.style.minHeight = '720px';

  floatingGenerator.innerHTML = `
    <div class="flex justify-between items-center mb-4 cursor-move" id="float-header">
      <div>
        <div class="font-semibold text-2xl tracking-tight">Generador</div>
        <div class="text-white/60 text-sm -mt-0.5">Vista previa del generador.</div>
      </div>
      <div class="flex gap-x-2 text-sm">
        <button id="minimize-float" class="px-3 py-1 hover:text-white/70" title="Minimizar (sin cerrar)">−</button>
        <button id="close-float" class="px-3 py-1 hover:text-white/70" title="Cerrar">×</button>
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

    <button class="mt-6 w-full py-4 rounded-2xl text-lg font-semibold animated-purple-btn tracking-[0.5px]">
      Generar Imagen
    </button>

    <!-- Resize handle -->
    <div class="resize-handle" id="float-resize-handle"></div>
  `;

  document.body.appendChild(floatingGenerator);

  // Posición inicial (fixed, se puede mover libremente por toda la pantalla)
  floatingGenerator.style.top = '100px';
  floatingGenerator.style.left = '50%';
  floatingGenerator.style.transform = 'translateX(-50%)';
  floatingGenerator.style.right = 'auto';

  // Drag por el header (funciona en estado normal y minimizado)
  const header = floatingGenerator.querySelector('#float-header');
  makeDraggable(floatingGenerator, header);

  // Wire sliders
  wireRangeAndNumber(floatingGenerator, '#float-steps', '#float-steps-num', 1, 150);
  wireRangeAndNumber(floatingGenerator, '#float-cfg', '#float-cfg-num', 1, 20);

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
      const originalContent = header.innerHTML;
      header.innerHTML = `
        <div class="minimized-bar w-full">
          <div class="title">
            <i class="fa-solid fa-magic"></i>
            <span>Generador flotante</span>
          </div>
          <div class="controls">
            <button id="restore-float" title="Restaurar tamaño">⤢</button>
            <button id="close-min-float" title="Cerrar">×</button>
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

function setupFloatingResize(el) {
  const handle = el.querySelector('#float-resize-handle');
  if (!handle) return;

  let startX, startY, startW, startH;

  handle.onmousedown = (e) => {
    e.preventDefault();
    startX = e.clientX;
    startY = e.clientY;
    startW = el.offsetWidth;
    startH = el.offsetHeight;

    document.onmousemove = (ev) => {
      const newW = Math.max(620, Math.min(1400, startW + (ev.clientX - startX)));
      const newH = Math.max(420, Math.min(900, startH + (ev.clientY - startY)));
      el.style.width = newW + 'px';
      el.style.height = newH + 'px';
    };

    document.onmouseup = () => {
      document.onmousemove = null;
      document.onmouseup = null;
    };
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
  let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;

  handle.onmousedown = dragMouseDown;

  function dragMouseDown(e) {
    e.preventDefault();
    pos3 = e.clientX;
    pos4 = e.clientY;
    document.onmouseup = closeDragElement;
    document.onmousemove = elementDrag;
  }

  function elementDrag(e) {
    e.preventDefault();
    pos1 = pos3 - e.clientX;
    pos2 = pos4 - e.clientY;
    pos3 = e.clientX;
    pos4 = e.clientY;
    element.style.top = (element.offsetTop - pos2) + "px";
    element.style.left = (element.offsetLeft - pos1) + "px";
    element.style.right = 'auto';
  }

  function closeDragElement() {
    document.onmouseup = null;
    document.onmousemove = null;
  }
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

  const backBtn = document.getElementById('back-btn')
  if (backBtn) backBtn.classList.add('hidden')

  // Wire the free models promo box + modal interactions (reliable, no inline onclick)
  setupFreeModelsModal()

  // Magia global: burbujas + figuras flotantes en todo el sitio (para revivir el fondo oscuro)
  initGlobalMagicParticles()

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
    warning.textContent = error || (onGenerate ? 'La generación todavía requiere conectar un proveedor.' : '');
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
function showFreeModelsModal() {
  const modal = document.getElementById('free-models-modal');
  if (!modal) return;
  const content = modal.querySelector('.premium-modal-content');
  const bubblesLayer = modal.querySelector('.modal-magic-bubbles');
  modal.classList.remove('hidden');

  // Little entrance pop + shine for extra magic
  if (content) {
    content.style.transition = 'none';
    content.style.transform = 'scale(0.96)';
    content.style.opacity = '0';
    // force reflow
    void content.offsetHeight;
    content.style.transition = 'transform 220ms cubic-bezier(0.23, 1, 0.32, 1), opacity 180ms ease';
    content.style.transform = 'scale(1)';
    content.style.opacity = '1';
  }

  // Spawn a bunch of rising magic bubbles (the "burbujas" the user asked for)
  if (bubblesLayer) {
    spawnMagicBubbles(bubblesLayer, 18);
  }
}

function hideFreeModelsModal() {
  const modal = document.getElementById('free-models-modal');
  if (!modal) return;
  const content = modal.querySelector('.premium-modal-content');

  // Clear any leftover bubbles quickly
  const bubblesLayer = modal.querySelector('.modal-magic-bubbles');
  if (bubblesLayer) bubblesLayer.innerHTML = '';

  if (content) {
    content.style.transition = 'transform 160ms ease, opacity 140ms ease';
    content.style.transform = 'scale(0.97)';
    content.style.opacity = '0';
    setTimeout(() => {
      modal.classList.add('hidden');
      // reset for next open
      content.style.transform = '';
      content.style.opacity = '';
      content.style.transition = '';
    }, 140);
  } else {
    modal.classList.add('hidden');
  }
}

// === Super magic bubbles (rising, floating, color shifting, disappearing) ===
function spawnMagicBubbles(container, count = 14) {
  container.innerHTML = ''; // clean previous

  for (let i = 0; i < count; i++) {
    const b = document.createElement('span');
    b.className = 'magic-bubble';

    const size = 3 + Math.random() * 8; // 3px - 11px
    const left = Math.random() * 96;
    const duration = 2.8 + Math.random() * 5.2; // 2.8s - 8s
    const delay = Math.random() * -3.5;

    // Random slight color variation: emerald, gold, soft white, teal
    const colors = [
      'rgba(52,211,153,0.75)',
      'rgba(250,204,21,0.65)',
      'rgba(163,172,172,0.55)',
      'rgba(103,232,249,0.6)'
    ];
    const color = colors[Math.floor(Math.random() * colors.length)];

    b.style.cssText = `
      left: ${left}%;
      width: ${size}px;
      height: ${size}px;
      animation-duration: ${duration}s;
      animation-delay: ${delay}s;
      background: ${color};
      box-shadow: 0 0 ${size * 0.8}px ${color};
      opacity: ${0.35 + Math.random() * 0.45};
    `;

    // Small horizontal drift for more natural movement
    if (Math.random() > 0.5) {
      b.style.setProperty('--drift', (Math.random() * 18 - 9) + 'px');
    }

    container.appendChild(b);

    // Auto remove after its animation finishes (plus a buffer)
    const totalLife = (duration + Math.abs(delay)) * 1000 + 400;
    setTimeout(() => {
      if (b.parentNode) b.parentNode.removeChild(b);
    }, totalLife);
  }
}

function useFreeModel(modelName) {
  hideFreeModelsModal();

  // Trigger the generator reveal at the calibrated spot
  scrollToGenerator();

  // After the reveal timeout inside scrollToGenerator, force Gratuitos tab + select the model
  setTimeout(() => {
    const gen = document.getElementById('generator-section');
    if (!gen) return;

    const freeTab = gen.querySelector('#model-category-tabs [data-category="gratuitos"]');
    const select = gen.querySelector('#static-model');
    freeTab?.click();
    if (select && MODEL_CATEGORIES.gratuitos.includes(modelName)) select.value = modelName;
  }, 1250);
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

    // Fun click ripple for extra movement/sazón
    btn.addEventListener('click', (e) => {
      const rect = btn.getBoundingClientRect();
      const ripple = document.createElement('span');
      ripple.className = 'ripple';
      const size = Math.max(rect.width, rect.height) * 1.1;
      ripple.style.width = ripple.style.height = `${size}px`;
      ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
      btn.appendChild(ripple);
      setTimeout(() => ripple.remove(), 600);
    });
  });

  // Extra interactive movement: subtle 3D tilt on the premium cards when you move the mouse (pure fun)
  modal.querySelectorAll('.premium-card').forEach(card => {
    card.addEventListener('mousemove', (e) => {
      const rect = card.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width - 0.5) * 6;   // -3 to +3 deg
      const y = ((e.clientY - rect.top) / rect.height - 0.5) * -6;
      card.style.transform = `perspective(600px) rotateX(${y}deg) rotateY(${x}deg)`;
    });
    card.addEventListener('mouseleave', () => {
      card.style.transition = 'transform 420ms cubic-bezier(0.23,1,0.32,1)';
      card.style.transform = '';
      setTimeout(() => card.style.transition = '', 420);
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

const SEARCH_IMAGES = [...Object.values(verticalImages).flat(), ...horizontalImages.sfw];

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

  // Reset and render initial batch if empty
  if (grid.children.length === 0) {
    searchCurrentIndex = 0;
    loadInitialSearchImages();
    setupSearchInfiniteScroll();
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
  if (input) {
    input.value = '';
    // Re-render full feed
    const grid = document.getElementById('explore-grid');
    if (grid) {
      grid.innerHTML = '';
      searchCurrentIndex = 0;
      loadInitialSearchImages();
    }
  }
}

function loadInitialSearchImages() {
  const grid = document.getElementById('explore-grid');
  if (!grid) return;

  grid.innerHTML = '';
  searchCurrentIndex = 0;

  // Load first 16 images (shuffled for fun)
  const shuffled = [...SEARCH_IMAGES].sort(() => Math.random() - 0.5);
  const initial = shuffled.slice(0, 16);

  initial.forEach(src => {
    const card = createSearchImageCard(src);
    grid.appendChild(card);
  });

  searchCurrentIndex = 16;
}

function createSearchImageCard([label, hue, slot, aspectRatio]) {
  const wrapper = document.createElement('div');
  wrapper.className = 'search-image-card gallery-preview group';
  wrapper.style.setProperty('--preview-hue', hue);
  wrapper.dataset.visualSlot = slot;
  wrapper.style.aspectRatio = aspectRatio;

  wrapper.innerHTML = `
    <div class="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition flex items-end p-3">
      <div class="text-white text-xs opacity-0 group-hover:opacity-90 transition">
        <span class="font-medium">${label}</span>
      </div>
    </div>
  `;

  // Optional: click to "like" or future lightbox
  wrapper.addEventListener('click', () => {
    // For now just a subtle feedback
    wrapper.style.transform = 'scale(0.97)';
    setTimeout(() => {
      if (wrapper) wrapper.style.transform = '';
    }, 150);
  });

  return wrapper;
}

function loadMoreSearchImages() {
  const grid = document.getElementById('explore-grid');
  const loading = document.getElementById('explore-loading');
  if (!grid) return;

  if (loading) loading.classList.remove('hidden');

  // Simulate network
  setTimeout(() => {
    const query = document.getElementById('explore-search-input')?.value.trim();
    if (query) {
      loading?.classList.add('hidden');
      return;
    }
    const more = [];
    for (let i = 0; i < 10; i++) {
      const idx = (searchCurrentIndex + i) % SEARCH_IMAGES.length;
      more.push(SEARCH_IMAGES[idx]);
    }

    more.forEach(src => {
      const card = createSearchImageCard(src);
      grid.appendChild(card);
    });

    searchCurrentIndex += more.length;

    if (loading) loading.classList.add('hidden');
  }, 420);
}

function setupSearchInfiniteScroll() {
  const grid = document.getElementById('explore-grid');
  if (!grid) return;

  // Remove previous observer if any
  if (searchObserver) searchObserver.disconnect();

  // Create sentinel at bottom of grid
  let sentinel = document.getElementById('explore-sentinel');
  if (!sentinel) {
    sentinel = document.createElement('div');
    sentinel.id = 'explore-sentinel';
    sentinel.style.height = '10px';
    grid.parentNode.appendChild(sentinel);
  }

  searchObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        loadMoreSearchImages();
      }
    });
  }, {
    root: null,
    rootMargin: '200px',
    threshold: 0.1
  });

  searchObserver.observe(sentinel);
}

function filterSearchImages(query) {
  const grid = document.getElementById('explore-grid');
  if (!grid) return;

  const q = query.toLowerCase().trim();

  if (!q) {
    // Reset to full initial
    grid.innerHTML = '';
    searchCurrentIndex = 0;
    loadInitialSearchImages();
    setupSearchInfiniteScroll();
    return;
  }

  searchObserver?.disconnect();

  // Filter from base list
  const filtered = SEARCH_IMAGES.filter(([label]) =>
    label.toLowerCase().includes(q)
  );

  grid.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'col-span-full text-center py-12 text-white/50';
    empty.textContent = 'No se encontraron imágenes para "' + query + '"';
    grid.appendChild(empty);
    return;
  }

  filtered.forEach(src => {
    const card = createSearchImageCard(src);
    grid.appendChild(card);
  });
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

function spawnAmbientParticles(container, count = 22, variant = 'mixed') {
  if (!container) return;
  container.innerHTML = '';

  for (let i = 0; i < count; i++) {
    const isLarge = Math.random() > 0.72;
    const isFigure = variant === 'mixed' ? Math.random() > 0.55 : variant === 'figures';

    let el;

    if (isFigure) {
      // Figuras geométricas flotantes (diamante, triángulo, línea, círculo) con contraste verde-azul
      el = document.createElement('div');
      const types = ['diamond', 'triangle', 'line', 'circle'];
      const type = types[Math.floor(Math.random() * types.length)];
      el.className = `float-figure ${type}`;

      // Mezcla de colores que contrastan: verdes brillantes vs azules oscuros
      const colorRoll = Math.random();
      if (colorRoll > 0.72) el.classList.add('gold');
      else if (colorRoll > 0.48) el.classList.add('blue-contrast');
      if (Math.random() > 0.6) el.classList.add(Math.random() > 0.5 ? 'slow' : 'fast');

      const size = isLarge ? 11 + Math.random() * 7 : 5 + Math.random() * 5;
      if (type === 'diamond' || type === 'circle') {
        el.style.width = `${size}px`;
        el.style.height = `${size}px`;
      } else if (type === 'line') {
        el.style.width = `${22 + Math.random() * 18}px`;
      }

      el.style.left = `${Math.random() * 98}%`;
      el.style.top = `${Math.random() * 92}%`;
      el.style.opacity = (0.12 + Math.random() * 0.18).toString();
      el.style.animationDuration = `${32 + Math.random() * 38}s`;
      el.style.animationDelay = `-${Math.random() * 40}s`;
    } else {
      // Burbujas (pequeñas y grandes) con paleta verde-azul espléndida
      el = document.createElement('span');
      el.className = `bubble-global ${isLarge ? 'large' : ''}`;

      const size = isLarge ? 7 + Math.random() * 11 : 2.5 + Math.random() * 5;
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;

      // Colores que se difuminan: verdes normales + azules oscuros + toques aqua
      const colors = ['#34d399', '#10b981', '#86efac', '#1e3a5f', '#0f172a', '#67e8f9'];
      const color = colors[Math.floor(Math.random() * colors.length)];
      el.style.background = color;
      el.style.boxShadow = `0 0 ${size * 1.35}px ${color}`;

      el.style.left = `${Math.random() * 98}%`;
      el.style.top = `${Math.random() * 96}%`;
      el.style.opacity = (isLarge ? 0.28 : 0.45) + Math.random() * 0.25;

      const dur = isLarge ? 7.5 + Math.random() * 9 : 4.2 + Math.random() * 6.5;
      el.style.animationDuration = `${dur}s`;
      el.style.animationDelay = `-${Math.random() * 11}s`;
    }

    container.appendChild(el);

    // Auto cleanup + respawn para movimiento constante y vida
    const life = parseFloat(el.style.animationDuration) * 1000 + 1200;
    setTimeout(() => {
      if (el.parentNode === container) {
        el.parentNode.removeChild(el);
        // Respawn una nueva para que nunca se quede vacío
        if (document.body.contains(container)) {
          const newOne = spawnSingleParticle(isFigure ? 'figure' : 'bubble', isLarge);
          if (newOne) container.appendChild(newOne);
        }
      }
    }, life);
  }
}

function spawnSingleParticle(type = 'bubble', large = false) {
  if (type === 'figure') {
    const el = document.createElement('div');
    const types = ['diamond', 'triangle', 'line', 'circle'];
    const t = types[Math.floor(Math.random() * types.length)];
    el.className = `float-figure ${t}`;
    const colorRoll = Math.random();
    if (colorRoll > 0.72) el.classList.add('gold');
    else if (colorRoll > 0.48) el.classList.add('blue-contrast');
    const s = large ? 10 + Math.random()*6 : 4 + Math.random()*5;
    el.style.width = el.style.height = `${s}px`;
    el.style.left = `${Math.random()*98}%`;
    el.style.top = `${Math.random()*94}%`;
    el.style.opacity = (0.13 + Math.random()*0.16).toString();
    el.style.animationDuration = `${35 + Math.random()*32}s`;
    el.style.animationDelay = `-${Math.random()*35}s`;
    return el;
  } else {
    const el = document.createElement('span');
    el.className = `bubble-global ${large ? 'large' : ''}`;
    const s = large ? 6.5 + Math.random()*10 : 2.2 + Math.random()*4.5;
    el.style.width = el.style.height = `${s}px`;
    // Paleta espléndida verde-azul oscuro para contraste y vida
    const colors = ['#34d399', '#10b981', '#86efac', '#1e3a5f', '#0f172a', '#67e8f9'];
    const c = colors[Math.floor(Math.random()*colors.length)];
    el.style.background = c;
    el.style.boxShadow = `0 0 ${s*1.35}px ${c}`;
    el.style.left = `${Math.random()*98}%`;
    el.style.top = `${Math.random()*96}%`;
    el.style.opacity = (large ? 0.3 : 0.48) + Math.random()*0.22;
    const d = large ? 7 + Math.random()*8.5 : 4 + Math.random()*5.5;
    el.style.animationDuration = `${d}s`;
    el.style.animationDelay = `-${Math.random()*9}s`;
    return el;
  }
}

// Spawn inicial en hero, franjas y ambiente global + respawn periódico
function initGlobalMagicParticles() {
  // Global muy sutil (todo el sitio) - más denso para vida espléndida
  const ambient = document.getElementById('ambient-particles');
  if (ambient) spawnAmbientParticles(ambient, 34, 'mixed');

  // Hero (más denso y verde)
  const heroP = document.getElementById('hero-particles');
  if (heroP) spawnAmbientParticles(heroP, 24, 'mixed');

  // Franjas (sobre los carruseles)
  const franjasP = document.getElementById('franjas-particles');
  if (franjasP) spawnAmbientParticles(franjasP, 18, 'mixed');

  // Cada cierto tiempo refrescamos un poco las partículas globales (movimiento vivo constante)
  setInterval(() => {
    if (ambient && ambient.children.length < 12) spawnAmbientParticles(ambient, 6, 'mixed');
  }, 42000);

  setInterval(() => {
    if (heroP && heroP.children.length < 8) spawnAmbientParticles(heroP, 5, 'mixed');
  }, 28000);
}

// Llamar cuando el generador aparece para darle vida también
function spawnGeneratorParticles() {
  const genP = document.getElementById('generator-particles');
  if (genP) {
    genP.innerHTML = '';
    spawnAmbientParticles(genP, 19, 'mixed'); // más denso para que el panel se sienta vivo
  }
}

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
