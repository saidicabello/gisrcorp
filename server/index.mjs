import { createApp } from './app.mjs';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('PORT debe estar entre 1 y 65535.');

const app = createApp();
app.server.listen(port, host, () => console.log(`GISRCORP demo local: http://${host}:${port}/studio/`));
app.server.on('error', error => {
  console.error('No se inició GISRCORP:', error.code || error.name);
  process.exitCode = 1;
  void app.close();
});

async function stop() {
  process.removeListener('SIGINT', stop);
  process.removeListener('SIGTERM', stop);
  try {
    await app.close();
  } catch (error) {
    console.error('Error al detener GISRCORP:', error.code || error.name);
    process.exitCode = 1;
  }
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
