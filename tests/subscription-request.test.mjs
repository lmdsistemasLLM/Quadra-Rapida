import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlatform} from '../platform.mjs';

const password='Senha-Teste-2026';
async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'quadra-plan-request-'));
 const server=await createPlatform({dataDirectory:directory,publicUrl:'https://arena.example',secureCookies:false,mode:'test',requireEmailVerification:false,
  fetchImpl:async()=>{throw new Error('Sem chamadas externas neste teste');},smtpFactory:()=>({verify:async()=>true,sendMail:async()=>({messageId:'x'})})});
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 const client=()=>{let cookie='',csrf='';return {async request(path,body,method=body?'POST':'GET'){const response=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',cookie,'X-CSRF-Token':csrf,origin},body:body?JSON.stringify(body):undefined});const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const data=await response.json();if(data?.csrf)csrf=data.csrf;return {status:response.status,data};}};};
 const {store}=server.platform;store.initializeAdmin({name:'Admin',email:'admin@example.com',password});
 const admin=client();assert.equal((await admin.request('/api/auth/login',{email:'admin@example.com',password})).status,200);
 for(const [id,courtLimit] of [['start',8],['premium',12],['web',1]]){const p=store.plans(false).find(x=>x.id===id);assert.equal((await admin.request('/api/admin/plans/'+id,{name:p.name,amountCents:p.amount_cents,periodMonths:12,courtLimit,description:'Plano',published:true},'PUT')).status,200);}
 const owner=client();
 assert.equal((await owner.request('/api/auth/register',{name:'Dona',company:'Arena Sol',slug:'arena-sol',email:'dona@example.com',password,profile:{document:'52998224725',phone:'11988887777',cep:'01310100',street:'Rua A',number:'1',complement:'',district:'Centro',city:'São Paulo',state:'SP',courts:[{name:'Q1',sport:'Beach Tennis',floor:'Areia'},{name:'Q2',sport:'Beach Tennis',floor:'Areia'}],hours:[{day:'Segunda',start:'08:00',end:'22:00'}],hourlyPrice:'100',planId:''}})).status,201);
 assert.equal((await owner.request('/api/auth/login',{email:'dona@example.com',password})).status,200);
 return {server,store,admin,owner,tenant:store.bySlug('arena-sol')};
}

test('sem Mercado Pago, o dono solicita o plano e o administrador confirma o pagamento manual uma única vez',async t=>{
 const f=await fixture(t);
 const data=(await f.owner.request('/api/subscriptions')).data;assert.equal(data.paymentReady,false);assert.equal(!!f.store.accessible(f.tenant),false);
 assert.equal((await f.owner.request('/api/subscriptions/checkout',{tenantId:f.tenant.id,planId:'start'})).status,409);
 const first=await f.owner.request('/api/subscriptions/request',{tenantId:f.tenant.id,planId:'start'});assert.equal(first.status,201);assert.equal(first.data.status,'requested');
 const changed=await f.owner.request('/api/subscriptions/request',{tenantId:f.tenant.id,planId:'premium'});assert.equal(changed.data.id,first.data.id,'troca de plano reaproveita a solicitação aberta');
 assert.equal(JSON.parse(f.store.db.prepare('SELECT plan_snapshot FROM subscription_charges WHERE id=?').get(first.data.id).plan_snapshot).id,'premium');
 assert.equal((await f.owner.request('/api/admin/charges/'+first.data.id+'/confirm',{})).status,403,'dono não confirma o próprio pagamento');
 const overview=(await f.admin.request('/api/admin/overview')).data;assert.equal(overview.charges.find(c=>c.id===first.data.id).status,'requested');
 assert.equal((await f.admin.request('/api/admin/charges/'+first.data.id+'/confirm',{note:'Pix recebido'})).status,200);
 assert.equal((await f.admin.request('/api/admin/charges/'+first.data.id+'/confirm',{})).status,409,'não confirma duas vezes');
 const after=(await f.admin.request('/api/admin/overview')).data,row=after.charges.find(c=>c.id===first.data.id),tenant=after.tenants.find(x=>x.id===f.tenant.id);
 assert.equal(row.status,'manual_paid','sincronização não sobrescreve a confirmação manual');assert.ok(Date.parse(tenant.paid_until)>Date.now()+300*86400000);assert.equal(tenant.accessible,true);
 assert.equal((await f.admin.request('/api/admin/charges/'+first.data.id+'/cancel',{})).status,409,'pagamento confirmado não é cancelado como solicitação');
});

test('solicitação respeita o limite de quadras e pode ser cancelada pelo dono',async t=>{
 const f=await fixture(t);
 assert.equal((await f.owner.request('/api/subscriptions/request',{tenantId:f.tenant.id,planId:'web'})).status,409,'plano de 1 quadra não comporta 2');
 assert.equal((await f.owner.request('/api/subscriptions/request',{tenantId:f.tenant.id,planId:'inexistente'})).status,404);
 const request=await f.owner.request('/api/subscriptions/request',{tenantId:f.tenant.id,planId:'start'});
 assert.equal((await f.owner.request('/api/subscriptions/'+request.data.id+'/cancel',{})).status,200);
 assert.equal((await f.owner.request('/api/subscriptions/'+request.data.id+'/cancel',{})).status,409);
 assert.equal((await f.admin.request('/api/admin/charges/'+request.data.id+'/confirm',{})).status,409,'solicitação cancelada não pode ser confirmada');
 const other=await f.server.platform.store.db.prepare("SELECT count(*) AS total FROM subscription_charges WHERE status='requested'").get();assert.equal(other.total,0);
});

test('dono da arena não exclui nem desativa o próprio usuário',async t=>{
 const f=await fixture(t);
 assert.equal((await f.admin.request('/api/admin/tenants/'+f.tenant.id+'/access',{mode:'manual'})).status,200);
 const prefix='/app/arena-sol/api';
 const members=(await f.owner.request(prefix+'/records/usuarios')).data;const me=members.find(m=>m.email==='dona@example.com');assert.equal(me.owner,true);
 const removed=await f.owner.request(prefix+'/records/usuarios/'+me.id,undefined,'DELETE');assert.equal(removed.status,409);assert.match(removed.data.error,/próprio usuário/);
 const disabled=await f.owner.request(prefix+'/records/usuarios/'+me.id,{role:'Consulta',active:false},'PUT');assert.equal(disabled.status,409);
 assert.equal(f.store.listMembers(f.tenant).find(m=>m.id===me.id).active,1);
});
