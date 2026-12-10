import { restoreSnapshot, snapshotFailure } from './snapshot.mjs';

const [source, destination, ...extra] = process.argv.slice(2);
if (!source || !destination || extra.length) {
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
