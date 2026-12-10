import { createCommercialVideoPolicy } from './commercial-video.mjs';
import { createS3MediaStorage } from './media-storage.mjs';
import { createRunPodGpuProvider } from './providers/runpod-gpu.mjs';

export function runtimeOptions(env = process.env) {
  const providerMode = env.VIDEO_PROVIDER || 'mock';
  if (!['mock', 'runpod-pod'].includes(providerMode)) {
    throw new Error('VIDEO_PROVIDER admite mock o runpod-pod.');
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
  if (providerMode === 'mock') {
    return configured ? { mediaStorage: createS3MediaStorage({ ...mediaValues, region: env.MEDIA_S3_REGION }) } : {};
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
    providerMode, jobTimeoutMs, workerConcurrency: env.VIDEO_WORKERS || 1,
    provider: createRunPodGpuProvider({ url: env.RUNPOD_GATEWAY_URL, token: env.RUNPOD_GATEWAY_TOKEN }),
    mediaStorage: createS3MediaStorage({ ...mediaValues, region: env.MEDIA_S3_REGION }),
    videoPolicy: createCommercialVideoPolicy(env.VIDEO_PRICE_CENTS_JSON),
  };
}
