import { migratePostgres } from '../server/database.mjs';

try {
  const url = process.env.DATABASE_MIGRATION_URL;
  if (!url) throw new Error('Falta DATABASE_MIGRATION_URL.');
  await migratePostgres(url);
  console.log('Migraciones PostgreSQL verificadas.');
} catch (error) {
  console.error('Fallaron las migraciones PostgreSQL:', error.code || error.name);
  process.exitCode = 1;
}
