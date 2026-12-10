import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createMockProvider, mockDimensions } from './mock.mjs';

const requested = process.argv.slice(2);
const dimensions = requested.length ? requested : mockDimensions;

if (dimensions.some(size => !mockDimensions.includes(size))) {
  throw new RangeError(`Resoluciones admitidas: ${mockDimensions.join(', ')}`);
}

const provider = createMockProvider();
const directory = await mkdtemp(join(resolve(tmpdir()), 'gisrcorp-mock-benchmark-'));
const measurements = [];

try {
  for (const [index, size] of dimensions.entries()) {
    const [width, height] = size.split('x').map(Number);
    const path = join(directory, `clip-${index}.mp4`);
    const started = performance.now();
    await provider.render({ width, height, fps: 24, seconds: 5, seed: 0 }, path);
    measurements.push({
      width,
      height,
      fps: 24,
      seconds: 5,
      renderAndVerifyMs: Math.round(performance.now() - started),
      bytes: (await stat(path)).size,
    });
  }
  console.log(JSON.stringify({ provider: provider.name, measurements }, null, 2));
} finally {
  await rm(directory, { recursive: true, force: true });
}
