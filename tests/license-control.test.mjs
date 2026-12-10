import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlatform} from '../platform.mjs';

const testPassword='Senha-Teste-2026',syncToken='token-de-sincronizacao-teste';
const SYNC='/api/internal/license-control/tenants/sync';
const profile={document:'11.222.333/0001-81',phone:'11988887777',cep:'01310100',street:'Rua A',number:'1',complement:'',district:'Centro',city:'São Paulo',state:'SP',courts:[{name:'Q1',sport:'Beach Tennis',floor:'Areia'}],hours:[{day:'Segunda',start:'07:00',end:'22:00'}],hourlyPrice:'100'};
const payload=(extra={})=>({tenant_id:'lc-empresa-1',company_id:'lc-empresa-1',empresa:'Arena Sol LTDA',nome_fantasia:'Arena Sol',cnpj:'11222333000181',produto:'Quadra Rápida',status:'active',validade:'2027-12-31T00:00:00.000Z',ativo:true,updated_at:'2026-12-08T12:00:00.000Z',group_id:null,group_name:null,...extra});

// Modo produção: a liberação manual não existe e o acesso vem só da licença.
async function fixture(t,{token=syncToken}={}){
 const directory=await mkdtemp(join(tmpdir(),'quadra-licenca-'));
 const smtpFactory=()=>({verify:async()=>true,sendMail:async()=>({messageId:'smtp-test'})});
 const server=await createPlatform({dataDirectory:directory,publicUrl:'https://arena.example',secureCookies:false,mode:'production',licenseSyncToken:token,smtpFactory,fetchImpl:async()=>{throw new Error('Sem chamadas externas neste teste');},cepLookup:async()=>({found:false})});
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 function client(){let cookie='',csrf='';return {async request(path,body,method=body?'POST':'GET'){const response=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',cookie,'X-CSRF-Token':csrf,origin},body:body?JSON.stringify(body):undefined});const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const data=await response.json();if(data?.csrf)csrf=data.csrf;return {status:response.status,data};}};}
 const sync=async(body,authorization='Bearer '+syncToken)=>{const response=await fetch(origin+SYNC,{method:'POST',headers:{'Content-Type':'application/json',...(authorization?{authorization}:{})},body:typeof body==='string'?body:JSON.stringify(body)});return {status:response.status,data:await response.json()};};
 const store=server.platform.store;
 server.platform.initializeAdmin({name:'Proprietário Teste',email:'admin@example.com',password:testPassword});
 const admin=client();assert.equal((await admin.request('/api/auth/login',{email:'admin@example.com',password:testPassword})).status,200);
 // Dono com e-mail já confirmado, para testar o acesso à gestão.
 const owner=client();assert.equal((await owner.request('/api/auth/register',{name:'Dona',company:'Arena Sol',slug:'arena-sol',email:'dona@example.com',password:testPassword,profile})).status,201);
 const tenant=store.bySlug('arena-sol');store.db.prepare('UPDATE accounts SET verified=1 WHERE id=?').run(tenant.owner_id);
 assert.equal((await owner.request('/api/auth/login',{email:'dona@example.com',password:testPassword})).status,200);
 const accessible=()=>!!store.accessible(store.tenant(tenant.id));
 return {server,store,admin,owner,tenant,sync,accessible};
}

test('sincronização recusa token ausente ou errado e fica desligada sem LICENSE_SYNC_TOKEN',async t=>{
 const f=await fixture(t);
 assert.equal((await f.sync(payload(),'')).status,401);
 assert.equal((await f.sync(payload(),'Bearer outro-token')).status,401);
 assert.equal((await f.sync(payload(),syncToken)).status,401,'sem o prefixo Bearer');
 assert.equal(f.store.licenses.list().length,0);
 const off=await fixture(t,{token:''});assert.equal((await off.sync(payload())).status,503);
});

test('arena nova fica bloqueada até chegar a licença ativa do CNPJ dela',async t=>{
 const f=await fixture(t);
 assert.equal(f.tenant.cnpj,'11222333000181');assert.equal(f.accessible(),false);
 const blocked=await f.owner.request('/app/arena-sol/api/bootstrap');assert.equal(blocked.status,403);assert.match(blocked.data.error,/licença/);
 const created=await f.sync(payload());assert.deepEqual(created,{status:200,data:{success:true,action:'created'}});
 assert.equal(f.accessible(),true);assert.equal((await f.owner.request('/app/arena-sol/api/bootstrap')).status,200);
 const companies=(await f.owner.request('/api/companies')).data.companies;assert.equal(companies[0].license.status,'active');assert.equal(companies[0].accessible,true);
});

test('mesmo aviso repetido é idempotente, campos extras são aceitos e status desconhecido segue o campo ativo',async t=>{
 const f=await fixture(t);
 assert.equal((await f.sync(payload())).data.action,'created');
 assert.deepEqual((await f.sync(payload())).data,{success:true,action:'updated'});
 assert.equal((await f.sync(payload({campo_novo:{qualquer:1},status:'algum_status_futuro',updated_at:'2026-12-08T13:00:00.000Z'}))).data.action,'updated');
 assert.equal(f.store.licenses.list().length,1);assert.equal(f.accessible(),true);
});

test('licença suspensa bloqueia e volta a liberar quando reativada; aviso fora de ordem é ignorado',async t=>{
 const f=await fixture(t);
 await f.sync(payload());assert.equal(f.accessible(),true);
 const suspended=await f.sync(payload({status:'suspended',ativo:false,updated_at:'2026-12-09T12:00:00.000Z'}));assert.deepEqual(suspended.data,{success:true,action:'disabled'});
 assert.equal(f.accessible(),false);assert.equal((await f.owner.request('/app/arena-sol/api/bootstrap')).status,403);
 const late=await f.sync(payload({updated_at:'2026-12-08T18:00:00.000Z'}));assert.equal(late.data.action,'ignored');assert.equal(f.accessible(),false,'aviso antigo não reativa');
 assert.equal((await f.sync(payload({status:'active',ativo:true,updated_at:'2026-12-10T12:00:00.000Z'}))).data.action,'updated');assert.equal(f.accessible(),true);
 for(const status of ['expired','revoked'])assert.equal((await f.sync(payload({status,ativo:false,updated_at:'2026-12-1'+(status==='expired'?'1':'2')+'T12:00:00.000Z'}))).data.action,'disabled');
 assert.equal(f.accessible(),false);
});

test('payload inválido responde 400 com os motivos e não grava nada',async t=>{
 const f=await fixture(t);
 const bad=await f.sync(payload({cnpj:'123',ativo:'sim',updated_at:'ontem',tenant_id:''}));assert.equal(bad.status,400);assert.equal(bad.data.success,false);assert.equal(bad.data.errors.length,4);
 assert.equal((await f.sync('{quebrado')).status,400);assert.equal((await f.sync([])).status,400);
 assert.equal(f.store.licenses.list().length,0);
});

test('licença de outro CNPJ não libera a arena; bloqueio manual vence a licença; liberação manual não existe em produção',async t=>{
 const f=await fixture(t);
 await f.sync(payload({tenant_id:'lc-outra',cnpj:'11444777000161'}));assert.equal(f.accessible(),false);
 await f.sync(payload());assert.equal(f.accessible(),true);
 assert.equal((await f.admin.request('/api/admin/tenants/'+f.tenant.id+'/access',{mode:'disabled'})).status,200);assert.equal(f.accessible(),false);
 const manual=await f.admin.request('/api/admin/tenants/'+f.tenant.id+'/access',{mode:'manual'});assert.equal(manual.status,400);assert.match(manual.data.error,/License Control/);
 assert.equal((await f.admin.request('/api/admin/tenants/'+f.tenant.id+'/access',{mode:'license'})).status,200);assert.equal(f.accessible(),true);
 for(const route of ['/api/subscriptions/checkout','/api/subscriptions/request'])assert.equal((await f.owner.request(route,{tenantId:f.tenant.id,planId:'start'})).status,404,'venda de planos desligada');
});

test('administrador corrige o CNPJ de uma arena, sem repetir CNPJ de outra',async t=>{
 const f=await fixture(t);
 await f.sync(payload({tenant_id:'lc-nova',cnpj:'11444777000161'}));assert.equal(f.accessible(),false);
 assert.equal((await f.admin.request('/api/admin/tenants/'+f.tenant.id+'/cnpj',{cnpj:'11.444.777/0001-61'})).data.cnpj,'11444777000161');assert.equal(f.accessible(),true);
 assert.equal((await f.admin.request('/api/admin/tenants/'+f.tenant.id+'/cnpj',{cnpj:'123'})).status,400);
 assert.equal((await f.admin.request('/api/admin/tenants/'+f.tenant.id+'/cnpj',{cnpj:'12.ABC.345/01DE-36'})).status,400);
 // Cliente com CPF: o administrador troca o documento e a licença do CPF passa a valer.
 await f.sync(payload({tenant_id:'lc-cpf',cnpj:'52998224725',tipo_documento:'cpf',empresa:'Maria da Silva',nome_fantasia:'Maria da Silva'}));
 assert.equal((await f.admin.request('/api/admin/tenants/'+f.tenant.id+'/cnpj',{cnpj:'529.982.247-25'})).data.cnpj,'52998224725');assert.equal(f.accessible(),true);
 assert.equal((await f.admin.request('/api/admin/tenants/'+f.tenant.id+'/cnpj',{cnpj:'11.444.777/0001-61'})).data.cnpj,'11444777000161');
 const overview=(await f.admin.request('/api/admin/overview')).data;assert.equal(overview.licenseSync.configured,true);assert.equal(overview.licenseSync.url,'https://arena.example'+SYNC);
 assert.equal(overview.licenses.length,2);assert.equal(overview.tenants[0].license.ativo,true);assert.ok(!JSON.stringify(overview).includes(syncToken),'token nunca vai para o navegador');
 assert.equal((await f.owner.request('/api/admin/overview')).status,403);
});

test('revenda: vem na licença, a arena fica ligada a ela e a conta da revenda vê só as arenas dela',async t=>{
 const f=await fixture(t);
 assert.equal((await f.sync(payload({revenda:{id:'REV-01',nome:'Revenda Norte'}}))).status,200);
 // Outra licença de outra revenda, sem arena.
 assert.equal((await f.sync(payload({tenant_id:'lc-2',cnpj:'52998224725',tipo_documento:'cpf',revenda_id:'REV-02',revenda_nome:'Revenda Sul'}))).status,200);
 assert.equal((await f.sync(payload({tenant_id:'lc-3',cnpj:'11444777000161',revenda:{nome:'Sem id'}}))).status,400,'nome sem id é recusado');
 assert.equal((await f.sync(payload({tenant_id:'lc-4',cnpj:'11444777000161',revenda:{id:'com espaço'}}))).status,400);
 const overview=(await f.admin.request('/api/admin/overview')).data;
 const arena=overview.tenants.find(x=>x.id===f.tenant.id);assert.equal(arena.license.resellerId,'REV-01');assert.equal(arena.license.resellerName,'Revenda Norte');
 const norte=overview.resellers.find(r=>r.id==='REV-01');assert.equal(norte.arenas.length,1);assert.equal(norte.activeLicenses,1);
 assert.equal(overview.resellers.find(r=>r.id==='REV-02').arenas.length,0);
 // Conta da revenda: precisa existir; vê só as arenas da revenda dela.
 assert.equal((await f.admin.request('/api/admin/resellers/REV-01/members',{email:'ninguem@example.com'})).status,404);
 const reg=await f.admin.request('/api/admin/resellers/REV-01/members',{email:'dona@example.com'});assert.equal(reg.status,200,JSON.stringify(reg.data));
 const mine=await f.owner.request('/api/revenda/arenas');assert.equal(mine.status,200,JSON.stringify(mine.data));assert.equal(mine.data.reseller.name,'Revenda Norte');assert.deepEqual(mine.data.arenas.map(a=>a.id),[f.tenant.id]);
 assert.equal((await f.admin.request('/api/admin/resellers/REV-02/members',{email:'dona@example.com'})).status,409,'uma revenda por conta');
 assert.equal((await f.owner.request('/api/admin/overview')).status,403,'revenda não é administrador');
 const member=(await f.admin.request('/api/admin/overview')).data.resellers.find(r=>r.id==='REV-01').members[0];
 assert.equal((await f.admin.request('/api/admin/resellers/REV-01/members/'+member.account_id,undefined,'DELETE')).status,200);
 assert.equal((await f.owner.request('/api/revenda/arenas')).status,403);
 // Licença sem revenda volta a ser venda direta.
 assert.equal((await f.sync(payload({updated_at:'2026-12-09T12:00:00.000Z',revenda:null}))).status,200);
 assert.equal((await f.admin.request('/api/admin/overview')).data.tenants.find(x=>x.id===f.tenant.id).license.resellerId,null);
});
