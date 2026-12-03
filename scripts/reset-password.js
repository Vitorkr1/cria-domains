import { createPool, transaction } from '../server/db.js';
import { hashPassword } from '../server/auth.js';
import { prompt } from './cli.js';
const email=(await prompt('E-mail do usuário')).trim().toLowerCase();const password=await prompt('Nova senha (mínimo 12 caracteres)',true);
if(password!==await prompt('Confirme a senha',true))throw new Error('As senhas não coincidem.');
const hash=await hashPassword(password),pool=createPool();
try{await transaction(pool,async c=>{const r=await c.query('UPDATE users SET password_hash=$1,failed_attempts=0,locked_until=NULL WHERE email=$2 RETURNING id',[hash,email]);if(!r.rowCount)throw new Error('Usuário não encontrado.');await c.query('DELETE FROM sessions WHERE user_id=$1',[r.rows[0].id]);});console.log('Senha alterada. Sessões revogadas.');}finally{await pool.end();}
