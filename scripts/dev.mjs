import { spawn } from 'node:child_process';

const host = process.env.HOST || '127.0.0.1';
const apiPort = process.env.API_PORT || '3001';
const vitePort = process.env.VITE_PORT || '5173';
const worker = spawn(process.execPath, ['server/index.mjs'], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: apiPort }, stdio: 'inherit'
});
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', host, '--port', vitePort, '--strictPort'], {
  stdio: 'inherit'
});

let stopping = false;
function stop(status) {
  if (stopping) return;
  stopping = true;
  process.exitCode = status;
  worker.kill();
  vite.kill();
}
for (const child of [worker, vite]) {
  child.on('error', error => {
    console.error('No se inició el entorno de desarrollo:', error.code);
    stop(1);
  });
  child.on('exit', code => stop(code ?? 1));
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
