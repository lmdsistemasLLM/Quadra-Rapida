import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlatform} from '../platform.mjs';

// A validação do SMTP explica o motivo da falha (sem expor a senha) e responde 422,
// porque proxies como a Cloudflare trocam respostas 502 pela própria página de erro.
test('validar SMTP mostra o motivo da falha sem expor a senha',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'quadra-smtp-'));let failure=null;const sent=[];
 const server=await createPlatform({dataDirectory:directory,mode:'test',publicUrl:'https://quadra.example.com',smtpFactory:()=>({verify:async()=>{if(failure)throw failure;return true;},sendMail:async m=>{if(failure)throw failure;sent.push(m);return {messageId:'x'};}})});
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
 // E-mail que esgotou as tentativas volta a ser enviado ao corrigir o SMTP ou ao processar a fila.
 const {db}=server.platform.store;db.prepare("UPDATE mail_outbox SET attempts=5,last_attempt=? WHERE status='retry'").run(new Date().toISOString());
 failure=null;await integrations.flush();assert.equal(db.prepare("SELECT count(*) AS n FROM mail_outbox WHERE status='sent'").get().n,0,'sem reenvio automático depois de 5 tentativas');
 await integrations.flush({force:true});assert.equal(db.prepare("SELECT count(*) AS n FROM mail_outbox WHERE status='sent'").get().n,1,'Processar fila reenvia');
 failure=new Error('x');integrations.enqueue('outro@example.com','Confirme','link');await integrations.flush();db.prepare("UPDATE mail_outbox SET attempts=5 WHERE status='retry'").run();
 failure=null;integrations.save('platform','smtp',{host:'smtp.gmail.com',port:587,user:'envio@example.com',from:'envio@example.com'});await integrations.flush();
 assert.equal(db.prepare("SELECT count(*) AS n FROM mail_outbox WHERE status='sent'").get().n,2,'salvar o SMTP devolve os e-mails parados para a fila');
 // Cadastro real gera e-mail com HTML, versão texto e o nome Quadra Rápida como remetente.
 sent.length=0;const {store}=server.platform;
 db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?,?,0,0,1,?)').run('conta-teste','platform','','Maria Souza','maria@example.com','x',new Date().toISOString());
 store.queueToken(store.accountById('conta-teste'),'verify');await integrations.flush({force:true});
 assert.equal(sent.length,1);assert.deepEqual(sent[0].from,{name:'Quadra Rápida',address:'envio@example.com'});
 assert.match(sent[0].subject,/Confirme seu e-mail/);assert.match(sent[0].html,/Olá, Maria!/);assert.ok(sent[0].html.includes('https://quadra.example.com/acesso?token='));assert.match(sent[0].text,/acesso\?token=/);
});
