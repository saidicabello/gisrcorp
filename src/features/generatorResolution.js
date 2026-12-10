// Presupuestos de píxeles recuperados de la copia del 2 de junio a las 19:10.
const QUALITY_PIXELS = {
  ld: 102400,
  sd: 409600,
  hd: 921600,
  fhd: 2073600,
  '2k': 3686400,
  '4k': 8294400
};

export const CATEGORY_STEP_LIMITS = { gratuitos: 25, nsfw: 50, plus: 80 };

export function getPixelLimit(quality, category) {
  return category === 'gratuitos' ? 102000 : QUALITY_PIXELS[quality];
}

export function calculateResolution(aspect, quality, category) {
  const [aspectWidth, aspectHeight] = aspect.split(':').map(Number);
  const scale = Math.sqrt(getPixelLimit(quality, category) / (aspectWidth * aspectHeight));
  return {
    width: Math.floor(aspectWidth * scale),
    height: Math.floor(aspectHeight * scale)
  };
}

export function validateResolution(width, height, pixelLimit) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
    return 'Ingresa un ancho y un alto enteros mayores que cero.';
  }
  if (width * height > pixelLimit) {
    return `La resolución supera el límite de ${pixelLimit.toLocaleString('es-PE')} píxeles.`;
  }
  return '';
}
