import 'dotenv/config';
import pg from 'pg';
import fs from 'node:fs';
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1082, v => v);
export function createPool(url = process.env.DATABASE_URL) {
 if (!url) throw new Error('Defina DATABASE_URL.');
 return new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 10000,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true, ...(process.env.DATABASE_CA_FILE ? { ca: fs.readFileSync(process.env.DATABASE_CA_FILE, 'utf8') } : {}) } : undefined });
}
export async function transaction(pool, fn) {
 const c = await pool.connect();
 try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
 catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}
