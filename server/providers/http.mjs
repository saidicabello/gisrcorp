export class ProviderError extends Error {
  constructor(provider, message, { status, retryable = false } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.provider = provider;
    this.status = status;
    this.retryable = retryable;
  }
}

export function createProviderHttp(provider, { token, fetchImpl = fetch, timeoutMs = 10_000 } = {}) {
  async function request(url, { signal, method = 'GET', body, accept = 'application/json' } = {}) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const headers = { Accept: accept };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch {
      signal?.throwIfAborted();
      throw new ProviderError(provider, 'No se pudo conectar con el proveedor.', { retryable: true });
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new ProviderError(provider, 'El proveedor rechazó la solicitud.', {
        status: response.status,
        retryable: response.status >= 500 || response.status === 429 || response.status === 408,
      });
    }
    return response;
  }

  async function json(url, options = {}) {
    const response = await request(url, options);
    const bytes = await readBody(provider, response, 2 * 1024 * 1024, options.signal);
    if (bytes.length === 0) return { data: null, headers: response.headers };
    try {
      return { data: JSON.parse(bytes.toString('utf8')), headers: response.headers };
    } catch {
      throw new ProviderError(provider, 'El proveedor devolvió una respuesta JSON inválida.');
    }
  }

  return { request, json };
}

export async function readBody(provider, response, limit, signal) {
  if (!response.body) return Buffer.alloc(0);
  if (Number(response.headers.get('Content-Length')) > limit) {
    await response.body.cancel().catch(() => {});
    throw new ProviderError(provider, 'La respuesta del proveedor supera el límite de tamaño.');
  }

  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel().catch(() => {});
        throw new ProviderError(provider, 'La respuesta del proveedor supera el límite de tamaño.');
      }
      chunks.push(value);
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof ProviderError) throw error;
    throw new ProviderError(provider, 'Se interrumpió la respuesta del proveedor.', { retryable: true });
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, length);
}

export function providerId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value)) {
    throw new TypeError('El identificador del proveedor no es válido.');
  }
  return value;
}
