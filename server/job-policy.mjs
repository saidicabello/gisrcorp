import { problem as jobError } from './errors.mjs';

const VIDEO_ASPECTS = Object.freeze({
  '16:9': [1280, 720],
  '9:16': [720, 1280],
  '3:2': [1080, 720],
  '2:3': [720, 1080],
  '1:1': [960, 960],
});
const SECONDS = 5;
const FPS = 24;
const PRICE_VERSION = 'video-standard-pen-v1';
const POLICY_VERSION = 'demo-prompt-v1';

export function quoteVideo(input = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw jobError(400, 'INVALID_VIDEO_SETTINGS', 'Revisa la configuración del video.');
  }
  const { aspect = '16:9', seconds = SECONDS } = input;
  if (typeof aspect !== 'string' || !Object.hasOwn(VIDEO_ASPECTS, aspect) || seconds !== SECONDS) {
    throw jobError(400, 'INVALID_VIDEO_SETTINGS', 'Elige una relación de aspecto disponible y una duración de 5 segundos.');
  }
  const [width, height] = VIDEO_ASPECTS[aspect];
  return {
    aspect, seconds, width, height, fps: FPS, credits: seconds,
    amountMinor: seconds * 100, currency: 'PEN', priceVersion: PRICE_VERSION,
  };
}

export function videoConfig() {
  return {
    aspects: Object.keys(VIDEO_ASPECTS),
    dimensions: VIDEO_ASPECTS,
    durations: [SECONDS],
    fps: FPS,
    creditPerSecond: 1,
    amountMinorPerSecond: 100,
    currency: 'PEN',
    providerMode: 'mock',
  };
}

export function parseVideoRequest(input, quoteFor = quoteVideo, additionalFields = []) {
  const quote = quoteFor(input);
  const { prompt, seed } = input ?? {};
  if (typeof prompt !== 'string' || prompt.trim().length < 3 || prompt.length > 1500) {
    throw jobError(400, 'INVALID_PROMPT', 'Describe el video con entre 3 y 1500 caracteres.');
  }
  if (seed !== undefined && seed !== null && (!Number.isInteger(seed) || seed < 0 || seed > 4294967295)) {
    throw jobError(400, 'INVALID_SEED', 'La semilla debe ser un entero entre 0 y 4294967295.');
  }
  const allowedFields = ['prompt', 'seed', 'aspect', 'seconds', ...additionalFields];
  if (Object.keys(input).some((field) => !allowedFields.includes(field))) {
    throw jobError(400, 'INVALID_VIDEO_SETTINGS', 'Solo se admite descripción, semilla, proporción y duración.');
  }
  return { ...quote, prompt: prompt.trim(), seed: seed ?? null };
}

export function screenPrompt(prompt) {
  const normalized = prompt.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const explicit = /\b(pornografia|pornographic|pornography|porn|porno|sexo explicito|explicit sex|sexual exploitation|explotacion sexual)\b/u;
  const abuse = /\b(sextortion|sextorsion|extorsion|chantaje|blackmail|revenge porn|acoso dirigido|targeted harassment|non.consensual intimate|intimo sin consentimiento)\b/u;
  const sexual = /\b(sexual|sexy|desnud[oa]s?|nud[ei]s?|nudity|intim[oa]s?|intimate)\b/u;
  const minors = /\b(minor|child|kid|teen|menor|infantil|nin[oa]s?|adolescente)\b/u;
  const sensitive = /\b(deepfake|doxx?ing|suplantacion|impersonation|desnud[oa]s?|nud[ei]s?|nudity)\b/u;

  if (explicit.test(normalized) || (sexual.test(normalized) && minors.test(normalized))) {
    return { decision: 'reject', reason: 'sexual_content', policyVersion: POLICY_VERSION };
  }
  if (abuse.test(normalized)) {
    return { decision: 'reject', reason: 'abusive_content', policyVersion: POLICY_VERSION };
  }
  if (sensitive.test(normalized)) {
    return { decision: 'review', reason: 'sensitive_content', policyVersion: POLICY_VERSION };
  }
  return { decision: 'allow', reason: 'local_screen_pass', policyVersion: POLICY_VERSION };
}
