import { pathToFileURL } from 'node:url';
import { createHuggingFaceClient } from './hugging-face.mjs';
import { ProviderError } from './http.mjs';

export async function inventoryHub(args, { env = process.env, fetchImpl } = {}) {
  const [mode, repo, revision = 'main'] = args;
  if (!['--public', '--private'].includes(mode) || args.length < 2 || args.length > 3) {
    throw new TypeError('Uso: node server/providers/inventory-hub.mjs (--public | --private) propietario/repositorio [revisión]');
  }

  const token = mode === '--private' ? env.GISRCORP_HF_READ_TOKEN?.trim() : undefined;
  if (mode === '--private' && !token) {
    throw new TypeError('El inventario privado requiere GISRCORP_HF_READ_TOKEN con permiso limitado de lectura.');
  }

  const client = createHuggingFaceClient({ token, fetchImpl });
  return client.listFiles(repo, { revision });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await inventoryHub(process.argv.slice(2));
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    if (error instanceof TypeError) console.error(error.message);
    else if (error instanceof ProviderError && error.status) {
      console.error(`Hub rechazó la consulta de metadatos (HTTP ${error.status}).`);
    } else {
      console.error('No fue posible completar el inventario de metadatos de Hub.');
    }
    process.exitCode = 1;
  }
}
