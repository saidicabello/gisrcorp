import { restoreSnapshot, snapshotFailure } from './snapshot.mjs';

const [source, destination, ...extra] = process.argv.slice(2);
if (process.env.DATABASE_URL || process.env.MEDIA_S3_ENDPOINT) {
  console.error('Para PostgreSQL o almacenamiento privado S3, usa el procedimiento de POSTGRESQL.md.');
  process.exitCode = 1;
} else if (!source || !destination || extra.length) {
  console.error('Uso de restauración local\n  npm run restore -- <directorio-de-copia> <nuevo-directorio-de-datos>');
  process.exitCode = 1;
} else {
  try {
    const { videos } = await restoreSnapshot(source, destination);
    console.log(`SQLite y ${videos} videos restaurados. Se revocaron las sesiones y los enlaces de restablecimiento.`);
  } catch (cause) {
    console.error(snapshotFailure(cause));
    process.exitCode = 1;
  }
}
