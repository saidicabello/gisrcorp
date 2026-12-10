import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { appTransaction, openAppDatabase } from '../server/database.mjs';
import { createJobs } from '../server/jobs.mjs';
import { postgresSQL } from '../server/postgres/database.mjs';

const databaseUrl = process.env.GISRCORP_TEST_DATABASE_URL;
const mp4Header = Buffer.from('000000186674797069736f6d0000020069736f6d61766331', 'hex');

test('PostgreSQL placeholders preserve literals and repeated parameter indexes', () => {
  assert.equal(postgresSQL("SELECT ?1, '?', ?1, ?, 3 AS \"Q?\" -- ?\n"),
    "SELECT $1, '?', $1, $2, 3 AS \"Q?\" -- ?\n");
});

test('PostgreSQL persists concurrent idempotency, credit settlement, and authenticated job ownership', {
  skip: !databaseUrl && 'Configura GISRCORP_TEST_DATABASE_URL con una base local aislada.',
}, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gisrcorp-pg-'));
  const firstDb = await openAppDatabase(directory, { databaseUrl, migrate: true });
  const secondDb = await openAppDatabase(directory, { databaseUrl, migrate: false });
  const { version } = await firstDb.prepare('SELECT version FROM schema_migrations').get();
  assert.equal(version, '001_initial.sql');
  const [owner, outsider] = [randomUUID(), randomUUID()];
  const seedUser = firstDb.prepare(`
    INSERT INTO users (id,email,password_hash,role,created_at)
    VALUES (?, ?, 'test-fixture', 'customer', ?)
  `);
  for (const user of [owner, outsider]) await seedUser.run(user, `${user}@example.invalid`, Date.now());
  let renders = 0;
  const options = {
    provider: { async render(_job, path) { renders += 1; await writeFile(path, mp4Header, { mode: 0o600 }); } },
    mediaDir: directory,
  };
  const first = await createJobs(firstDb, options);
  const second = await createJobs(secondDb, options);
  t.after(async () => {
    await first.close();
    await second.close();
    await firstDb.close();
    await secondDb.close();
    await rm(directory, { force: true, recursive: true });
  });

  await Promise.all([
    first.grantCredits(owner, 10, 'postgres-registration'),
    second.grantCredits(owner, 10, 'postgres-registration'),
  ]);
  const prompt = { prompt: 'Río al pie de un nevado', aspect: '16:9', seconds: 5 };
  const [one, two] = await Promise.all([
    first.create(owner, prompt, 'postgres-job-idem'),
    second.create(owner, prompt, 'postgres-job-idem'),
  ]);
  assert.equal(one.id, two.id);
  assert.equal(one.seconds, 5);
  assert.equal((await first.wallet(owner)).reserved, 5);
  await Promise.all([first.tick(), second.tick()]);
  assert.equal((await second.get(owner, one.id)).status, 'completed');
  assert.equal(renders, 1);
  assert.equal((await second.wallet(owner)).reserved, 0);
  assert.equal((await second.wallet(owner)).consumed, 5);
  assert.equal((await first.stats()).generatedSeconds >= 5, true);
  await assert.rejects(() => first.media(outsider, one.id), { code: 'JOB_NOT_FOUND' });
  await assert.rejects(() => appTransaction(firstDb, async () => {
    await first.grantCreditsInTransaction(owner, 11, 'postgres-rolled-back');
    throw new Error('rollback de prueba');
  }), /rollback de prueba/);
  assert.equal((await second.wallet(owner)).available, 5);
});
