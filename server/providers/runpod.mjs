import { createProviderHttp, ProviderError, providerId } from './http.mjs';
import { compileWorkflow } from './workflow.mjs';

const name = 'runpod';

/** Serverless transport. It deliberately does not manage Pods or start workers. */
export function createRunPodClient({
  endpointId, apiKey, workflow, allowSubmission = false, fetchImpl, timeoutMs,
} = {}) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new TypeError('Se requiere una clave del endpoint.');
  const base = new URL(`${providerId(endpointId)}/`, 'https://api.runpod.ai/v2/');
  const http = createProviderHttp(name, { token: apiKey, fetchImpl, timeoutMs });
  const approved = workflow ? compileWorkflow(workflow) : null;
  const request = async (path, options) => (await http.json(new URL(path, base), options)).data;

  return {
    name,
    health: ({ signal } = {}) => request('health', { signal }),
    status: (id, { signal } = {}) => request(`status/${providerId(id)}`, { signal }),

    async submit(job, { signal } = {}) {
      if (allowSubmission !== true || !approved) {
        throw new ProviderError(name, 'El envío requiere un workflow versionado y autorización del operador.');
      }

      const result = await request('run', {
        method: 'POST',
        body: { input: { workflow: approved.prepare(job) } },
        signal,
      });
      return { id: providerId(result?.id), workflow: approved.id, version: approved.version };
    },

    async cancel(id, { signal } = {}) {
      const jobId = providerId(id);
      if (allowSubmission !== true) throw new ProviderError(name, 'La cancelación requiere autorización del operador.');
      return request(`cancel/${jobId}`, { method: 'POST', signal });
    },
  };
}
