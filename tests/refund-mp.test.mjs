// Devolução pelo Mercado Pago com dados fictícios: fetch simulado, banco temporário, nenhuma chamada real.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createPlatform} from '../platform.mjs';
import {cpfFor} from './cpf-teste.mjs';

const password='Senha-Teste-2026';
const day=offset=>{const d=new Date();d.setDate(d.getDate()+offset);return d.toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});};
const profile={document:'11222333000181',phone:'11988887777',cep:'01310100',street:'Rua A',number:'1',complement:'',district:'Centro',city:'são paulo',state:'SP',courts:[{name:'Q1',sport:'Beach Tennis',floor:'Areia'}],hours:['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map(day=>({day,start:'06:00',end:'23:00'})),hourlyPrice:'100'};

async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'quadra-refund-'));
 // Mercado Pago simulado: um pagamento aprovado de R$ 100,00 no cartão final 1234.
 const mp={mode:'ok',down:false,keys:[],payment:null};
 const fetchImpl=async(url,options={})=>{
  const u=new URL(url);if(u.hostname!=='api.mercadopago.com')throw new Error('offline');
  if(mp.down)throw new Error('sem conexão');
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
  const refundMatch=u.pathname.match(/^\/v1\/payments\/(\d+)\/refunds$/);
  if(refundMatch&&options.method==='POST'){
   const key=options.headers['X-Idempotency-Key'];mp.keys.push(key);
   if(mp.mode==='fail')throw new Error('caiu antes de chegar');
   if(mp.mode==='reject')return reply({message:'insufficient balance',cause:[{code:2063}]},400);
   let refund=mp.payment.refunds.find(r=>r.key===key);
   if(!refund){const amount=JSON.parse(options.body).amount;refund={id:7000+mp.payment.refunds.length,amount,status:'approved',date_created:new Date().toISOString(),key};mp.payment.refunds.push(refund);mp.payment.transaction_amount_refunded=Math.round((mp.payment.transaction_amount_refunded+amount)*100)/100;}
   if(mp.mode==='drop')throw new Error('caiu na volta');
   return reply(refund);
  }
  const payMatch=u.pathname.match(/^\/v1\/payments\/(\d+)$/);
  if(payMatch)return reply({...mp.payment,refunds:mp.payment.refunds.map(({key,...r})=>r)});
  return reply({},404);
 };
 const server=await createPlatform({dataDirectory:directory,publicUrl:'https://arena.example',secureCookies:false,mode:'test',requireEmailVerification:false,fetchImpl,smtpFactory:()=>({verify:async()=>true,sendMail:async()=>({messageId:'x'})})});
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 const client=()=>{let cookie='',csrf='';return {async request(path,body,method=body?'POST':'GET'){const response=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',cookie,'X-CSRF-Token':csrf,origin},body:body?JSON.stringify(body):undefined});const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const data=await response.json();if(data?.csrf)csrf=data.csrf;return {status:response.status,data};}};};
 const {store,mpRefunds}=server.platform;store.initializeAdmin({name:'Admin',email:'admin@example.com',password});
 const admin=client();await admin.request('/api/auth/login',{email:'admin@example.com',password});
 const owner=client();assert.equal((await owner.request('/api/auth/register',{name:'Dona',company:'Arena Sol',slug:'arena-sol',email:'dona@example.com',password,profile})).status,201);
 const tenant=store.bySlug('arena-sol');await admin.request('/api/admin/tenants/'+tenant.id+'/access',{mode:'manual'});await owner.request('/api/auth/login',{email:'dona@example.com',password});
 const app='/app/arena-sol/api',portal='/reservar/arena-sol/api';
 assert.equal((await owner.request(app+'/integrations/mercadopago',{environment:'test',enabled:true,accessToken:'TEST-ficticio',webhookSecret:'assinatura-ficticia'},'PUT')).status,200);
 const current=(await owner.request(app+'/portal')).data;assert.equal((await owner.request(app+'/portal',{...current,published:true},'PUT')).status,200);
 const player=client();await player.request(portal+'/session');await player.request(portal+'/register',{name:'Jogador',email:'jogador@example.com',password,profile:{document:cpfFor('jogador@example.com'),phone:'11987654321'}});await player.request(portal+'/login',{email:'jogador@example.com',password});
 const engine=await server.platform.engine(tenant);
 // Reserva paga pelo Mercado Pago (cobrança e pagamento conciliado gravados como a conciliação faria) e cancelada com reembolso.
 const paidRefund=async(amountCents=10000)=>{
  const courts=(await player.request(portal+'/availability?date='+day(3))).data.courts,s=courts[0].slots.at(-1-mp.count);mp.count=(mp.count||0)+1;
  const booking=(await player.request(portal+'/bookings',{date:day(3),courtId:courts[0].id,start:s.start,tariffId:s.tariffId,idempotencyKey:randomUUID()})).data;
  const invoiceId=randomUUID(),paymentId=String(555000+mp.count),now=new Date().toISOString();
  engine.business.db.prepare("INSERT INTO invoices(id,source_module,source_id,billing_module,billing_id,description,amount_cents,currency,account_id,environment,merchant_id,status,preference_id,checkout_url,idempotency_key,created_at,updated_at,expires_at,created_by,provider) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(invoiceId,'agenda',booking.id,'agenda',booking.id,'Reserva',10000,'BRL','conta','test','123','paid','pref','https://www.mercadopago.com.br/x',randomUUID(),now,now,now,'teste','mercadopago');
  engine.business.db.prepare("INSERT INTO provider_payments VALUES(?,?,?,?,?,?,?,?,?,?)").run(paymentId,invoiceId,'approved',10000,0,0,'master',now,now,now);
  mp.payment={id:Number(paymentId),external_reference:invoiceId,collector_id:123,currency_id:'BRL',status:'approved',transaction_amount:100,transaction_amount_refunded:0,payment_type_id:'credit_card',payment_method_id:'master',card:{last_four_digits:'1234'},refunds:[]};
  const account=store.db.prepare("SELECT account_id FROM public_bookings WHERE booking_id=?").get(booking.id).account_id;
  const id=store.refunds.create({tenantId:tenant.id,bookingId:booking.id,accountId:account,amountCents,paidCents:10000,percent:amountCents/100,reason:'teste'});
  return {id,booking};
 };
 return {store,owner,player,app,engine,tenant,mp,mpRefunds,paidRefund};
}

test('Devolução pelo Mercado Pago: um clique devolve, confere na API, registra e lança no financeiro',async t=>{
 const f=await fixture(t);const {id}=await f.paidRefund(10000);
 const list=(await f.owner.request(f.app+'/refunds')).data;assert.equal(list[0].online.channel,'mercadopago');assert.ok(!('refund_key' in list[0])&&!('payment_id' in list[0]),'chave e pagamento ficam no servidor');
 const r=await f.owner.request(f.app+'/refunds/'+id+'/devolver',{});assert.equal(r.status,200,JSON.stringify(r.data));
 assert.equal(r.data.status,'reembolsado');assert.equal(r.data.provider_refund_id,'7000');assert.equal(r.data.method,'Cartão Master final 1234');assert.match(r.data.note,/devolução nº 7000/);
 assert.ok(f.engine.business.get('lancamentos','refund-'+id),'despesa no financeiro');
 assert.equal((await f.owner.request(f.app+'/refunds')).data[0].requestedByName,'Dona');
 assert.equal((await f.owner.request(f.app+'/refunds/'+id+'/devolver',{})).status,409,'não devolve duas vezes');
 assert.equal(f.mp.payment.refunds.length,1);
 assert.equal((await f.player.request(f.app+'/refunds/'+id+'/devolver',{})).status,401,'jogador não devolve');
});

test('Devolução pelo Mercado Pago: se a resposta se perde, a consulta termina sem duplicar',async t=>{
 const f=await fixture(t);
 // A devolução chega ao Mercado Pago, mas a resposta não volta.
 f.mp.mode='drop';let {id}=await f.paidRefund(5000);
 let r=await f.owner.request(f.app+'/refunds/'+id+'/devolver',{});assert.equal(r.status,200);
 assert.equal(r.data.status,'reembolsado','a consulta logo depois do envio já encontra a devolução');assert.equal(f.mp.payment.refunds.length,1);
 // Agora cai antes de chegar e também a consulta: fica em andamento e a verificação de cada minuto termina com a mesma chave.
 f.mp.mode='fail';({id}=await f.paidRefund(5000));
 r=await f.owner.request(f.app+'/refunds/'+id+'/devolver',{});assert.equal(r.data.status,'processando');
 assert.equal((await f.owner.request(f.app+'/refunds/'+id,{status:'reembolsado',note:'x'})).status,409,'não marca à mão no meio da devolução');
 f.mp.mode='ok';await f.mpRefunds.poll();
 const row=f.store.refunds.get(f.tenant.id,id);assert.equal(row.status,'reembolsado');assert.equal(f.mp.payment.refunds.length,1,'uma devolução só');
 assert.equal(new Set(f.mp.keys.slice(-2)).size,1,'mesma chave nas duas tentativas');
});

test('Devolução pelo Mercado Pago: recusa volta para pendente; sem resposta por muito tempo pede conferência',async t=>{
 const f=await fixture(t);
 f.mp.mode='reject';let {id}=await f.paidRefund(10000);
 let r=await f.owner.request(f.app+'/refunds/'+id+'/devolver',{});assert.equal(r.data.status,'pendente');assert.match(r.data.last_error,/saldo insuficiente/);
 assert.equal((await f.owner.request(f.app+'/refunds/'+id,{status:'reembolsado',note:'Pix'})).status,200,'arena pode devolver por Pix e marcar');
 f.mp.mode='fail';({id}=await f.paidRefund(10000));
 r=await f.owner.request(f.app+'/refunds/'+id+'/devolver',{});assert.equal(r.data.status,'processando');
 f.mp.down=true;for(let i=0;i<5;i++)await f.mpRefunds.poll();
 assert.equal(f.store.refunds.get(f.tenant.id,id).status,'verificar');
 assert.ok(f.store.db.prepare("SELECT 1 FROM notifications WHERE title='Confira uma devolução no Mercado Pago'").get(),'arena avisada');
 // Retomar usa a mesma chave: se a devolução já tivesse saído, o Mercado Pago não criaria outra.
 const key=f.store.refunds.get(f.tenant.id,id).refund_key;f.mp.down=false;f.mp.mode='ok';
 r=await f.owner.request(f.app+'/refunds/'+id+'/devolver',{});assert.equal(r.data.status,'reembolsado');assert.equal(f.mp.keys.at(-1),key);
});
