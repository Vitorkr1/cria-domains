import readline from 'node:readline/promises';
import { Writable } from 'node:stream';
export async function prompt(label,secret=false){
 let muted=false;
 const output=secret?new Writable({write(chunk,enc,cb){if(!muted)process.stdout.write(chunk);cb();}}):process.stdout;
 const rl=readline.createInterface({input:process.stdin,output,terminal:process.stdin.isTTY});
 if(secret&&!process.stdin.isTTY){rl.close();throw new Error('A senha precisa ser digitada em um terminal interativo.');}
 process.stdout.write(label+': ');muted=secret;
 try{return await rl.question('');}finally{rl.close();if(secret)process.stdout.write('\n');}
}
