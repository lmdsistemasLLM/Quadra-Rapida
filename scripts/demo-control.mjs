// Liga, desliga e mostra a situação da demonstração (porta 3100) sem depender de um terminal aberto.
// Uso: node scripts/demo-control.mjs start|stop|status
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const port=Number(process.env.PREVIEW_PORT||3100),dir=process.env.PREVIEW_DATA_DIR||join(tmpdir(),'quadra-rapida-preview');
const pidFile=join(dir,'demo-supervisor.pid'),log=join(dir,'demo.log'),url=`http://127.0.0.1:${port}`;
const alive=async()=>{try{return (await fetch(url+'/api/session',{signal:AbortSignal.timeout(3000)})).ok;}catch{return false;}};
const pid=()=>{try{const value=Number(readFileSync(pidFile,'utf8'));return value>0?value:null;}catch{return null;}};
const running=value=>{if(!value)return false;try{process.kill(value,0);return true;}catch{return false;}};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function start(){
 if(await alive()){console.log(`A demonstração já está no ar: ${url}`);return;}
 const supervisor=join(root,'scripts','demo-supervisor.mjs');
 if(process.platform==='win32'){
  // Processo criado pelo Windows (WMI), fora da árvore do terminal: fechar o aplicativo ou o terminal não o encerra.
  const quote=v=>v.replace(/'/g,"''");
  const command=`$s=New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ShowWindow=[uint16]0};$r=Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine='"${quote(process.execPath)}" "${quote(supervisor)}"';CurrentDirectory='${quote(root)}';ProcessStartupInformation=$s};exit $r.ReturnValue`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',windowsHide:true});
  if(result.status!==0)throw new Error('O Windows não conseguiu iniciar a demonstração. '+(result.stderr||result.stdout||''));
 }else spawn(process.execPath,[supervisor],{cwd:root,detached:true,stdio:'ignore'}).unref();
 for(let i=0;i<40;i++){if(await alive()){console.log(`Demonstração no ar: ${url}\nRegistro: ${log}`);return;}await wait(500);}
 throw new Error('A demonstração não respondeu em 20 segundos. Veja o registro: '+log);
}
async function stop(){
 const value=pid();
 if(running(value)){if(process.platform==='win32')spawnSync('taskkill',['/PID',String(value),'/T','/F'],{windowsHide:true});else process.kill(value,'SIGTERM');}
 rmSync(pidFile,{force:true});
 for(let i=0;i<10&&await alive();i++)await wait(500);
 console.log(await alive()?`Algo ainda responde em ${url} (talvez iniciado de outra forma, por um terminal).`:'Demonstração parada.');
}
async function status(){
 const up=await alive(),value=pid();
 console.log(up?`No ar: ${url}`:'Fora do ar.');
 console.log(running(value)?`Supervisor ativo (pid ${value}); reinicia sozinho se cair.`:'Supervisor não está rodando.');
 if(existsSync(log))console.log('Últimas linhas do registro:\n'+readFileSync(log,'utf8').trim().split('\n').slice(-8).join('\n'));
}
const action=process.argv[2]||'status';
try{await ({start,stop,status}[action]||(()=>{throw new Error('Use: start, stop ou status');}))();}
catch(error){console.error(error.message);process.exitCode=1;}
