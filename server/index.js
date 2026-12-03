import { createPool } from './db.js';
import { createApp } from './app.js';
import { migrate } from '../scripts/migrate.js';
if(process.env.NODE_ENV==='production'&&!/^https:\/\//.test(process.env.APP_ORIGIN||''))throw new Error('APP_ORIGIN deve ser a URL HTTPS pública, sem barra final.');
const pool=createPool();
await migrate(pool);
const server=createApp(pool).listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('Cria Domains iniciado.'));
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>{server.close(async()=>{await pool.end();process.exit(0);});setTimeout(()=>process.exit(1),10000).unref();});
