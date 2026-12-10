import { parseVideoRequest } from './job-policy.mjs';
import { problem } from './errors.mjs';

const dimensions = Object.freeze({
  '3:4': [720, 960], '4:3': [960, 720],
  '9:16': [720, 1280], '16:9': [1280, 720], '1:1': [720, 720],
});
const fps = 24;

export function createCommercialVideoPolicy(pricesJson = '{"5":200}') {
  let prices;
  try { prices = JSON.parse(pricesJson); } catch { /* Validate the shared format below. */ }
  const validEntry = ([seconds, cents]) => /^(?:[5-9]|[12][0-9]|30)$/.test(seconds)
    && Number.isSafeInteger(cents) && cents > 0 && cents <= 1_000_000;
  if (!prices || typeof prices !== 'object' || Array.isArray(prices) || !Object.hasOwn(prices, '5')
      || !Object.entries(prices).every(validEntry)) {
    throw new Error('VIDEO_PRICE_CENTS_JSON requiere precios enteros en céntimos y duraciones de 5 a 30 segundos, incluida la de 5.');
  }
  const durations = Object.keys(prices).map(Number).sort((a, b) => a - b);
  function quote(input = {}) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw problem(400, 'INVALID_VIDEO_SETTINGS', 'Revisa la configuración del video.');
    }
    const { aspect = '16:9', seconds = 5 } = input;
    if (typeof aspect !== 'string' || !Object.hasOwn(dimensions, aspect)
        || !Number.isInteger(seconds) || !Object.hasOwn(prices, seconds)) {
      throw problem(400, 'INVALID_VIDEO_SETTINGS', 'Elige una relación de aspecto y una duración disponibles.');
    }
    const [width, height] = dimensions[aspect];
    return {
      aspect, width, height, seconds, fps, currency: 'PEN', credits: seconds,
      amountMinor: prices[seconds], priceVersion: `video-hd-pen-v1:${seconds}:${prices[seconds]}`,
    };
  }
  return {
    quote,
    parse: input => parseVideoRequest(input, quote),
    config: () => ({
      aspects: Object.keys(dimensions), dimensions, durations, fps, currency: 'PEN', providerMode: 'runpod-pod',
    }),
  };
}
