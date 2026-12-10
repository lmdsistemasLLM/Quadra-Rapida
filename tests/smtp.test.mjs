import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlatform} from '../platform.mjs';

// A validação do SMTP explica o motivo da falha (sem expor a senha) e responde 422,
// porque proxies como a Cloudflare trocam respostas 502 pela própria página de erro.
test('validar SMTP mostra o motivo da falha sem expor a senha',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'quadra-smtp-'));let failure=null;
 const server=await createPlatform({dataDirectory:directory,mode:'test',smtpFactory:()=>({verify:async()=>{if(failure)throw failure;return true;},sendMail:async()=>{if(failure)throw failure;return {messageId:'x'};}})});
 t.after(async()=>{server.emit('close');await rm(directory,{recursive:true,force:true});});
 const {integrations}=server.platform.store;
 integrations.save('platform','smtp',{host:'smtp.gmail.com',port:587,user:'envio@example.com',password:'senha-secreta-smtp',from:'envio@example.com'});
 const cases=[
  [Object.assign(new Error('Invalid login: 535-5.7.8 Username and Password not accepted'),{code:'EAUTH',responseCode:535}),/recusou o usuário ou a senha.*senha de app/],
  [Object.assign(new Error('Connection timeout'),{code:'ETIMEDOUT'}),/Sem resposta de smtp\.gmail\.com:587.*bloqueada/],
  [Object.assign(new Error('connect ECONNREFUSED 1.2.3.4:587'),{code:'ESOCKET'}),/recusou a conexão/],
  [Object.assign(new Error('getaddrinfo ENOTFOUND smtp.gmail.com'),{code:'EDNS'}),/não foi encontrado/],
  [Object.assign(new Error('wrong version number'),{code:'ESOCKET'}),/TLS/],
 ];
 for(const [error,pattern] of cases){
  failure=error;
  await assert.rejects(integrations.verifySmtp(),e=>{assert.equal(e.status,422);assert.match(e.message,pattern);assert.ok(!e.message.includes('senha-secreta-smtp'));return true;});
 }
 failure=null;assert.deepEqual(await integrations.verifySmtp(),{ok:true});
 // Falha no envio da fila fica registrada para o administrador ver o motivo.
 failure=Object.assign(new Error('Invalid login'),{code:'EAUTH',responseCode:535});
 integrations.enqueue('dono@example.com','Confirme seu e-mail','link');await integrations.flush();
 const status=integrations.status('platform','smtp');assert.match(status.lastError.error,/recusou o usuário ou a senha/);assert.ok(!JSON.stringify(status).includes('senha-secreta-smtp'));
});
