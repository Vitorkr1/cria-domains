import { createPool } from '../server/db.js';
import { createUser } from '../server/auth.js';
import { prompt } from './cli.js';
const email=await prompt('E-mail');const name=await prompt('Nome');
const workspaceId=await prompt('ID de espaço existente (vazio para criar)');
const workspaceName=workspaceId?null:await prompt('Nome do espaço');
const password=await prompt('Senha (mínimo 12 caracteres)',true);
if(password!==await prompt('Confirme a senha',true))throw new Error('As senhas não coincidem.');
const pool=createPool();
try{const user=await createUser(pool,{email,name,password,workspaceName,workspaceId:workspaceId||null});console.log('Usuário criado. Workspace ID:',user.workspace_id);}finally{await pool.end();}
