import { execFile } from 'node:child_process';
import { chmod, link, mkdtemp, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
export const mockDimensions = Object.freeze(['1280x720', '720x1280', '1080x720', '720x1080', '960x960']);
const palettes = [
  ['0xa486f4', '0x252050', '0x172042', '0x0d0d1b'],
  ['0x5dd4ba', '0x225b75', '0x142841', '0x0a1020'],
  ['0xed9e7b', '0x632b70', '0x252046', '0x120a1e'],
];

/** Creates safe demonstration footage without performing model inference. */
export function createMockProvider({ ffmpeg = 'ffmpeg', ffprobe = 'ffprobe' } = {}) {
  return {
    name: 'mock',

    async render(job, targetPath, { signal } = {}) {
      const { width, height, fps, seconds, seed } = job;
      const size = `${width}x${height}`;

      if (!Number.isInteger(width) || !Number.isInteger(height) || !mockDimensions.includes(size) || fps !== 24 || seconds !== 5) {
        throw new RangeError('La demostración requiere una resolución admitida, 24 FPS y cinco segundos.');
      }
      if (!isAbsolute(targetPath)) {
        throw new TypeError('El destino del video debe ser una ruta absoluta.');
      }

      signal?.throwIfAborted();
      const workspace = await mkdtemp(join(dirname(targetPath), '.render-'));
      const output = join(workspace, 'video.mp4');
      const deadline = AbortSignal.timeout(45_000);
      const renderSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
      const options = { signal: renderSignal, maxBuffer: 64 * 1024, killSignal: 'SIGKILL', windowsHide: true };

      try {
        await execute(ffmpeg, [
          '-hide_banner', '-loglevel', 'error', '-nostdin', '-n', '-filter_threads', '2',
          '-f', 'lavfi', '-i', gradient(size, width, height, seed),
          '-vf', overlay(width, height),
          '-an', '-c:v', 'libx264', '-threads', '2', '-preset', 'ultrafast', '-crf', '22',
          '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-map_metadata', '-1',
          '-metadata', 'title=GISRCORP DEMO', '-f', 'mp4', output,
        ], options);

        await verifyOutput(ffprobe, output, { width, height, fps, seconds }, options);
        renderSignal.throwIfAborted();
        await chmod(output, 0o600);
        await link(output, targetPath);
      } finally {
        await rm(workspace, { recursive: true, force: true });
      }
    },
  };
}

function gradient(size, width, height, seed) {
  const palette = palettes[Number.isSafeInteger(seed) ? Math.abs(seed % palettes.length) : 0];
  const colors = palette.map((color, index) => `c${index}=${color}`).join(':');
  return `gradients=s=${size}:r=24:d=5:n=4:${colors}:x0=${Math.round(width * 0.25)}:y0=${Math.round(height * 0.23)}:x1=${width}:y1=${height}:seed=1:type=spiral:speed=0.10`;
}

function overlay(width, height) {
  const scale = Math.min(width, height) / 720;
  const inset = Math.round(38 * scale);
  const grid = Math.round(48 * scale);
  return [
    `drawgrid=w=${grid}:h=${grid}:t=1:c=white@0.09`,
    `drawbox=x=${inset}:y=${inset}:w=iw-${2 * inset}:h=ih-${2 * inset}:c=white@0.35:t=1`,
    `drawtext=font=DejaVu Sans Mono:text=GISRCORP / VIDEO STUDIO:fontsize=${Math.round(18 * scale)}:fontcolor=white:x=${inset * 1.5}:y=${inset * 1.5}`,
    `drawtext=font=DejaVu Sans:text=DEMO:fontsize=${Math.round(116 * scale)}:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2-${Math.round(20 * scale)}`,
    `drawtext=font=DejaVu Sans Mono:text=VIDEO SIMULADO:fontsize=${Math.round(22 * scale)}:fontcolor=white:x=(w-text_w)/2:y=h/2+${Math.round(70 * scale)}`,
    `drawtext=font=DejaVu Sans Mono:text=05 SEC / 24 FPS:fontsize=${Math.round(18 * scale)}:fontcolor=white:x=w-text_w-${inset * 1.5}:y=h-text_h-${inset * 1.5}`,
  ].join(',');
}

async function verifyOutput(ffprobe, output, { width, height, fps, seconds }, options) {
  const { stdout } = await execute(ffprobe, [
    '-v', 'error', '-show_streams', '-show_format', '-of', 'json', output,
  ], options);
  const { streams, format } = JSON.parse(stdout);
  const [video] = streams;

  if (streams.length !== 1 || video.codec_type !== 'video' || video.codec_name !== 'h264'
      || video.pix_fmt !== 'yuv420p' || video.width !== width || video.height !== height
      || video.avg_frame_rate !== `${fps}/1` || Number(video.nb_frames) !== fps * seconds
      || Number(format.duration) !== seconds || format.tags?.title !== 'GISRCORP DEMO'
      || !format.format_name.split(',').includes('mp4')) {
    throw new Error('El video de demostración no coincide con el formato esperado.');
  }
}
