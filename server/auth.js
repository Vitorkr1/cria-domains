import { randomBytes, createHash, scrypt as rawScrypt, timingSafeEqual, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { passwordSchema } from './rules.js';
const scrypt=promisify(rawScrypt);
export const digest=token=>createHash('sha256').update(token).digest('hex');
export async function hashPassword(password) {
 passwordSchema.parse(password);
 const salt=randomBytes(16).toString('hex');
 const hash=await scrypt(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
 return `scrypt$${salt}$${hash.toString('hex')}`;
}
export async function verifyPassword(password, stored) {
 const [,salt,hex]=stored.split('$');
 const hash=await scrypt(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
 const target=Buffer.from(hex,'hex'); return hash.length===target.length&&timingSafeEqual(hash,target);
}
export async function createUser(pool,{email,name,password,workspaceName,workspaceId}) {
 const {clientSchema}=await import('./rules.js');
 const info=clientSchema.parse({name,email:email.trim().toLowerCase()});
 const hash=await hashPassword(password);
 const {transaction}=await import('./db.js');
 return transaction(pool,async c=>{
  const wid=workspaceId||randomUUID();
  if(!workspaceId) await c.query('INSERT INTO workspaces(id,name) VALUES($1,$2)',[wid,workspaceName||name]);
  const id=randomUUID();
  await c.query('INSERT INTO users(id,workspace_id,email,name,password_hash) VALUES($1,$2,$3,$4,$5)',[id,wid,info.email,info.name,hash]);
  return {id,workspace_id:wid};
 });
}
