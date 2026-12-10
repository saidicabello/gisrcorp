import { randomUUID } from 'node:crypto';
import { createProviderHttp, ProviderError, providerId, readBody } from './http.mjs';
import { compileWorkflow } from './workflow.mjs';

const name = 'comfyui';

export function createComfyUiClient({
  url, token, workflow, allowSubmission = false, fetchImpl, timeoutMs,
} = {}) {
  const base = comfyBaseUrl(url);
  const http = createProviderHttp(name, { token, fetchImpl, timeoutMs });
  const approved = workflow ? compileWorkflow(workflow) : null;
  const request = async (path, options) => (await http.json(new URL(path, base), options)).data;

  return {
    name,
    getQueue: ({ signal } = {}) => request('queue', { signal }),
    getSystemStats: ({ signal } = {}) => request('system_stats', { signal }),
    getHistory: (id, { signal } = {}) => request(`history/${providerId(id)}`, { signal }),

    async submit(job, { signal, promptId } = {}) {
      if (allowSubmission !== true || !approved) {
        throw new ProviderError(name, 'El envío requiere un workflow versionado y autorización del operador.');
      }

      const result = await request('prompt', {
        method: 'POST',
        body: { prompt: approved.prepare(job), client_id: randomUUID(),
          ...(promptId === undefined ? {} : { prompt_id: providerId(promptId) }) },
        signal,
      });
      return { id: providerId(result?.prompt_id), workflow: approved.id, version: approved.version };
    },

    async cancelPending(id, { signal } = {}) {
      const promptId = providerId(id);
      if (allowSubmission !== true) throw new ProviderError(name, 'La cancelación requiere autorización del operador.');
      await request('queue', { method: 'POST', body: { delete: [promptId] }, signal });
    },

    async interrupt(id, { signal } = {}) {
      const promptId = providerId(id);
      if (allowSubmission !== true) throw new ProviderError(name, 'La interrupción requiere autorización del operador.');
      await request('interrupt', { method: 'POST', body: { prompt_id: promptId }, signal });
    },

    async getOutput({ filename, subfolder = '', type }, { signal } = {}) {
      if (type !== 'output' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,179}\.mp4$/.test(filename)
          || filename.includes('..') || !safeSubfolder(subfolder)) {
        throw new TypeError('El resultado debe ser un MP4 dentro del directorio de salida.');
      }

      const path = new URL('view', base);
      path.search = new URLSearchParams({ filename, subfolder, type: 'output' }).toString();
      const response = await http.request(path, { signal, accept: 'video/mp4, application/octet-stream' });
      const mediaType = response.headers.get('Content-Type')?.split(';')[0];
      if (!['video/mp4', 'application/octet-stream'].includes(mediaType)) {
        await response.body?.cancel().catch(() => {});
        throw new ProviderError(name, 'ComfyUI devolvió un tipo de contenido inesperado.');
      }

      const bytes = await readBody(name, response, 32 * 1024 * 1024, signal);
      if (bytes.length < 12 || bytes.toString('ascii', 4, 8) !== 'ftyp') {
        throw new ProviderError(name, 'El archivo no contiene una cabecera MP4 esperada.');
      }
      return bytes;
    },
  };
}

function comfyBaseUrl(value) {
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
      || url.username || url.password || url.search || url.hash) {
    throw new TypeError('ComfyUI requiere HTTPS o HTTP local sin secretos en la URL.');
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

function safeSubfolder(value) {
  return typeof value === 'string' && (value === ''
    || (value.length <= 200 && value.split('/').every(segment => /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(segment))));
}
