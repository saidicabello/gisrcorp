const mailbox = /^[A-Za-z0-9.!#$%&'*+\-/=?^_`{|}~]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

function failure(code, retryable = false) {
  return Object.assign(new Error(code), { mailCode: code, retryable });
}

export function createMockMailProvider() {
  return {
    mode: 'mock',
    async send(_message, { idempotencyKey }) { return { id: `mock-${idempotencyKey}` }; },
  };
}

export function createResendMailProvider({ apiKey, from, fetchImpl = fetch } = {}) {
  if (typeof apiKey !== 'string' || !/^[A-Za-z0-9_-]{16,256}$/.test(apiKey)
    || typeof from !== 'string' || !/^[^\r\n]{1,254}$/.test(from.trim()) || !from.includes('@')) {
    throw new TypeError('Configura un remitente autorizado y la clave privada de Resend.');
  }
  return {
    mode: 'resend',
    async send({ to, subject, text, html, attachment }, { idempotencyKey }) {
      if (typeof to !== 'string' || to.length > 254 || !mailbox.test(to)) throw failure('invalid_recipient');
      const payload = { from, to: [to], subject, text, html };
      if (attachment) payload.attachments = [{ filename: attachment.filename, content: attachment.bytes.toString('base64') }];
      let response;
      try {
        response = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
          body: JSON.stringify(payload),
        });
      } catch {
        throw failure('provider_connection', true);
      }
      if (!response.ok) {
        const { status } = response;
        await response.body?.cancel().catch(() => {});
        if (status === 429) throw failure('provider_rate_limit', true);
        if (status === 408 || status === 409 || status >= 500) throw failure('provider_temporary', true);
        throw failure('provider_rejected');
      }
      const result = await response.json().catch(() => null);
      if (typeof result?.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(result.id)) {
        throw failure('provider_response', true);
      }
      return { id: result.id };
    },
  };
}
