import { chmodSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createPostgresDatabase, migratePostgres } from './postgres/database.mjs';

export { migratePostgres };

export function openDatabase(dataDir) {
  const directory = resolve(dataDir);
  const filename = resolve(directory, 'gisrcorp.sqlite');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  chmodSync(filename, 0o600);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  return db;
}

export function transaction(db, callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

export function adaptSqlite(raw) {
  const context = new AsyncLocalStorage();
  let pending = Promise.resolve();
  function enqueue(callback) {
    const result = pending.then(callback);
    pending = result.catch(() => {});
    return result;
  }
  const inside = () => context.getStore()?.active === true;
  const dispatch = (callback) => inside() ? Promise.resolve().then(callback) : enqueue(callback);
  return {
    dialect: 'sqlite',
    get isTransaction() { return inside(); },
    prepare(sql) {
      const statement = raw.prepare(sql);
      return {
        all: (...params) => dispatch(() => statement.all(...params)),
        get: (...params) => dispatch(() => statement.get(...params)),
        run: (...params) => dispatch(() => statement.run(...params)),
      };
    },
    exec: (sql) => dispatch(() => raw.exec(sql)),
    transaction(callback) {
      return enqueue(async () => {
        raw.exec('BEGIN IMMEDIATE');
        const scope = { active: true };
        try {
          const result = await context.run(scope, callback);
          raw.exec('COMMIT');
          return result;
        } catch (error) {
          if (raw.isTransaction) raw.exec('ROLLBACK');
          throw error;
        } finally {
          scope.active = false;
        }
      });
    },
    close: () => enqueue(() => raw.close()),
  };
}

export function appTransaction(db, callback) {
  if (db.isTransaction) throw new Error('Las transacciones de la aplicación no admiten anidamiento.');
  return db.transaction(callback);
}

export async function openAppDatabase(dataDir, {
  databaseUrl = process.env.DATABASE_URL,
  migrate = process.env.DATABASE_APPLY_MIGRATIONS !== 'false',
  poolMax = process.env.DATABASE_POOL_MAX,
} = {}) {
  if (databaseUrl) return createPostgresDatabase(databaseUrl, { migrate, poolMax });
  return adaptSqlite(openDatabase(dataDir));
}
