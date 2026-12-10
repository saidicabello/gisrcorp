import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import test from 'node:test';
import { backupSnapshot, restoreSnapshot } from '../scripts/snapshot.mjs';
import { createApp } from '../server/app.mjs';

const run = promisify(execFile);
const backupScript = fileURLToPath(new URL('../scripts/backup.mjs', import.meta.url));
const restoreScript = fileURLToPath(new URL('../scripts/restore.mjs', import.meta.url));

async function folders(t) {
  const root = await mkdtemp(join(tmpdir(), 'gisrcorp-backup-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { root, source: join(root, 'source'), backup: join(root, 'backup'), restored: join(root, 'restored') };
}

async function addCustomer(app) {
  const { verificationPath } = await app.auth.register({
    email: 'backup-user@example.test', password: 'test-password-for-backups', acceptedPolicy: true,
  });
  const token = new URL(verificationPath, 'http://local.test').searchParams.get('verify');
  return app.auth.verify({ token });
}

async function createDatabase(source) {
  const app = await createApp({ databaseUrl: null, dataDir: source, runWorker: false });
  await app.close();
}

test('backup restores SQLite and real sample media while leaving ephemeral files behind', async (t) => {
  const { source, backup, restored } = await folders(t);
  const { stdout: sampleVideo } = await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=32x32:r=24',
    '-frames:v', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '1',
    '-movflags', '+frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1',
  ], { encoding: 'buffer' });
  const app = await createApp({ databaseUrl: null, dataDir: source, runWorker: false, provider: {
    render: (_job, destination) => writeFile(destination, sampleVideo),
  } });
  let userId;
  let session;
  let completed;
  let pending;
  let mediaPath;
  let expectedVoucher;
  try {
    const verified = await addCustomer(app);
    userId = verified.user.id;
    session = verified.session;
    completed = await app.jobs.create(userId, { prompt: 'Un paisaje marino con nubes', aspect: '16:9', seconds: 5 }, 'backup-completed');
    assert.equal(await app.jobs.tick(), 1);
    assert.equal((await app.jobs.get(userId, completed.id)).status, 'completed');
    mediaPath = relative(source, await app.jobs.media(userId, completed.id));
    pending = await app.jobs.create(userId, { prompt: 'Un cielo estrellado', aspect: '9:16', seconds: 5 }, 'backup-pending');
    assert.equal(pending.status, 'queued');
    await app.auth.requestReset({ email: 'backup-user@example.test' });
    assert.equal((await readdir(join(source, 'outbox'))).length, 1);
    const topup = await app.payments.create(userId, { packageId: 'pen-10' }, 'backup-demo-topup');
    await app.payments.completeDemo(userId, topup.id);
    const [voucher] = (await app.vouchers.list(userId)).vouchers;
    expectedVoucher = await app.vouchers.pdf(userId, voucher.id);
    await mkdir(join(source, 'media', 'attempt-transient'));
    await writeFile(join(source, 'media', 'attempt-transient', 'preview.tmp'), 'Ephemeral');
  } finally {
    await app.close();
  }

  const manifest = await backupSnapshot(source, backup);
  assert.deepEqual(manifest.files.map((item) => item.path), ['gisrcorp.sqlite', mediaPath]);
  assert.deepEqual(await readdir(backup), ['gisrcorp.sqlite', 'manifest.json', 'media']);
  assert.equal((await lstat(backup)).mode & 0o777, 0o700);
  assert.equal((await lstat(join(backup, mediaPath))).mode & 0o777, 0o600);
  assert.deepEqual(await restoreSnapshot(backup, restored), { videos: 1 });
  assert.deepEqual(await readdir(restored), ['gisrcorp.sqlite', 'media']);
  assert.deepEqual(await readFile(join(restored, mediaPath)), sampleVideo);
  assert.deepEqual(await readFile(join(source, mediaPath)), sampleVideo);

  const restoredDb = new DatabaseSync(join(restored, 'gisrcorp.sqlite'), { readOnly: true });
  try {
    assert.equal(restoredDb.prepare('SELECT count(*) AS count FROM user_sessions').get().count, 0);
    assert.equal(restoredDb.prepare("SELECT count(*) AS count FROM auth_tokens WHERE purpose = 'reset'").get().count, 0);
    assert.equal(restoredDb.prepare('SELECT count(*) AS count FROM transactional_mail WHERE token_box IS NOT NULL').get().count, 0);
  } finally {
    restoredDb.close();
  }
  const reopened = await createApp({ databaseUrl: null, dataDir: restored, runWorker: false });
  try {
    assert.equal(await reopened.auth.current(session), null);
    assert.equal((await reopened.jobs.get(userId, completed.id)).status, 'completed');
    assert.equal((await reopened.jobs.get(userId, pending.id)).status, 'queued');
    assert.deepEqual(await readFile(await reopened.jobs.media(userId, completed.id)), sampleVideo);
    const [voucher] = (await reopened.vouchers.list(userId)).vouchers;
    assert.deepEqual(await reopened.vouchers.pdf(userId, voucher.id), expectedVoucher);
    const wallet = await reopened.jobs.wallet(userId);
    assert.deepEqual([wallet.available, wallet.reserved, wallet.consumed], [10, 5, 5]);
  } finally {
    await reopened.close();
  }
});

test('backup refuses active SQLite state, overlapping paths, and an existing destination', async (t) => {
  const { source, backup, restored } = await folders(t);
  const app = await createApp({ databaseUrl: null, dataDir: source, runWorker: false });
  try {
    await addCustomer(app);
    await assert.rejects(backupSnapshot(source, backup), /archivos activos de SQLite/);
    await assert.rejects(lstat(backup), { code: 'ENOENT' });
  } finally {
    await app.close();
  }
  await assert.rejects(backupSnapshot(source, source), /directorios separados/);
  await assert.rejects(backupSnapshot(source, join(source, 'nested')), /directorios separados/);
  await mkdir(backup);
  await writeFile(join(backup, 'kept.txt'), 'Original');
  await assert.rejects(backupSnapshot(source, backup), /destino ya existe/);
  assert.equal(await readFile(join(backup, 'kept.txt'), 'utf8'), 'Original');
  await backupSnapshot(source, restored);
  await assert.rejects(restoreSnapshot(restored, source), /destino ya existe/);
  assert.ok((await lstat(join(source, 'gisrcorp.sqlite'))).isFile());
});

test('restore rejects checksum or manifest path tampering and removes its incomplete destination', async (t) => {
  const { source, backup, restored } = await folders(t);
  await createDatabase(source);
  await backupSnapshot(source, backup);
  const databasePath = join(backup, 'gisrcorp.sqlite');
  const original = await readFile(databasePath);
  const modified = Buffer.from(original);
  modified[modified.length - 1] ^= 1;
  await writeFile(databasePath, modified);
  await assert.rejects(restoreSnapshot(backup, restored), /SHA-256/);
  await assert.rejects(lstat(restored), { code: 'ENOENT' });
  await writeFile(databasePath, original);

  const manifestPath = join(backup, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.files.push({ path: '../escape.mp4', sha256: '0'.repeat(64), size: 1 });
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(restoreSnapshot(backup, restored), /rutas o sumas inválidas/);
  await assert.rejects(lstat(restored), { code: 'ENOENT' });
});

test('restore rejects symlinks inside the backup and oversized manifest entries', async (t) => {
  const { source, backup, restored } = await folders(t);
  await createDatabase(source);
  await backupSnapshot(source, backup);
  const manifestPath = join(backup, 'manifest.json');
  const content = await readFile(manifestPath, 'utf8');
  const manifest = JSON.parse(content);
  manifest.files[0].size = 2 ** 31 + 1;
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(restoreSnapshot(backup, restored), /rutas o sumas inválidas/);
  await writeFile(manifestPath, content);

  const copiedDatabase = join(backup, 'gisrcorp.sqlite');
  await rm(copiedDatabase);
  await symlink(join(source, 'gisrcorp.sqlite'), copiedDatabase);
  await assert.rejects(restoreSnapshot(backup, restored), { code: 'ELOOP' });
  await assert.rejects(lstat(restored), { code: 'ENOENT' });
});

test('CLI creates and restores private snapshots without disclosing local paths', async (t) => {
  const { source, backup, restored } = await folders(t);
  await createDatabase(source);
  const copied = await run(process.execPath, [backupScript, backup], { env: { ...process.env, DATA_DIR: source } });
  const result = await run(process.execPath, [restoreScript, backup, restored]);
  assert.match(copied.stdout, /SQLite y 0 videos/);
  assert.match(result.stdout, /sesiones y los enlaces/);
  assert.ok(!copied.stdout.includes(source));
  assert.ok(!result.stdout.includes(restored));
});
