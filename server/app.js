import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import { transaction } from './db.js';
import { digest, hashPassword, verifyPassword } from './auth.js';
import { clientSchema, providerSchema, domainSchema, paymentSchema, renewalSchema, loginSchema, passwordSchema, uuid, summarize, alertsFor, csv, today } from './rules.js';
const __dirname=path.dirname(fileURLToPath(import.meta.url));
const configs={clients:{schema:clientSchema,cols:['name','email','phone','notes']},providers:{schema:providerSchema,cols:['name','website','notes']},domains:{schema:domainSchema,cols:['name','client_id','provider_id','registered_on','expires_on','renewal_cost_cents','charge_cents','charge_cycle','auto_renew','status','observed_panels','needs_review','notes']},payments:{schema:paymentSchema,cols:['domain_id','kind','amount_cents','due_on','paid_on','description','notes']}};
function fail(status,message){const e=new Error(message);e.status=status;throw e;}
export async function audit(c,user,type,id,action,before,after) {
 await c.query('INSERT INTO audit_events(id,workspace_id,actor_id,entity_type,entity_id,action,before_data,after_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[randomUUID(),user.workspace_id,user.id,type,id,action,before?JSON.stringify(before):null,after?JSON.stringify(after):null]);
}
export async function domainRows(pool,wid){return (await pool.query('SELECT d.*, c.name AS client_name,p.name AS provider_name FROM domains d LEFT JOIN clients c ON c.id=d.client_id AND c.workspace_id=d.workspace_id LEFT JOIN providers p ON p.id=d.provider_id AND p.workspace_id=d.workspace_id WHERE d.workspace_id=$1 ORDER BY d.expires_on NULLS LAST,d.name',[wid])).rows;}
export async function paymentRows(pool,wid){return (await pool.query('SELECT p.*,d.name AS domain_name FROM payments p JOIN domains d ON d.id=p.domain_id AND d.workspace_id=p.workspace_id WHERE p.workspace_id=$1 ORDER BY p.due_on DESC,p.created_at DESC',[wid])).rows;}
export function createApp(pool, { origin=process.env.APP_ORIGIN||'http://localhost:5173', production=process.env.NODE_ENV==='production', trustProxy=process.env.TRUST_PROXY==='1' }={}) {
 const app=express();
 app.disable('x-powered-by'); app.set('trust proxy',trustProxy?1:false);
 app.use(helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'"],imgSrc:["'self'",'data:'],connectSrc:["'self'"],fontSrc:["'self'"],objectSrc:["'none'"],frameAncestors:["'none'"],upgradeInsecureRequests:production?[]:null}}}));
 app.use(express.json({limit:'256kb'}));app.use(cookieParser());
 const cookie={httpOnly:true,secure:production,sameSite:'strict',path:'/'};
 app.get('/api/health',async(req,res)=>{await pool.query('SELECT 1');res.json({status:'ok'});});
 app.use('/api',(req,res,next)=>{res.set('Cache-Control','no-store');next();});
 app.use('/api',rateLimit({windowMs:60000,limit:600,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Muitas solicitações. Aguarde um minuto.'}}));
 app.use('/api',(req,res,next)=>{if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.get('origin')!==origin)return res.status(403).json({error:'Origem não autorizada.'});next();});
 const loginLimiter=rateLimit({windowMs:15*60000,limit:20,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Muitas tentativas. Aguarde 15 minutos.'}});
 // Constant-cost verification for unknown accounts reduces account discovery by timing.
 let dummyHashPromise;
 app.post('/api/auth/login',loginLimiter,async(req,res)=>{
  const data=loginSchema.parse(req.body);
  const user=(await pool.query('SELECT * FROM users WHERE email=$1',[data.email])).rows[0];
  dummyHashPromise ||= hashPassword(randomBytes(32).toString('hex'));
  const valid=await verifyPassword(data.password,user?.password_hash||await dummyHashPromise);
  if(!user||!valid||user.locked_until&&new Date(user.locked_until)>new Date()){
   if(user)await pool.query("UPDATE users SET failed_attempts=failed_attempts+1,locked_until=CASE WHEN failed_attempts+1>=5 THEN now()+interval '15 minutes' ELSE locked_until END WHERE id=$1",[user.id]);
   return res.status(401).json({error:'E-mail ou senha inválidos. Se necessário, aguarde 15 minutos.'});
  }
  await pool.query('UPDATE users SET failed_attempts=0,locked_until=NULL WHERE id=$1',[user.id]);
  const token=randomBytes(32).toString('base64url'),csrf=randomBytes(32).toString('base64url');
  await pool.query('DELETE FROM sessions WHERE expires_at<now()');
  await pool.query("INSERT INTO sessions(token_hash,user_id,csrf_token,expires_at) VALUES($1,$2,$3,now()+interval '7 days')",[digest(token),user.id,csrf]);
  res.cookie('cria_session',token,{...cookie,maxAge:7*86400000});res.json({csrf_token:csrf});
 });
 app.use('/api',async(req,res,next)=>{
  const token=req.cookies.cria_session;if(!token)return res.status(401).json({error:'Entre para continuar.'});
  const r=await pool.query('SELECT u.id,u.workspace_id,u.email,u.name,w.name AS workspace_name,s.csrf_token FROM sessions s JOIN users u ON u.id=s.user_id JOIN workspaces w ON w.id=u.workspace_id WHERE s.token_hash=$1 AND s.expires_at>now()',[digest(token)]);
  if(!r.rowCount)return res.status(401).json({error:'Sessão expirada. Entre novamente.'});
  req.user=r.rows[0];req.sessionHash=digest(token);
  if(!['GET','HEAD'].includes(req.method)&&req.get('x-csrf-token')!==req.user.csrf_token)return res.status(403).json({error:'Token de segurança inválido. Atualize a página.'});
  next();
 });
 app.get('/api/auth/me',(req,res)=>res.json(req.user));
 app.post('/api/auth/logout',async(req,res)=>{await pool.query('DELETE FROM sessions WHERE token_hash=$1',[req.sessionHash]);res.clearCookie('cria_session',cookie);res.json({ok:true});});
 app.post('/api/auth/password',async(req,res)=>{
  const current=loginSchema.shape.password.parse(req.body.current_password);const next=passwordSchema.parse(req.body.new_password);
  const user=(await pool.query('SELECT password_hash FROM users WHERE id=$1',[req.user.id])).rows[0];
  if(!await verifyPassword(current,user.password_hash))return res.status(400).json({error:'Senha atual incorreta.'});
  const hash=await hashPassword(next);
  await transaction(pool,async c=>{await c.query('UPDATE users SET password_hash=$1 WHERE id=$2',[hash,req.user.id]);await c.query('DELETE FROM sessions WHERE user_id=$1',[req.user.id]);});
  res.clearCookie('cria_session',cookie);res.json({ok:true});
 });
 app.get('/api/overview',async(req,res)=>{
  const wid=req.user.workspace_id;
  const [domains,payments,clients,providers,history,renewals]=await Promise.all([
   domainRows(pool,wid),paymentRows(pool,wid),pool.query('SELECT * FROM clients WHERE workspace_id=$1 ORDER BY name',[wid]),pool.query('SELECT * FROM providers WHERE workspace_id=$1 ORDER BY name',[wid]),
   pool.query('SELECT a.*,u.name AS actor_name FROM audit_events a LEFT JOIN users u ON a.actor_id=u.id WHERE a.workspace_id=$1 ORDER BY a.created_at DESC LIMIT 300',[wid]),
   pool.query('SELECT r.*,d.name AS domain_name FROM renewals r JOIN domains d ON d.id=r.domain_id AND d.workspace_id=r.workspace_id WHERE r.workspace_id=$1 ORDER BY r.created_at DESC',[wid])]);
  res.json({domains,payments,clients:clients.rows,providers:providers.rows,history:history.rows,renewals:renewals.rows,summary:summarize(domains,payments),alerts:alertsFor(domains,payments),today:today()});
 });
 for(const [table,config] of Object.entries(configs)){
  app.get(`/api/${table}`,async(req,res)=>{
   const rows=table==='domains'?await domainRows(pool,req.user.workspace_id):table==='payments'?await paymentRows(pool,req.user.workspace_id):(await pool.query(`SELECT * FROM ${table} WHERE workspace_id=$1 ORDER BY created_at DESC`,[req.user.workspace_id])).rows;
   res.json(rows);
  });
  async function references(c,data,wid){
   for(const [field,target] of [['client_id','clients'],['provider_id','providers'],['domain_id','domains']])if(data[field]){
    const r=await c.query(`SELECT id FROM ${target} WHERE id=$1 AND workspace_id=$2`,[data[field],wid]);if(!r.rowCount)fail(400,'Referência inválida para este espaço.');
   }
  }
  app.post(`/api/${table}`,async(req,res)=>{
   const data=config.schema.parse(req.body);const id=randomUUID();
   const row=await transaction(pool,async c=>{
    await references(c,data,req.user.workspace_id);
    const vals=config.cols.map(k=>k==='observed_panels'?JSON.stringify(data[k]):data[k]);
    const r=await c.query(`INSERT INTO ${table}(id,workspace_id,${config.cols.join(',')}) VALUES(${Array.from({length:vals.length+2},(_,i)=>'$'+(i+1)).join(',')}) RETURNING *`,[id,req.user.workspace_id,...vals]);
    await audit(c,req.user,table,id,'create',null,r.rows[0]);return r.rows[0];
   });res.status(201).json(row);
  });
  app.put(`/api/${table}/:id`,async(req,res)=>{
   const id=uuid.parse(req.params.id),data=config.schema.parse(req.body);
   const row=await transaction(pool,async c=>{
    const old=(await c.query(`SELECT * FROM ${table} WHERE id=$1 AND workspace_id=$2 FOR UPDATE`,[id,req.user.workspace_id])).rows[0];if(!old)fail(404,'Registro não encontrado.');
    await references(c,data,req.user.workspace_id);
    const vals=config.cols.map(k=>k==='observed_panels'?JSON.stringify(data[k]):data[k]);
    const r=await c.query(`UPDATE ${table} SET ${config.cols.map((k,i)=>k+'=$'+(i+3)).join(',')},updated_at=now() WHERE id=$1 AND workspace_id=$2 RETURNING *`,[id,req.user.workspace_id,...vals]);
    await audit(c,req.user,table,id,'update',old,r.rows[0]);return r.rows[0];
   });res.json(row);
  });
  app.delete(`/api/${table}/:id`,async(req,res)=>{
   const id=uuid.parse(req.params.id);
   await transaction(pool,async c=>{
    const old=(await c.query(`SELECT * FROM ${table} WHERE id=$1 AND workspace_id=$2 FOR UPDATE`,[id,req.user.workspace_id])).rows[0];if(!old)fail(404,'Registro não encontrado.');
    await c.query(`DELETE FROM ${table} WHERE id=$1 AND workspace_id=$2`,[id,req.user.workspace_id]);await audit(c,req.user,table,id,'delete',old,null);
   });res.json({ok:true});
  });
 }
 app.post('/api/domains/:id/renew',async(req,res)=>{
  const id=uuid.parse(req.params.id),data=renewalSchema.parse(req.body);
  const r=await transaction(pool,async c=>{
   const d=(await c.query('SELECT * FROM domains WHERE id=$1 AND workspace_id=$2 FOR UPDATE',[id,req.user.workspace_id])).rows[0];if(!d)fail(404,'Domínio não encontrado.');
   if(d.expires_on&&data.new_expires_on<=d.expires_on)fail(400,'O novo vencimento deve ser posterior ao atual.');
   if(data.new_expires_on<=data.renewed_on)fail(400,'O vencimento deve ser posterior à renovação.');
   const rid=randomUUID();
   const row=(await c.query('INSERT INTO renewals(id,workspace_id,domain_id,previous_expires_on,new_expires_on,renewed_on,cost_cents,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[rid,req.user.workspace_id,id,d.expires_on,data.new_expires_on,data.renewed_on,data.cost_cents,data.notes])).rows[0];
   const updated=(await c.query('UPDATE domains SET expires_on=$1,renewal_cost_cents=COALESCE($2,renewal_cost_cents),status=\'active\',updated_at=now() WHERE id=$3 AND workspace_id=$4 RETURNING *',[data.new_expires_on,data.cost_cents,id,req.user.workspace_id])).rows[0];
   // A confirmed renewal records an actual paid expense, never a client charge.
   if(data.cost_cents>0){const pid=randomUUID();const p=(await c.query("INSERT INTO payments(id,workspace_id,domain_id,kind,amount_cents,due_on,paid_on,description) VALUES($1,$2,$3,'expense',$4,$5,$5,'Renovação de domínio') RETURNING *",[pid,req.user.workspace_id,id,data.cost_cents,data.renewed_on])).rows[0];await audit(c,req.user,'payments',pid,'create',null,p);}
   await audit(c,req.user,'domains',id,'renew',d,updated);await audit(c,req.user,'renewals',rid,'create',null,row);return row;
  });res.status(201).json(r);
 });
 app.get('/api/export/:type',async(req,res)=>{
  const wid=req.user.workspace_id;let rows,cols;
  if(req.params.type==='domains'){rows=await domainRows(pool,wid);cols=['name','client_name','provider_name','registered_on','expires_on','renewal_cost_cents','charge_cents','charge_cycle','auto_renew','status','observed_panels','needs_review','notes'];}
  else if(req.params.type==='payments'){rows=await paymentRows(pool,wid);cols=['domain_name','kind','amount_cents','due_on','paid_on','description','notes'];}
  else if(req.params.type==='history'){rows=(await pool.query('SELECT * FROM audit_events WHERE workspace_id=$1 ORDER BY created_at DESC',[wid])).rows;cols=['created_at','entity_type','entity_id','action','before_data','after_data'];}
  else return res.status(404).json({error:'Relatório não encontrado.'});
  res.set('Content-Type','text/csv; charset=utf-8');res.attachment(`${req.params.type}-${today()}.csv`);res.send(csv(rows,cols));
 });
 app.use('/api',(req,res)=>res.status(404).json({error:'Recurso não encontrado.'}));
 if(production){app.use(express.static(path.join(__dirname,'../dist')));app.get('/{*splat}',(req,res)=>res.sendFile(path.join(__dirname,'../dist/index.html')));}
 app.use((err,req,res,next)=>{
  if(err instanceof ZodError)return res.status(400).json({error:'Confira os campos informados.',details:err.issues.map(i=>({field:i.path.join('.'),message:i.message}))});
  if(err.code==='23505')return res.status(409).json({error:'Este registro já existe.'});
  if(err.code==='23503')return res.status(409).json({error:'Registro vinculado a outros dados. Remova os vínculos ou marque o domínio como inativo para preservar o histórico.'});
  if(err.type==='entity.parse.failed')return res.status(400).json({error:'JSON inválido.'});
  if(err.status)return res.status(err.status).json({error:err.message});
  console.error(JSON.stringify({event:'request_error',code:err.code||'internal',method:req.method}));
  res.status(500).json({error:'Não foi possível concluir. Tente novamente.'});
 });
 return app;
}
