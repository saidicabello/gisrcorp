import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../server/app.mjs';

const dataDir = await mkdtemp(join(tmpdir(), 'gisrcorp-browser-'));
const app = await createApp({ databaseUrl: null, dataDir, staticRoot: process.env.TEST_STATIC_ROOT });
app.server.listen(Number(process.env.TEST_PORT || 4188), '127.0.0.1');
app.server.on('error', error => {
  console.error('No se inició el servidor de pruebas:', error.code || error.name);
  process.exitCode = 1;
  void stop();
});

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  try {
    await app.close();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}
process.on('SIGTERM', () => { void stop(); });
process.on('SIGINT', () => { void stop(); });
