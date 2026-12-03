import fs from 'node:fs/promises';
import { createHash,randomUUID } from 'node:crypto';
import { createPool,transaction } from '../server/db.js';
import { importSchema,uuid } from '../server/rules.js';
import { audit } from '../server/app.js';
export async function importData(pool,workspaceId,input,{dryRun=false}={}){
 uuid.parse(workspaceId);const data=importSchema.parse(input);
 if(new Set(data.domains.map(d=>d.data.name)).size!==data.domains.length)throw new Error('O arquivo contém domínios duplicados.');
 const checksum=createHash('sha256').update(JSON.stringify(data)).digest('hex');
 return transaction(pool,async c=>{
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[workspaceId+data.import_key]);
  if(!(await c.query('SELECT id FROM workspaces WHERE id=$1',[workspaceId])).rowCount)throw new Error('Espaço não encontrado.');
  const prior=(await c.query('SELECT checksum FROM imports WHERE workspace_id=$1 AND import_key=$2',[workspaceId,data.import_key])).rows[0];
  if(prior){if(prior.checksum!==checksum)throw new Error('Importação já realizada com conteúdo diferente. Nenhum registro foi sobrescrito.');return {already_imported:true,count:0};}
  const providers=new Map();
  for(const p of data.providers){
   let id=(await c.query('SELECT id FROM providers WHERE workspace_id=$1 AND name=$2',[workspaceId,p.name])).rows[0]?.id;
   if(!id){id=randomUUID();if(!dryRun)await c.query('INSERT INTO providers(id,workspace_id,name,website,notes) VALUES($1,$2,$3,$4,$5)',[id,workspaceId,p.name,p.website,p.notes]);}
   providers.set(p.name,id);
  }
  for(const item of data.domains){
   const d=item.data;
   if(d.client_id||d.provider_id)throw new Error('O seed privado não aceita IDs de clientes/provedores. Use provider_name.');
   if(item.provider_name&&!providers.has(item.provider_name))throw new Error('Provedor ausente no arquivo.');
   if((await c.query('SELECT id FROM domains WHERE workspace_id=$1 AND name=$2',[workspaceId,d.name])).rowCount)throw new Error('Um domínio do arquivo já existe. Importação cancelada integralmente.');
   if(!dryRun){
    const id=randomUUID();const row=(await c.query('INSERT INTO domains(id,workspace_id,name,provider_id,registered_on,expires_on,renewal_cost_cents,charge_cents,charge_cycle,auto_renew,status,observed_panels,needs_review,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *',[id,workspaceId,d.name,item.provider_name?providers.get(item.provider_name):null,d.registered_on,d.expires_on,d.renewal_cost_cents,d.charge_cents,d.charge_cycle,d.auto_renew,d.status,JSON.stringify(d.observed_panels),d.needs_review,d.notes])).rows[0];
    await audit(c,{workspace_id:workspaceId,id:null},'domains',id,'import',null,row);
   }
  }
  if(!dryRun)await c.query('INSERT INTO imports(workspace_id,import_key,checksum) VALUES($1,$2,$3)',[workspaceId,data.import_key,checksum]);
  return {dry_run:dryRun,count:data.domains.length,known_cost_cents:data.domains.reduce((s,d)=>s+(d.data.renewal_cost_cents??0),0),unknown_cost_count:data.domains.filter(d=>d.data.renewal_cost_cents===null).length};
 });
}
if(process.argv[1]===new URL(import.meta.url).pathname){
 const [file,wid,...flags]=process.argv.slice(2);if(!file||!wid)throw new Error('Uso: npm run data:import -- /caminho/seed.private.json WORKSPACE_ID [--dry-run]');
 const pool=createPool();try{console.log(JSON.stringify(await importData(pool,wid,JSON.parse(await fs.readFile(file,'utf8')),{dryRun:flags.includes('--dry-run')}),null,2));}finally{await pool.end();}
}
