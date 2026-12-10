import { createProviderHttp, ProviderError } from './http.mjs';

const hub = 'https://huggingface.co';
const name = 'hugging-face';
const commitId = /^[a-f0-9]{40}$/i;
const lfsDigest = /^[a-f0-9]{64}$/i;

/** Lists a bounded, cached snapshot of Hub metadata. No API here downloads blobs. */
export function createHuggingFaceClient({ token, fetchImpl, timeoutMs } = {}) {
  const http = createProviderHttp(name, { token, fetchImpl, timeoutMs });
  const cache = new Map();

  function cached(key, signal, load) {
    if (signal) return load();
    const hit = cache.get(key);
    if (hit?.expiresAt > Date.now()) return hit.pending.then(structuredClone);

    const pending = load().catch(error => {
      if (cache.get(key)?.pending === pending) cache.delete(key);
      throw error;
    });
    cache.set(key, { pending, expiresAt: Date.now() + 300_000 });
    if (cache.size > 32) cache.delete(cache.keys().next().value);
    return pending.then(structuredClone);
  }

  async function getModel(repo, { revision = 'main', signal } = {}) {
    const path = modelPath(repo);
    const url = new URL(`${path}/revision/${revisionPath(revision)}`, hub);
    return cached(url.href, signal, async () => {
      const { data } = await http.json(url, { signal });
      if (typeof data?.id !== 'string' || typeof data.sha !== 'string' || !commitId.test(data.sha)) {
        throw new ProviderError(name, 'Hub no devolvió una revisión Git de modelo válida.');
      }
      const licenseTag = Array.isArray(data.tags)
        ? data.tags.find(tag => typeof tag === 'string' && tag.startsWith('license:'))
        : undefined;
      return {
        id: data.id,
        revision: data.sha,
        family: typeof data.pipeline_tag === 'string' ? data.pipeline_tag : null,
        reportedRepositoryLicense: data.cardData?.license ?? licenseTag?.slice('license:'.length) ?? null,
      };
    });
  }

  async function listFiles(repo, { revision = 'main', signal } = {}) {
    const model = await getModel(repo, { revision, signal });
    const tree = new URL(`${modelPath(repo)}/tree/${model.revision}`, hub);
    tree.searchParams.set('recursive', 'true');

    return cached(tree.href, signal, async () => {
      const files = [];
      let url = tree;
      const visited = new Set();
      while (url) {
        if (visited.has(url.href) || visited.size >= 40) {
          throw new ProviderError(name, 'La paginación de Hub superó el límite permitido.');
        }
        visited.add(url.href);
        const { data, headers } = await http.json(url, { signal });
        if (!Array.isArray(data)) throw new ProviderError(name, 'Hub devolvió un árbol de archivos inválido.');

        for (const entry of data) {
          if (entry?.type !== 'file') continue;
          if (files.length >= 10_000) {
            throw new ProviderError(name, 'El inventario supera el límite permitido de archivos.');
          }
          files.push(fileMetadata(entry));
        }
        url = nextPage(headers.get('link'), tree);
      }
      return { model, files };
    });
  }

  return { getModel, listFiles };
}

function modelPath(repo) {
  if (typeof repo !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(repo)
      || repo.includes('..') || repo.includes('--')) {
    throw new TypeError('El identificador de Hugging Face debe tener el formato propietario/repositorio.');
  }
  return `/api/models/${repo}`;
}

function revisionPath(revision) {
  if (typeof revision !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,179}$/.test(revision)
      || revision.includes('..') || revision.endsWith('/')) {
    throw new TypeError('La revisión de Hugging Face no es válida.');
  }
  return encodeURIComponent(revision);
}

function fileMetadata(entry) {
  if (typeof entry.path !== 'string' || !Number.isSafeInteger(entry.size) || entry.size < 0) {
    throw new ProviderError(name, 'Hub informó metadatos de archivo inválidos.');
  }
  const suffix = entry.path.match(/\.([A-Za-z0-9]+)$/)?.[1];
  const sha256 = entry.lfs?.oid;
  const blob = entry.oid;
  return {
    path: entry.path,
    size: entry.size,
    format: suffix?.toLowerCase() ?? null,
    sha256: typeof sha256 === 'string' && lfsDigest.test(sha256) ? sha256 : null,
    gitBlob: typeof blob === 'string' && commitId.test(blob) ? blob : null,
    individualLicense: null,
  };
}

function nextPage(link, tree) {
  const target = link?.match(/<([^>]+)>\s*;\s*rel="?next"?(?:\s*[,;]|\s*$)/i)?.[1];
  if (!target) return null;
  let next;
  try {
    next = new URL(target, tree);
  } catch {
    throw new ProviderError(name, 'Hub devolvió una página de continuación inválida.');
  }
  if (next.origin !== tree.origin || next.pathname !== tree.pathname
      || next.username || next.password || next.hash) {
    throw new ProviderError(name, 'La continuación debe pertenecer al mismo árbol de Hub.');
  }
  return next;
}
