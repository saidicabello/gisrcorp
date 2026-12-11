import { stagingOptions } from './staging-config.mjs';
import { createCommercialVideoPolicy } from './commercial-video.mjs';
import { createResendMailProvider } from './mail-provider.mjs';
import { createS3MediaStorage } from './media-storage.mjs';
import { createRunPodGpuProvider } from './providers/runpod-gpu.mjs';

export function runtimeOptions(env = process.env) {
  const providerMode = env.VIDEO_PROVIDER || 'mock';
  if (!['mock', 'runpod-pod'].includes(providerMode)) {
    throw new Error('VIDEO_PROVIDER admite mock o runpod-pod.');
  }
  const commercialEnabled = env.COMMERCIAL_DEMO_V2 === 'true';
  if (commercialEnabled && providerMode !== 'mock') throw new Error('El catálogo provisional solo opera con mock.');
  const mailMode = env.MAIL_PROVIDER || 'mock';
  if (!['mock', 'resend'].includes(mailMode)) throw new Error('MAIL_PROVIDER admite mock o resend.');
  if (mailMode === 'resend' && (providerMode === 'mock' || !env.MAIL_TOKEN_KEY)) {
    throw new Error('Resend requiere un entorno de operación y una clave privada de enlaces.');
  }
  const mail = { mailTokenKey: env.MAIL_TOKEN_KEY };
  if (mailMode === 'resend') {
    mail.mailProvider = createResendMailProvider({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM });
  }
  const mediaValues = {
    endpoint: env.MEDIA_S3_ENDPOINT,
    bucket: env.MEDIA_S3_BUCKET,
    accessKeyId: env.MEDIA_S3_ACCESS_KEY_ID,
    secretAccessKey: env.MEDIA_S3_SECRET_ACCESS_KEY,
  };
  const configured = Object.values(mediaValues).some(Boolean);
  if (configured && !Object.values(mediaValues).every(Boolean)) {
    throw new Error('Completa la configuración MEDIA_S3 para habilitar el Bucket privado.');
  }
  const stage=stagingOptions(env,{providerMode,mailMode,mediaValues});
  const mediaOptions={
    ...mediaValues,region:env.MEDIA_S3_REGION,
    addressing:env.MEDIA_S3_ADDRESSING || (stage.profile==='staging'?'virtual':'path'),
  };
  if (providerMode === 'mock') {
    if (configured) mail.mediaStorage = createS3MediaStorage(mediaOptions);
    return {...mail,...stage,commercialEnabled};
  }
  if (!configured || !env.DATABASE_URL || !env.APP_ORIGIN?.startsWith('https://')) {
    throw new Error('runpod-pod requiere PostgreSQL, Bucket privado y APP_ORIGIN HTTPS.');
  }
  if (!env.RUNPOD_GATEWAY_URL?.startsWith('https://')) {
    throw new Error('RUNPOD_GATEWAY_URL requiere HTTPS.');
  }
  const jobTimeoutMs = Number(env.VIDEO_JOB_TIMEOUT_MS || 1_200_000);
  if (!Number.isInteger(jobTimeoutMs) || jobTimeoutMs < 10_000 || jobTimeoutMs > 1_800_000) {
    throw new Error('VIDEO_JOB_TIMEOUT_MS debe estar entre 10000 y 1800000.');
  }
  return {
    ...mail,
    providerMode, jobTimeoutMs, workerConcurrency: env.VIDEO_WORKERS || 1,
    provider: createRunPodGpuProvider({ url: env.RUNPOD_GATEWAY_URL, token: env.RUNPOD_GATEWAY_TOKEN }),
    mediaStorage: createS3MediaStorage(mediaOptions),
    videoPolicy: createCommercialVideoPolicy(env.VIDEO_PRICE_CENTS_JSON),
  };
}
