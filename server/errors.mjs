export function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export function objectBody(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw problem(400, 'invalid_body', 'Envía un objeto JSON.');
  }
  return value;
}
