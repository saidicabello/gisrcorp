import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';

const migrationsDirectory = new URL('./', import.meta.url);
export const migrationLock = '4732251991024134401';
const writerLock = '4732251991024134402';

export function postgresSQL(sql) {
  let next = 0;
  return sql.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|--[^\n]*|\/\*[\s\S]*?\*\/|\?(\d*)/g,
    (match, number) => {
      if (number === undefined) return match;
      const position = number === '' ? next + 1 : Number(number);
      next = Math.max(next, position);
      return `$${position}`;
    });
}

function numericParser(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number) > Number.MAX_SAFE_INTEGER) {
    throw new RangeError('PostgreSQL devolvió un valor numérico fuera del rango de la aplicación.');
  }
  return number;
}

async function createPool(connectionString, poolMax=8) {
  const max=Number(poolMax);
  if (!Number.isSafeInteger(max) || max<1 || max>16) throw new TypeError('DATABASE_POOL_MAX admite 1 a 16 conexiones.');
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.searchParams.has('options')) {
    throw new TypeError('DATABASE_URL debe apuntar a PostgreSQL y omitir opciones de sesión.');
  }
  const { default: { Pool, types } } = await import('pg');
  const pool = new Pool({
    connectionString,
    options: '-c search_path=gisrcorp,pg_catalog -c statement_timeout=20000 -c lock_timeout=15000 -c idle_in_transaction_session_timeout=30000',
    application_name: 'gisrcorp',
    connectionTimeoutMillis: 5000,
    max,
    types: {
      getTypeParser(oid, format) {
        if (format !== 'binary' && (oid === 20 || oid === 1700)) return numericParser;
        return types.getTypeParser(oid, format);
      },
    },
  });
  // pg emits idle connection failures asynchronously. The pool replaces those connections.
  pool.on('error', () => {});
  return pool;
}

export async function readMigrations() {
  const versions = (await readdir(migrationsDirectory)).filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
  if (versions.length === 0) throw new Error('No se encontraron migraciones de PostgreSQL.');
  return Promise.all(versions.map(async (version) => {
    const sql = await readFile(new URL(version, migrationsDirectory), 'utf8');
    return { version, sql, checksum: createHash('sha256').update(sql).digest('hex') };
  }));
}

async function migrateSchema(pool, apply) {
  const migrations = await readMigrations();
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [migrationLock]);
    if (apply) {
      await client.query('CREATE SCHEMA IF NOT EXISTS gisrcorp');
      await client.query(`CREATE TABLE IF NOT EXISTS gisrcorp.schema_migrations (
        version TEXT PRIMARY KEY,
        checksum TEXT NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
    }
    const known = new Map(migrations.map((migration) => [migration.version, migration]));
    const current = await client.query('SELECT version, checksum FROM gisrcorp.schema_migrations');
    for (const migration of current.rows) {
      if (known.get(migration.version)?.checksum !== migration.checksum) {
        throw new Error(`La migración de PostgreSQL ${migration.version} no coincide con esta versión de GISRCORP.`);
      }
      known.delete(migration.version);
    }
    if (!apply && known.size > 0) throw new Error('La base PostgreSQL requiere migraciones pendientes.');
    for (const { version, sql, checksum } of known.values()) {
      await client.query(sql);
      await client.query('INSERT INTO gisrcorp.schema_migrations(version, checksum) VALUES ($1, $2)', [version, checksum]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (!apply && error.code === '42P01') {
      throw new Error('El esquema PostgreSQL de GISRCORP requiere inicialización.');
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function migratePostgres(databaseUrl) {
  const pool = await createPool(databaseUrl);
  try {
    await migrateSchema(pool, true);
  } finally {
    await pool.end();
  }
}

export async function createPostgresDatabase(databaseUrl, { migrate, poolMax }) {
  const pool = await createPool(databaseUrl,poolMax);
  try {
    await migrateSchema(pool, migrate);
  } catch (error) {
    await pool.end();
    throw error;
  }
  const context = new AsyncLocalStorage();
  const scopedClient = () => context.getStore()?.client;
  const query = (sql, params) => (scopedClient() ?? pool).query(sql, params);
  return {
    dialect: 'postgres',
    get isTransaction() { return scopedClient() !== undefined; },
    prepare(sql) {
      const text = postgresSQL(sql);
      return {
        async all(...params) { return (await query(text, params)).rows; },
        async get(...params) { return (await query(text, params)).rows[0]; },
        async run(...params) { return { changes: (await query(text, params)).rowCount }; },
      };
    },
    exec: (sql) => query(sql),
    async transaction(callback) {
      const client = await pool.connect();
      const scope = { client };
      let failedConnection = false;
      try {
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        // Preserve cross-transaction queue limits and financial rules while SQLite and PostgreSQL share services.
        await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [writerLock]);
        const result = await context.run(scope, callback);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => { failedConnection = true; });
        throw error;
      } finally {
        scope.client = undefined;
        client.release(failedConnection);
      }
    },
    close: () => pool.end(),
  };
}
