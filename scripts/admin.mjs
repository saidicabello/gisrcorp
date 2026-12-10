import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { createAuth } from '../server/auth.mjs';
import { openAppDatabase } from '../server/database.mjs';

const email = process.argv[2];
if (!email || !process.stdin.isTTY) {
  console.error('Ejecuta npm run admin:create -- tu-correo desde una sesión de terminal interactiva.');
  process.exitCode = 1;
} else {
  const muted = new Writable({ write(chunk, encoding, done) { done(); } });
  const prompt = createInterface({ input: process.stdin, output: muted, terminal: true });
  let db;
  try {
    process.stdout.write('Contraseña (12 caracteres como mínimo): ');
    const password = await prompt.question('');
    process.stdout.write('\nRepite la contraseña: ');
    const repeated = await prompt.question('');
    process.stdout.write('\n');
    if (password !== repeated) throw new Error('Las contraseñas no coinciden.');
    const dataDir = process.env.DATA_DIR || '.gisrcorp-data';
    db = await openAppDatabase(dataDir);
    const auth = await createAuth(db, { dataDir });
    const uri = await auth.createAdministrator({ email, password });
    console.log('Cuenta local creada. Importa esta URI en tu autenticador y mántenla privada.');
    console.log(uri);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    prompt.close();
    await db?.close();
  }
}
