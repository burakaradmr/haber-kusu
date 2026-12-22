// node:sqlite yerine sql.js: sunucunun sorguları tarayıcının belleğindeki gerçek SQLite'ta çalışır.
import initSqlJs, { type Database, type SqlValue } from "sql.js";
import wasm from "sql.js/dist/sql-wasm-browser.wasm?url";

const SQL = await initSqlJs({ locateFile: () => wasm });
type Row = Record<string, SqlValue>;

class StatementSync {
  constructor(private db: Database, private sql: string) {}
  private rows(params: SqlValue[], limit = Infinity): Row[] {
    const s = this.db.prepare(this.sql);
    try {
      s.bind(params);
      const rows: Row[] = [];
      while (rows.length < limit && s.step()) rows.push(s.getAsObject());
      return rows;
    } finally { s.free(); }
  }
  all(...params: SqlValue[]) { return this.rows(params); }
  get(...params: SqlValue[]) { return this.rows(params, 1)[0]; }
  run(...params: SqlValue[]) { this.rows(params); return { changes: this.db.getRowsModified(), lastInsertRowid: 0 }; }
}

export class DatabaseSync {
  private db = new SQL.Database();
  exec(sql: string) { this.db.run(sql); }
  prepare(sql: string) { return new StatementSync(this.db, sql); }
  close() { this.db.close(); }
}
