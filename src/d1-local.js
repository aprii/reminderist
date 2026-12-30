import { DatabaseSync } from 'node:sqlite';

function toSqliteValue(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

class LocalD1Statement {
  constructor(db, sql, params = []) {
    this._db = db;
    this._sql = sql;
    this._params = params;
  }

  bind(...params) {
    return new LocalD1Statement(this._db, this._sql, params.map(toSqliteValue));
  }

  _executeAll() {
    const stmt = this._db.prepare(this._sql);
    const rows = stmt.all(...this._params);
    // Convert null-prototype objects from node:sqlite to plain objects
    const results = rows.map((row) => ({ ...row }));
    return {
      results,
      success: true,
      meta: {
        changes: 0,
        last_row_id: 0,
      },
    };
  }

  _executeRun() {
    const stmt = this._db.prepare(this._sql);
    const info = stmt.run(...this._params);
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(info.changes ?? 0),
        last_row_id: Number(info.lastInsertRowid ?? 0),
      },
    };
  }

  async all() {
    return this._executeAll();
  }

  async first(colName) {
    const stmt = this._db.prepare(this._sql);
    const row = stmt.get(...this._params);
    if (!row) return null;
    if (colName !== undefined) {
      return row[colName] ?? null;
    }
    return { ...row };
  }

  async run() {
    return this._executeRun();
  }

  async raw() {
    const { results } = this._executeAll();
    return results.map((row) => Object.values(row));
  }
}

export class LocalD1Database {
  constructor(filename = ':memory:') {
    this._db = new DatabaseSync(filename);
    this._db.exec('PRAGMA foreign_keys = ON;');
    this._db.exec('PRAGMA journal_mode = WAL;');
  }

  prepare(sql) {
    return new LocalD1Statement(this._db, sql);
  }

  async batch(statements) {
    const results = [];
    this._db.exec('BEGIN IMMEDIATE');
    try {
      for (const stmt of statements) {
        const trimmed = stmt._sql.trim().toUpperCase();
        if (trimmed.startsWith('SELECT') || trimmed.startsWith('WITH') || trimmed.startsWith('PRAGMA')) {
          results.push(stmt._executeAll());
        } else {
          results.push(stmt._executeRun());
        }
      }
      this._db.exec('COMMIT');
      return results;
    } catch (err) {
      try {
        this._db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error if transaction already ended
      }
      throw err;
    }
  }

  async exec(sql) {
    this._db.exec(sql);
    return { count: 1, duration: 0 };
  }

  close() {
    this._db.close();
  }
}

export function createLocalD1(filename = ':memory:') {
  return new LocalD1Database(filename);
}
