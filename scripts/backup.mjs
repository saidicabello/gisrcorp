import { backupSnapshot, snapshotFailure } from './snapshot.mjs';

const [destination, ...extra] = process.argv.slice(2);
if (process.env.DATABASE_URL || process.env.MEDIA_S3_ENDPOINT) {
  console.error('Para PostgreSQL o almacenamiento privado S3, usa el procedimiento de POSTGRESQL.md.');
  process.exitCode = 1;
} else if (!destination || extra.length) {
  console.error('Uso de copia local\n  npm run backup -- <nuevo-directorio-de-copia>');
  process.exitCode = 1;
} else {
  try {
    const manifest = await backupSnapshot(process.env.DATA_DIR || '.gisrcorp-data', destination);
    console.log(`Copia de SQLite y ${manifest.files.length - 1} videos completada. Guarda la copia en un lugar privado.`);
  } catch (cause) {
    console.error(snapshotFailure(cause));
    process.exitCode = 1;
  }
}
