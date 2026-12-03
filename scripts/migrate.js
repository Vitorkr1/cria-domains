import { createPool, transaction } from '../server/db.js';
import fs from 'node:fs/promises';
export async function migrate(pool) {
 await transaction(pool,async c=>{
  await c.query('SELECT pg_advisory_xact_lock(742019354)');
  await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (version int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const r=await c.query('SELECT version FROM schema_migrations WHERE version=1');
  if(!r.rowCount){await c.query(await fs.readFile(new URL('../server/schema.sql',import.meta.url),'utf8'));await c.query('INSERT INTO schema_migrations(version) VALUES(1)');}
 });
}
if(process.argv[1]===new URL(import.meta.url).pathname){const pool=createPool();try{await migrate(pool);console.log('Migrações aplicadas.');}finally{await pool.end();}}
