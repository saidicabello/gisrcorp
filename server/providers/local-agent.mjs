import { pathToFileURL } from 'node:url';
import { createComfyUiClient } from './comfyui.mjs';

const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);
const backends = new Set(['cpu', 'cuda', 'mps', 'xpu', 'directml', 'privateuseone', 'vulkan']);

/**
 * Produces an observation for a future scheduler. The report contains no host
 * identity or credentials, and "reachable" only confirms the ComfyUI API.
 */
export async function observeLocalGpu({
  probe = false, agentId = 'gpu-local', url = 'http://127.0.0.1:8188',
  token, fetchImpl,
} = {}) {
  if (typeof agentId !== 'string' || !/^[a-z][a-z0-9-]{2,47}$/.test(agentId)) {
    throw new TypeError('Usa un identificador de agente de 3 a 48 letras minúsculas, cifras o guiones.');
  }
  const base = localEndpoint(url);
  const report = {
    schemaVersion: 1,
    agentId,
    observedAt: new Date().toISOString(),
    runtime: { platform: process.platform, architecture: process.arch, node: process.versions.node },
    health: 'not_probed',
    comfyUiVersion: null,
    devices: [],
  };

  if (probe !== true) return report;

  let stats;
  try {
    const client = createComfyUiClient({ url: base, token, fetchImpl, timeoutMs: 3500 });
    stats = await client.getSystemStats();
  } catch (error) {
    const authenticationRequired = error.status === 401 || error.status === 403;
    return { ...report, health: 'unavailable', reason: authenticationRequired ? 'authentication_required' : 'connection_failed' };
  }

  if (!Array.isArray(stats?.devices) || stats.devices.length > 64) {
    return { ...report, health: 'unavailable', reason: 'invalid_response' };
  }

  const version = stats.system?.comfyui_version;
  const versionNumber = typeof version === 'string' ? version.match(/^\d{1,4}\.\d{1,4}\.\d{1,4}(?=$|[+.-])/)?.[0] : undefined;
  return {
    ...report,
    health: 'reachable',
    comfyUiVersion: versionNumber ?? null,
    devices: stats.devices.map(sanitizeDevice).filter(Boolean),
  };
}

function localEndpoint(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('La dirección de ComfyUI local no es válida.');
  }
  if (!loopback.has(url.hostname) || !['http:', 'https:'].includes(url.protocol)
      || url.username || url.password || url.search || url.hash) {
    throw new TypeError('La dirección de ComfyUI debe usar HTTP o HTTPS local sin credenciales en la URL.');
  }
  return url.href;
}

function sanitizeDevice(device) {
  if (!device || !backends.has(device.type)) return null;

  const index = Number.isInteger(device.index) && device.index >= 0 && device.index <= 255 ? device.index : null;
  const total = Number.isSafeInteger(device.vram_total) && device.vram_total >= 0 ? device.vram_total : null;
  const free = total !== null && Number.isSafeInteger(device.vram_free)
    && device.vram_free >= 0 && device.vram_free <= total ? device.vram_free : null;
  return { backend: device.type, index, vramTotalBytes: total, vramFreeBytes: free };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && !['--probe', '--dry-run'].includes(args[0]))) {
    console.error('Uso: node server/providers/local-agent.mjs [--dry-run | --probe]');
    process.exitCode = 2;
  } else {
    try {
      const observation = await observeLocalGpu({
        probe: args[0] === '--probe',
        agentId: process.env.GISRCORP_GPU_AGENT_ID,
        url: process.env.GISRCORP_COMFYUI_URL,
        token: process.env.GISRCORP_COMFYUI_TOKEN,
      });
      console.log(JSON.stringify(observation, null, 2));
      if (observation.health === 'unavailable') process.exitCode = 1;
    } catch {
      console.error('Configuración inválida del agente. Revisa el identificador y la dirección local de ComfyUI.');
      process.exitCode = 2;
    }
  }
}
