import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlatform} from '../platform.mjs';
import {clientIp} from '../platform-security.mjs';

const from=(remoteAddress,forwarded)=>({socket:{remoteAddress},headers:forwarded===undefined?{}:{'x-forwarded-for':forwarded}});

async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'quadra-rate-'));
 const server=await createPlatform({dataDirectory:directory,mode:'test',requireEmailVerification:false,fetchImpl:async()=>{throw new Error('offline');}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>server.close(r));await rm(directory,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 // Como em produção: o Caddy local repassa o endereço do jogador em X-Forwarded-For.
 return (path,body,ip)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',origin:base,...(ip?{'X-Forwarded-For':ip}:{})},body:JSON.stringify(body)});
}

test('endereço do visitante: atrás do Caddy vale o que ele informou; conexão direta não pode forjar',()=>{
 assert.equal(clientIp(from('127.0.0.1','203.0.113.7')),'203.0.113.7');
 assert.equal(clientIp(from('::ffff:127.0.0.1','203.0.113.7')),'203.0.113.7');
 assert.equal(clientIp(from('127.0.0.1','1.1.1.1, 203.0.113.7')),'203.0.113.7','só o último trecho foi escrito pelo Caddy');
 assert.equal(clientIp(from('198.51.100.9','203.0.113.7')),'198.51.100.9','fora do proxy local o cabeçalho é ignorado');
 assert.equal(clientIp(from('127.0.0.1','qualquer-coisa')),'127.0.0.1');
 assert.equal(clientIp(from('127.0.0.1')),'127.0.0.1');
 assert.equal(clientIp(from('::1','2001:db8:1:2:aaaa::1')),clientIp(from('::1','2001:db8:1:2:bbbb::9')),'a mesma rede IPv6 conta junto');
 assert.notEqual(clientIp(from('::1','2001:db8:1:2::1')),clientIp(from('::1','2001:db8:1:3::1')));
});

test('erros de senha de outras pessoas não bloqueiam quem digitou a senha certa',async t=>{
 const post=await fixture(t),senha='Senha-Correta-2026';
 assert.equal((await post('/api/auth/register',{name:'Dona',company:'Arena Limite',slug:'arena-limite',email:'dona@limite.local',password:senha,profile:{document:'11222333000181',phone:'11988887777',cep:'01310100',street:'Rua A',number:'1',district:'Centro',city:'São Paulo',state:'SP',courts:[{name:'Quadra 1',sport:'Beach Tennis',floor:'Areia',covered:false}],hours:['Segunda'].map(day=>({day,start:'07:00',end:'23:00'})),hourlyPrice:'100'}},'203.0.113.1')).status,201);
 for(let i=0;i<20;i++)assert.equal((await post('/api/auth/login',{email:`pessoa${i}@limite.local`,password:'errada-errada'},'198.51.100.'+(i+1))).status,401);
 assert.equal((await post('/api/auth/login',{email:'dona@limite.local',password:senha},'203.0.113.1')).status,200);
 // Wi-Fi da arena: várias pessoas no mesmo endereço, cada uma com sua conta.
 for(let i=0;i<20;i++)assert.equal((await post('/api/auth/login',{email:`wifi${i}@limite.local`,password:'errada-errada'},'203.0.113.50')).status,401);
 assert.equal((await post('/api/auth/login',{email:'dona@limite.local',password:senha},'203.0.113.50')).status,200);
});

test('continua bloqueando insistência na mesma conta e varredura a partir do mesmo endereço',async t=>{
 const post=await fixture(t);
 for(let i=0;i<15;i++)assert.equal((await post('/api/auth/login',{email:'alvo@limite.local',password:'errada-errada'},'198.51.100.'+(i+1))).status,401);
 assert.equal((await post('/api/auth/login',{email:'alvo@limite.local',password:'errada-errada'},'198.51.100.200')).status,429,'mesma conta, mesmo trocando de endereço');
 for(let i=0;i<60;i++)assert.equal((await post('/api/auth/login',{email:`v${i}@limite.local`,password:'errada-errada'},'203.0.113.9')).status,401);
 assert.equal((await post('/api/auth/login',{email:'v60@limite.local',password:'errada-errada'},'203.0.113.9')).status,429,'muitas contas do mesmo endereço');
});
