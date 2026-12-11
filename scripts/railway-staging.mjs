import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { migrationLock, readMigrations } from '../server/postgres/database.mjs';
import { stagingKeyNames } from '../server/staging-config.mjs';

async function buildSql() {
  const migrations=await readMigrations();
  const values=migrations.map(({version,checksum})=>`('${version}','${checksum}')`).join(',\n');
  const statements=migrations.map(({version,sql,checksum})=>`
SELECT NOT EXISTS(SELECT 1 FROM gisrcorp.schema_migrations WHERE version='${version}') AS apply_migration \\gset
\\if :apply_migration
${sql}
INSERT INTO gisrcorp.schema_migrations(version,checksum) VALUES ('${version}','${checksum}');
\\endif
`).join('\n');
  const grants=await readFile(new URL('./railway-staging-roles.sql',import.meta.url),'utf8');
  return `\\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL lock_timeout='15s';
SELECT pg_advisory_xact_lock(${migrationLock}::bigint);
CREATE SCHEMA IF NOT EXISTS gisrcorp;
SET LOCAL search_path=gisrcorp,pg_catalog;
CREATE TABLE IF NOT EXISTS gisrcorp.schema_migrations (
  version TEXT PRIMARY KEY,
  checksum TEXT NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
  applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
DO $gisrcorp_checksums$
BEGIN
  IF EXISTS (
    SELECT 1 FROM gisrcorp.schema_migrations existing
    WHERE NOT EXISTS(SELECT 1 FROM (VALUES ${values}) AS expected(version,checksum)
      WHERE existing.version=expected.version AND existing.checksum=expected.checksum)
  ) THEN
    RAISE EXCEPTION 'El esquema aplicado contiene migraciones desconocidas o alteradas.';
  END IF;
END
$gisrcorp_checksums$;
${statements}
${grants}
COMMIT;
SELECT current_setting('server_version') AS postgres, COUNT(*) AS migraciones, MAX(version) AS ultima
FROM gisrcorp.schema_migrations;
`;
}

try {
  const [action,path,...extra]=process.argv.slice(2);
  if (extra.length) throw new Error('Argumentos inválidos.');
  if (action==='secrets'&&path) {
    const output=[...stagingKeyNames,'STAGING_DB_PASSWORD'].map(name=>name+'='+randomBytes(32).toString('base64url')).join('\n');
    await writeFile(path,output+'\n',{flag:'wx',mode:0o600});
    console.log('Archivo privado de staging creado.');
  } else if (['sql','payload'].includes(action)&&!path) {
    const sql=await buildSql();
    process.stdout.write(action==='sql'?sql:gzipSync(sql).toString('base64')+'\n');
  } else throw new Error('Usa secrets ARCHIVO, sql o payload.');
} catch (error) {
  console.error('Preparación de staging incompleta:',error.code||error.message);
  process.exitCode=1;
}
