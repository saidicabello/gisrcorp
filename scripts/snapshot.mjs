import { createHash } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import { lstat, mkdir, open, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { transaction } from '../server/database.mjs';

const databaseName = 'gisrcorp.sqlite';
const manifestName = 'manifest.json';
const maxDatabaseBytes = 2 * 1024 ** 3;
const maxVideoBytes = 50 * 1024 ** 2;
const maxManifestBytes = 4 * 1024 ** 2;
const maxSnapshotBytes = 50 * 1024 ** 3;
const maxVideos = 10_000;
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const safeId = new RegExp(`^${uuid}$`);
const mediaPathPattern = new RegExp(`^media/${uuid}-${uuid}/video\\.mp4$`);
const publicRoots = ['../public', '../dist'].map((path) => fileURLToPath(new URL(path, import.meta.url)));

function contains(root, candidate) {
  const path = relative(root, candidate);
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

async function checkedDirectory(path) {
  const metadata = await lstat(path);
  if (!metadata.isDirectory() || await realpath(path) !== path) {
    throw new Error('El directorio debe existir y su ruta no puede incluir enlaces simbólicos.');
  }
}

async function newDirectory(source, destination, callback) {
  if (contains(source, destination) || contains(destination, source)) {
    throw new Error('El origen y el destino deben estar en directorios separados.');
  }
  if (publicRoots.some((path) => contains(path, source) || contains(path, destination))) {
    throw new Error('El origen y el destino deben estar fuera de los directorios públicos.');
  }
  await checkedDirectory(dirname(destination));
  try {
    await mkdir(destination, { mode: 0o700 });
  } catch (cause) {
    if (cause.code === 'EEXIST') throw new Error('El directorio de destino ya existe.');
    throw cause;
  }
  try {
    return await callback();
  } catch (cause) {
    await rm(destination, { recursive: true, force: true });
    throw cause;
  }
}

async function offlineDatabase(root) {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    const sidecar = await lstat(join(root, databaseName + suffix)).catch((cause) => {
      if (cause.code === 'ENOENT') return null;
      throw cause;
    });
    if (sidecar) throw new Error('Detén la aplicación limpiamente antes de copiar. Hay archivos activos de SQLite.');
  }
  return lstat(join(root, databaseName));
}

function sameFile(before, after) {
  return before.dev === after.dev && before.ino === after.ino && before.size === after.size
    && before.mtimeMs === after.mtimeMs && before.ctimeMs === after.ctimeMs;
}

async function openFile(path, limit) {
  await checkedDirectory(dirname(path));
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const metadata = await file.stat();
    if (!metadata.isFile() || metadata.size < 1 || metadata.size > limit || !sameFile(metadata, await lstat(path))) {
      throw new Error('Un archivo de la copia es irregular o supera el tamaño permitido.');
    }
    return { file, metadata };
  } catch (cause) {
    await file.close();
    throw cause;
  }
}

async function copyVerified(source, destination, relativePath, expected) {
  const limit = relativePath === databaseName ? maxDatabaseBytes : maxVideoBytes;
  const { file, metadata } = await openFile(join(source, relativePath), limit);
  try {
    if (expected && expected.size !== metadata.size) throw new Error('La copia contiene un tamaño inesperado.');
    const target = join(destination, relativePath);
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    const hash = createHash('sha256');
    let size = 0;
    const transform = new Transform({
      transform(chunk, _encoding, done) {
        size += chunk.length;
        if (size > limit) return done(new Error('Un archivo de la copia supera el tamaño permitido.'));
        hash.update(chunk);
        done(null, chunk);
      },
    });
    await pipeline(file.createReadStream({ autoClose: false }), transform,
      createWriteStream(target, { flags: 'wx', mode: 0o600 }));
    const sha256 = hash.digest('hex');
    if (size !== metadata.size || !sameFile(metadata, await file.stat())) {
      throw new Error('Un archivo cambió durante la copia. Detén la aplicación y reintenta.');
    }
    if (expected && sha256 !== expected.sha256) throw new Error('La suma SHA-256 de la copia no coincide.');
    return { path: relativePath, size, sha256 };
  } finally {
    await file.close();
  }
}

function inspectDatabase(path, invalidateSessions = false) {
  const db = new DatabaseSync(path);
  try {
    const journal = db.prepare('PRAGMA journal_mode = DELETE').get();
    db.exec('PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF;');
    const integrity = db.prepare('PRAGMA quick_check(1)').get();
    if (journal?.journal_mode !== 'delete' || integrity?.quick_check !== 'ok'
      || db.prepare('PRAGMA foreign_key_check').get()) {
      throw new Error('La base de datos no supera la comprobación de integridad.');
    }
    const rows = db.prepare(`
      SELECT j.id AS job, j.result_attempt_id AS attempt
      FROM generation_jobs j JOIN generation_attempts a ON a.id = j.result_attempt_id
      WHERE j.status = 'completed' AND j.deleted_at IS NULL
        AND a.job_id = j.id AND a.status = 'completed' AND a.purged_at IS NULL
      ORDER BY j.id LIMIT ?
    `).all(maxVideos + 1);
    if (rows.length > maxVideos) throw new Error('Se superó el máximo de videos admitido por la copia local.');
    const paths = rows.map(({ job, attempt }) => {
      if (!safeId.test(job) || !safeId.test(attempt)) throw new Error('La base contiene un identificador de video inválido.');
      return `media/${job}-${attempt}/video.mp4`;
    });
    const count = db.prepare(`
      SELECT count(*) AS total FROM generation_jobs WHERE status = 'completed' AND deleted_at IS NULL
    `).get().total;
    if (count !== paths.length) throw new Error('La base contiene resultados activos sin un intento válido.');
    if (invalidateSessions) {
      transaction(db, () => {
        db.exec("DELETE FROM user_sessions; DELETE FROM auth_tokens WHERE purpose = 'reset';");
        if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'transactional_mail'").get()) {
          db.exec(`UPDATE transactional_mail SET token_box = NULL, lease_id = NULL, lease_until = NULL,
            status = CASE WHEN status IN ('queued', 'sending') THEN 'expired' ELSE status END WHERE token_box IS NOT NULL`);
        }
      });
    }
    return paths;
  } finally {
    db.close();
  }
}

async function fingerprint(path, limit) {
  const { file, metadata } = await openFile(path, limit);
  try {
    const hash = createHash('sha256');
    let size = 0;
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      size += chunk.length;
      if (size > limit) throw new Error('Un archivo de la copia supera el tamaño permitido.');
      hash.update(chunk);
    }
    if (size !== metadata.size || !sameFile(metadata, await file.stat())) {
      throw new Error('Un archivo de la copia cambió durante la verificación.');
    }
    return { size, sha256: hash.digest('hex') };
  } finally {
    await file.close();
  }
}

function enforceTotal(total) {
  if (total > maxSnapshotBytes) throw new Error('Se superó el límite de 50 GiB de la copia local.');
}

export async function backupSnapshot(sourcePath, destinationPath) {
  const source = resolve(sourcePath);
  const destination = resolve(destinationPath);
  await checkedDirectory(source);
  const initialDatabase = await offlineDatabase(source);
  return newDirectory(source, destination, async () => {
    await copyVerified(source, destination, databaseName);
    const destinationDatabase = join(destination, databaseName);
    const videos = inspectDatabase(destinationDatabase);
    const databaseEntry = { path: databaseName, ...await fingerprint(destinationDatabase, maxDatabaseBytes) };
    const files = [databaseEntry];
    let size = databaseEntry.size;
    for (const path of videos) {
      const item = await copyVerified(source, destination, path);
      size += item.size;
      enforceTotal(size);
      files.push(item);
    }
    if (!sameFile(initialDatabase, await offlineDatabase(source))) {
      throw new Error('La base cambió durante la copia. Detén la aplicación y reintenta.');
    }
    const manifest = { version: 1, createdAt: new Date().toISOString(), files };
    await writeFile(join(destination, manifestName), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    return manifest;
  });
}

async function readManifest(source) {
  const { file, metadata } = await openFile(join(source, manifestName), maxManifestBytes);
  let manifest;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      size += chunk.length;
      if (size > maxManifestBytes) throw new Error('El manifiesto supera el tamaño permitido.');
      chunks.push(chunk);
    }
    if (size !== metadata.size || !sameFile(metadata, await file.stat())) {
      throw new Error('El manifiesto cambió durante la lectura.');
    }
    manifest = JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
  } catch {
    throw new Error('El manifiesto de la copia es inválido.');
  } finally {
    await file.close();
  }
  if (manifest?.version !== 1 || !Array.isArray(manifest.files)
    || !manifest.files.length || manifest.files.length > maxVideos + 1) {
    throw new Error('La versión o los archivos del manifiesto son inválidos.');
  }
  const entries = new Map();
  let total = 0;
  for (const entry of manifest.files) {
    if (!entry || typeof entry.path !== 'string' || (entry.path !== databaseName && !mediaPathPattern.test(entry.path))
      || entries.has(entry.path) || typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256)
      || !Number.isSafeInteger(entry.size) || entry.size < 1
      || entry.size > (entry.path === databaseName ? maxDatabaseBytes : maxVideoBytes)) {
      throw new Error('El manifiesto contiene archivos, rutas o sumas inválidas.');
    }
    total += entry.size;
    enforceTotal(total);
    entries.set(entry.path, entry);
  }
  if (!entries.has(databaseName)) throw new Error('El manifiesto debe contener la base de datos.');
  return entries;
}

export async function restoreSnapshot(sourcePath, destinationPath) {
  const source = resolve(sourcePath);
  const destination = resolve(destinationPath);
  await checkedDirectory(source);
  const entries = await readManifest(source);
  return newDirectory(source, destination, async () => {
    await copyVerified(source, destination, databaseName, entries.get(databaseName));
    const videos = inspectDatabase(join(destination, databaseName), true);
    if (videos.length !== entries.size - 1 || videos.some((path) => !entries.has(path))) {
      throw new Error('Los videos del manifiesto no coinciden con los resultados de la base de datos.');
    }
    for (const path of videos) await copyVerified(source, destination, path, entries.get(path));
    return { videos: videos.length };
  });
}

export function snapshotFailure(cause) {
  if (cause.code === 'ENOENT') return 'Falta un directorio o archivo requerido para la copia.';
  if (cause.code === 'ELOOP') return 'La copia contiene un enlace simbólico no permitido.';
  if (cause.code) return `La operación de copia se interrumpió (${cause.code}).`;
  return cause.message;
}
