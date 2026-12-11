import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, unlink } from 'node:fs/promises';
import {
  DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, HeadObjectCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const maxVideoBytes = 50 * 1024 ** 2;
const noCache = 'private, no-store';
const mp4 = 'video/mp4';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function keyFor(jobId, attemptId) {
  if (typeof jobId !== 'string' || typeof attemptId !== 'string' || !uuid.test(jobId) || !uuid.test(attemptId)) {
    throw new TypeError('El identificador de almacenamiento no es válido.');
  }
  return `results/v1/${jobId}/${attemptId}.mp4`;
}

function validCredential(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 512 && /^[\x21-\x7e]+$/.test(value);
}

function configuration({ endpoint, bucket, region = 'auto', accessKeyId, secretAccessKey, expiresIn = 90, addressing = 'path' }) {
  let url;
  try { url = new URL(endpoint); } catch { /* Invalid endpoints are reported without credentials. */ }
  if (url?.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new TypeError('El endpoint S3 debe ser un origen HTTPS sin ruta, parámetros ni credenciales.');
  }
  if (typeof bucket !== 'string' || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)
    || bucket.includes('..') || /^\d+\.\d+\.\d+\.\d+$/.test(bucket)) {
    throw new TypeError('El nombre del bucket privado no es válido.');
  }
  if (typeof region !== 'string' || !/^[a-z0-9-]{1,48}$/.test(region)
    || !validCredential(accessKeyId) || !validCredential(secretAccessKey)) {
    throw new TypeError('La región o las credenciales privadas de S3 no son válidas.');
  }
  if (!Number.isSafeInteger(expiresIn) || expiresIn < 30 || expiresIn > 300) {
    throw new TypeError('La vigencia de las descargas de S3 debe estar entre 30 y 300 segundos.');
  }
  if (!['path','virtual'].includes(addressing) ||
      (addressing==='virtual' && (bucket.includes('.') || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname)
      || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)))) {
    throw new TypeError('El Bucket o el estilo de direccionamiento S3 no admite HTTPS virtual-hosted.');
  }
  const baseOrigin=url.origin;
  if (addressing==='virtual') url.hostname=bucket+'.'+url.hostname;
  return { baseOrigin, origin:url.origin, bucket, region, accessKeyId, secretAccessKey, expiresIn, addressing };
}

function timeLimit(signal, milliseconds) {
  const timeout = AbortSignal.timeout(milliseconds);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function readLocalVideo(path, signal) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await file.stat();
    if (!before.isFile() || before.size < 1 || before.size > maxVideoBytes) {
      throw new Error('El video supera el tamaño permitido o no es un archivo regular.');
    }
    const buffer = Buffer.allocUnsafe(before.size);
    let filled = 0;
    while (filled < buffer.length) {
      signal.throwIfAborted();
      const { bytesRead } = await file.read(buffer, filled, buffer.length - filled, filled);
      if (!bytesRead) throw new Error('El video local cambió durante la transferencia.');
      filled += bytesRead;
    }
    const after = await file.stat();
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) {
      throw new Error('El video local cambió durante la transferencia.');
    }
    return buffer;
  } finally {
    await file.close();
  }
}

function statusOf(error) {
  return error?.$metadata?.httpStatusCode;
}

function mayAlreadyExist(error) {
  const status = statusOf(error);
  return status === 409 || status === 412 || status >= 500 || Boolean(error?.$retryable)
    || ['TimeoutError', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT'].includes(error?.code ?? error?.name);
}

function integrityFailure() {
  return Object.assign(new Error('La copia remota del video no coincide con los datos verificados.'), {
    code: 'MEDIA_INTEGRITY',
  });
}

async function verifyReadback(response, expected, signal, onChunk) {
  const { Body: body, ContentLength, ContentType, Metadata } = response;
  try {
    if (!body?.[Symbol.asyncIterator] || ContentLength !== expected.bytes || ContentType !== mp4
      || Metadata?.sha256 !== expected.sha256) {
      throw integrityFailure();
    }
    const hash = createHash('sha256');
    let received = 0;
    for await (const chunk of body) {
      signal.throwIfAborted();
      received += chunk.length;
      if (received > expected.bytes) throw integrityFailure();
      hash.update(chunk);
      if (onChunk) await onChunk(chunk);
    }
    if (received !== expected.bytes || hash.digest('hex') !== expected.sha256) throw integrityFailure();
  } finally {
    body?.destroy?.();
  }
}

export function createS3MediaStorage(options, { client: suppliedClient, sign = getSignedUrl } = {}) {
  const { baseOrigin, origin, bucket, region, accessKeyId, secretAccessKey, expiresIn, addressing } = configuration(options);
  const client = suppliedClient ?? new S3Client({
    endpoint: baseOrigin,
    region,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: addressing==='path',
    maxAttempts: 3,
    retryMode: 'standard',
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });

  async function publish({ jobId, attemptId, path, signal: callerSignal }) {
    const Key = keyFor(jobId, attemptId);
    const signal = timeLimit(callerSignal, 90_000);
    const body = await readLocalVideo(path, signal);
    const record = { key: Key, bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') };
    try {
      await client.send(new PutObjectCommand({
        Bucket: bucket, Key, Body: body, ContentType: mp4, ContentLength: record.bytes,
        CacheControl: noCache, IfNoneMatch: '*', Metadata: { sha256: record.sha256 },
      }), { abortSignal: signal });
    } catch (error) {
      signal.throwIfAborted();
      if (!mayAlreadyExist(error)) throw error;
    }
    const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key }), { abortSignal: signal });
    await verifyReadback(response, record, signal);
    return record;
  }

  async function read({ jobId, attemptId, path, bytes, sha256, signal: callerSignal }) {
    const Key = keyFor(jobId, attemptId);
    if (!Number.isInteger(bytes) || bytes < 12 || bytes > maxVideoBytes || !/^[a-f0-9]{64}$/.test(sha256)) throw integrityFailure();
    const signal = timeLimit(callerSignal, 90_000);
    const file = await open(path, 'wx', 0o600);
    let verified = false;
    try {
      const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key }), { abortSignal: signal });
      await verifyReadback(response, { bytes, sha256 }, signal, chunk => file.writeFile(chunk));
      verified = true;
    } finally {
      await file.close();
      if (!verified) await unlink(path);
    }
  }

  async function remove({ jobId, attemptId, signal: callerSignal }) {
    const Key = keyFor(jobId, attemptId);
    try {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key }), { abortSignal: timeLimit(callerSignal, 12_000) });
    } catch (error) {
      if (statusOf(error) !== 404) throw error;
    }
  }

  async function signRead({ jobId, attemptId, download = false, head = false }) {
    const Key = keyFor(jobId, attemptId);
    const parameters = {
      Bucket: bucket, Key, ResponseContentType: mp4, ResponseCacheControl: noCache,
      ResponseContentDisposition: download ? `attachment; filename="gisrcorp-${jobId}.mp4"` : 'inline',
    };
    const command = head ? new HeadObjectCommand(parameters) : new GetObjectCommand(parameters);
    const url = new URL(await sign(client, command, { expiresIn }));
    if (url.origin !== origin || url.pathname !== (addressing==='path'?`/${bucket}/${Key}`:`/${Key}`) || url.username || url.password || url.hash
      || Number(url.searchParams.get('X-Amz-Expires')) !== expiresIn || !/^[a-f0-9]{64}$/.test(url.searchParams.get('X-Amz-Signature')??'')) {
      throw new Error('No se pudo generar una descarga privada para el resultado.');
    }
    return url.href;
  }

  return {
    origin, publish, read, delete: remove, signRead,
    close:()=>client.destroy?.(),
    async check() {
      await client.send(new HeadBucketCommand({ Bucket: bucket }), { abortSignal: timeLimit(undefined, 7_000) });
    },
  };
}
