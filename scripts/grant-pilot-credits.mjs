import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openAppDatabase } from '../server/database.mjs';
import { createJobs } from '../server/jobs.mjs';

const [userId, quantity, reference, ...rest] = process.argv.slice(2);
const databaseUrl = process.env.DATABASE_URL;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
if (!databaseUrl || !uuid.test(userId ?? '') || !/^(?:[1-9]|[1-9][0-9]|100)$/.test(quantity ?? '')
    || !/^[\w.-]{1,100}$/.test(reference ?? '') || rest.length) {
  console.error('Usa la conexión PostgreSQL del piloto y ejecuta node scripts/grant-pilot-credits.mjs UUID CRÉDITOS REFERENCIA.');
  process.exitCode = 1;
} else {
  let db, jobs, mediaDir;
  try {
    mediaDir = await mkdtemp(join(tmpdir(), 'gisrcorp-pilot-'));
    db = await openAppDatabase(mediaDir, { databaseUrl, migrate: false });
    const user = await db.prepare('SELECT id FROM users WHERE id = ? AND verified_at IS NOT NULL').get(userId.toLowerCase());
    if (!user) throw Object.assign(new Error('Cuenta de piloto sin verificar.'), { code: 'PILOT_ACCOUNT_UNVERIFIED' });
    jobs = await createJobs(db, {
      mediaDir,
      provider: { render() { throw new Error('Este comando no procesa video.'); } },
    });
    await jobs.grantCredits(user.id, Number(quantity), `pilot:${reference}`);
    console.log('Acreditación sintética registrada o ya aplicada con esa referencia.');
  } catch (error) {
    console.error('No se completó la acreditación sintética.', error.code || error.name);
    process.exitCode = 1;
  } finally {
    await jobs?.close();
    await db?.close();
    if (mediaDir) await rm(mediaDir, { recursive: true, force: true });
  }
}
