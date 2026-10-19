// Mantém a demonstração (scripts/preview-demo.mjs) no ar: reinicia se o processo cair ou parar de responder.
// Normalmente é iniciado por scripts/demo-control.mjs start, fora do terminal do editor/aplicativo.
import {spawn} from 'node:child_process';
import {appendFileSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const port=Number(process.env.PREVIEW_PORT||3100),dir=process.env.PREVIEW_DATA_DIR||join(tmpdir(),'quadra-rapida-preview');
const log=join(dir,'demo.log'),pidFile=join(dir,'demo-supervisor.pid');
mkdirSync(dir,{recursive:true});
const write=text=>{try{appendFileSync(log,`[${new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}] ${text}\n`);}catch{}};
writeFileSync(pidFile,String(process.pid));

let child=null,stopping=false,failures=0,restarts=0,lastStart=0;
function start(){
 lastStart=Date.now();
 child=spawn(process.execPath,[join(root,'scripts','preview-demo.mjs')],{cwd:root,env:process.env,stdio:['ignore','pipe','pipe'],windowsHide:true});
 write(`demonstração iniciada (pid ${child.pid})`);
 child.stdout.on('data',chunk=>{try{appendFileSync(log,chunk);}catch{}});
 child.stderr.on('data',chunk=>{try{appendFileSync(log,chunk);}catch{}});
 child.on('exit',(code,signal)=>{
  write(`demonstração encerrou (código ${code}, sinal ${signal||'nenhum'})`);child=null;
  if(stopping)return;
  // Espera crescente se cair logo após iniciar (evita reiniciar sem parar em caso de erro de configuração).
  const quick=Date.now()-lastStart<15000;restarts=quick?restarts+1:0;
  const wait=Math.min(60000,2000*2**Math.min(restarts,5));write(`reiniciando em ${Math.round(wait/1000)}s`);setTimeout(()=>{if(!stopping&&!child)start();},wait);
 });
}
// Verificação de saúde: três falhas seguidas derrubam o processo para o supervisor subir outro.
setInterval(async()=>{
 if(!child||Date.now()-lastStart<20000)return;
 try{const r=await fetch(`http://127.0.0.1:${port}/api/session`,{signal:AbortSignal.timeout(5000)});if(!r.ok)throw new Error('status '+r.status);failures=0;}
 catch(error){failures++;write(`sem resposta (${failures}/3): ${error.message}`);if(failures>=3){failures=0;write('reiniciando por falta de resposta');child?.kill();}}
},30000).unref?.();
const shutdown=()=>{stopping=true;write('supervisor encerrado');try{rmSync(pidFile,{force:true});}catch{}if(child)child.kill();setTimeout(()=>process.exit(0),1500);};
for(const signal of ['SIGINT','SIGTERM','SIGBREAK'])process.on(signal,shutdown);
process.on('uncaughtException',error=>write('erro no supervisor: '+(error?.stack||error)));
write('supervisor iniciado');start();
