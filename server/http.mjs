import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { problem } from './errors.mjs';

const BODY_LIMIT = 16_384;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.ttf': 'font/ttf', '.mp4': 'video/mp4'
};

export function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}

export function json(res, status, value) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.writeHead(status);
  res.end(JSON.stringify(value));
}

export function assertSameOrigin(req, configuredOrigin) {
  const { origin, host, 'sec-fetch-site': site } = req.headers;
  if (site === 'cross-site') throw problem(403, 'origin_denied', 'Origen de solicitud no autorizado.');
  if (!origin) return;
  let parsed;
  try { parsed = new URL(origin); } catch { /* A non-URL Origin is never valid here. */ }
  const expected = configuredOrigin || (host && `http://${host}`);
  if (!parsed || parsed.origin !== origin || origin !== expected) {
    throw problem(403, 'origin_denied', 'Origen de solicitud no autorizado.');
  }
}

export async function rawBody(req, limit = BODY_LIMIT) {
  if (Number(req.headers['content-length']) > limit) {
    throw problem(413, 'body_too_large', 'La solicitud supera el tamaño permitido.');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw problem(413, 'body_too_large', 'La solicitud supera el tamaño permitido.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function jsonBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw problem(415, 'json_required', 'Usa el tipo de contenido application/json.');
  }
  const body = await rawBody(req);
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw problem(400, 'invalid_json', 'El contenido JSON no es válido.');
  }
}

export function sessionCookie(req) {
  return req.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith('gis_session='))?.slice(12);
}

export function setSessionCookie(res, token, seconds, secure) {
  const age = token ? seconds : 0;
  const flags = ['Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${age}`];
  if (secure) flags.push('Secure');
  res.setHeader('Set-Cookie', [`gis_session=${token ?? ''}`, ...flags].join('; '));
}

export async function deliverStatic(req, res, url, staticRoot, mediaOrigin) {
  if (!['GET', 'HEAD'].includes(req.method)) throw problem(405, 'method_not_allowed', 'Método no permitido.');
  if (url.pathname === '/studio') {
    res.writeHead(308, { Location: `/studio/${url.search}` });
    res.end();
    return;
  }
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { throw problem(400, 'invalid_path', 'Ruta inválida.'); }
  if (path.endsWith('/')) path += 'index.html';
  if (path.split('/').some(part => part.startsWith('.')) || path.includes('\\')) {
    throw problem(404, 'not_found', 'Página no encontrada.');
  }
  const filename = resolve(staticRoot, `.${path}`);
  const type = MIME[extname(filename)];
  if (!type || !filename.startsWith(staticRoot + sep)) throw problem(404, 'not_found', 'Página no encontrada.');
  let info;
  try {
    const resolved = await realpath(filename);
    if (resolved !== filename) throw new Error('Unexpected linked path');
    info = await stat(filename);
  } catch {
    throw problem(404, 'not_found', 'Página no encontrada. Ejecuta npm run build si estás instalando la aplicación.');
  }
  if (!info.isFile()) throw problem(404, 'not_found', 'Página no encontrada.');
  const style = path === '/index.html' ? "style-src 'self' 'unsafe-inline'; script-src-attr 'unsafe-inline'; " : "style-src 'self' 'unsafe-inline'; ";
  const media = mediaOrigin ? `media-src 'self' ${new URL(mediaOrigin).origin}; ` : '';
  res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'; img-src 'self' data:; " + style + media);
  if (!res.hasHeader('Cache-Control')) res.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Length', info.size);
  res.writeHead(200);
  if (req.method === 'HEAD') return res.end();
  await pipeline(createReadStream(filename), res);
}

function parseRange(range, size) {
  const parts = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!parts || (!parts[1] && !parts[2])) return null;
  const first = Number(parts[1]);
  const last = Number(parts[2]);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return null;
  const start = parts[1] ? first : Math.max(0, size - last);
  const end = parts[1] && parts[2] ? Math.min(last, size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}

export async function deliverMedia(req, res, filename, download) {
  let info;
  try { info = await stat(filename); } catch { throw problem(404, 'media_not_found', 'Video no encontrado.'); }
  if (!info.isFile() || !info.size) throw problem(404, 'media_not_found', 'Video no encontrado.');
  let range;
  const headers = { 'Content-Type': 'video/mp4', 'Cache-Control': 'private, no-store', 'Accept-Ranges': 'bytes' };
  if (download) headers['Content-Disposition'] = 'attachment; filename="gisrcorp-demo.mp4"';
  if (req.headers.range) {
    range = parseRange(req.headers.range, info.size);
    if (!range) {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${info.size}` });
      res.end();
      return;
    }
    headers['Content-Range'] = `bytes ${range.start}-${range.end}/${info.size}`;
  }
  headers['Content-Length'] = range ? range.end - range.start + 1 : info.size;
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD') return res.end();
  await pipeline(createReadStream(filename, range), res);
}
