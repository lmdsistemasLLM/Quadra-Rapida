// PixPDV com dados fictícios: nenhuma chamada real (fetch simulado), banco temporário.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,createHmac} from 'node:crypto';
import {createPlatform} from '../platform.mjs';

const password='Senha-Teste-2026';
const day=offset=>{const d=new Date();d.setDate(d.getDate()+offset);return d.toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});};
const profile={document:'11222333000181',phone:'11988887777',cep:'01310100',street:'Rua A',number:'1',complement:'',district:'Centro',city:'são paulo',state:'SP',courts:[{name:'Q1',sport:'Beach Tennis',floor:'Areia'}],hours:['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map(day=>({day,start:'06:00',end:'23:00'})),hourlyPrice:'100'};
const SECRET='segredo-ficticio',TOKEN='token-ficticio',CNPJ='11222333000181';

async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'quadra-pix-'));
 const calls=[];let pixStatus={status:'CREATED'};
 const fetchImpl=async(url,options={})=>{
  const u=new URL(url);calls.push({url:u,options});
  if(u.hostname!=='pixnopdv.com.br')throw new Error('offline');
  assert.equal(options.headers.Authorization,'Basic '+Buffer.from(CNPJ+':'+TOKEN).toString('base64'));
  if(options.body)assert.equal(options.headers['Json-Hash'],createHmac('sha256',SECRET).update(options.body).digest('hex'),'Json-Hash do corpo enviado');
  const reply=data=>new Response(JSON.stringify({data}),{status:200,headers:{'Content-Type':'application/json'}});
  if(u.pathname==='/api-h/v1/qrdinamico')return reply({qrcodeId:'QR'+calls.length,qrcode:'00020126580014br.gov.bcb.pix0136ficticio5204000053039865802BR',qrcodeBase64:'iVBORw0KGgo=',url:'https://pixnopdv.com.br/qr/ficticio'});
  if(u.pathname==='/api-h/v1/qrstatus')return reply(pixStatus);
  if(u.pathname==='/api-h/v1/webhook/recebimento')return calls.filter(c=>c.url.pathname.endsWith('/webhook/recebimento')).length>1?new Response(JSON.stringify({error:{code:409,description:'URL já cadastrada'}}),{status:409}):reply({ok:true});
  if(u.pathname==='/api-h/v1/saldo')return reply({total:10,disponivel:10,bloqueado:0});
  return new Response('{}',{status:404});
 };
 const server=await createPlatform({dataDirectory:directory,publicUrl:'https://arena.example',secureCookies:false,mode:'test',requireEmailVerification:false,fetchImpl,smtpFactory:()=>({verify:async()=>true,sendMail:async()=>({messageId:'x'})})});
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 const client=()=>{let cookie='',csrf='';return {async request(path,body,method=body?'POST':'GET'){const response=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',cookie,'X-CSRF-Token':csrf,origin},body:body?JSON.stringify(body):undefined});const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const data=await response.json();if(data?.csrf)csrf=data.csrf;return {status:response.status,data};}};};
 const {store}=server.platform;store.initializeAdmin({name:'Admin',email:'admin@example.com',password});
 const admin=client();await admin.request('/api/auth/login',{email:'admin@example.com',password});
 const owner=client();assert.equal((await owner.request('/api/auth/register',{name:'Dona',company:'Arena Sol',slug:'arena-sol',email:'dona@example.com',password,profile})).status,201);
 const tenant=store.bySlug('arena-sol');await admin.request('/api/admin/tenants/'+tenant.id+'/access',{mode:'manual'});await owner.request('/api/auth/login',{email:'dona@example.com',password});
 const app='/app/arena-sol/api',portal='/reservar/arena-sol/api';
 const account=(await owner.request(app+'/records/contas-bancarias',{name:'Recebimentos',status:'Ativo'})).data;
 assert.equal((await owner.request(app+'/finance/config',{accountId:account.id,installments:1},'PUT')).status,200);
 const saved=await owner.request(app+'/integrations/pixpdv',{environment:'sandbox',cnpj:'11.222.333/0001-81',token:TOKEN,secretKey:SECRET,enabled:true},'PUT');assert.equal(saved.status,200,JSON.stringify(saved.data));
 const current=(await owner.request(app+'/portal')).data;assert.equal(current.pixReady,true,JSON.stringify(current.pixReasons));
 assert.equal((await owner.request(app+'/portal',{...current,published:true,payment:{mode:'online',holdMinutes:15,provider:'pixpdv'}},'PUT')).status,200);
 const player=client();await player.request(portal+'/session');await player.request(portal+'/register',{name:'Jogador',email:'jogador@example.com',password});await player.request(portal+'/login',{email:'jogador@example.com',password});
 const engine=await server.platform.engine(tenant);
 const reserve=async()=>{const courts=(await player.request(portal+'/availability?date='+day(3))).data.courts,s=courts[0].slots[0];const r=await player.request(portal+'/bookings',{date:day(3),courtId:courts[0].id,start:s.start,tariffId:s.tariffId,idempotencyKey:randomUUID()});assert.equal(r.status,201,JSON.stringify(r.data));return r.data;};
 return {store,owner,player,app,portal,engine,tenant,calls,setStatus:v=>{pixStatus=v;},reserve,origin};
}

test('PixPDV: credenciais não voltam para a tela, Pix usa o valor do servidor e confirma só pela consulta',async t=>{
 const f=await fixture(t);
 const status=(await f.owner.request(f.app+'/integrations/pixpdv')).data;
 assert.equal(status.tokenConfigured,true);assert.equal(status.secretConfigured,true);assert.ok(!JSON.stringify(status).includes(TOKEN)&&!JSON.stringify(status).includes(SECRET),'segredos fora da resposta');
 const booking=await f.reserve();assert.equal(booking.payment.mode,'online');
 const charge=(await f.player.request(f.portal+'/bookings/'+booking.id+'/checkout',{})).data;
 assert.equal(charge.provider,'pixpdv',JSON.stringify(charge));assert.equal(charge.amountCents,Math.round(booking.value*100));assert.match(charge.emv,/^000201/);assert.match(charge.image,/^data:image\/png;base64,/);
 const sent=JSON.parse(f.calls.find(c=>c.url.pathname.endsWith('/qrdinamico')).options.body);assert.equal(sent.valor,booking.value);assert.ok(sent.minutos>=5&&sent.minutos<=16);assert.equal(sent.imagem,true,'pede a imagem do QR');
 const again=(await f.player.request(f.portal+'/bookings/'+booking.id+'/checkout',{})).data;assert.equal(again.id,charge.id,'mesmo Pix, sem cobrança nova');
 assert.equal(f.calls.filter(c=>c.url.pathname.endsWith('/qrdinamico')).length,1);
 // Aviso falso não confirma nada: só a consulta.
 const hook=(await f.owner.request(f.app+'/integrations/pixpdv')).data.webhookUrl,path=new URL(hook).pathname;
 assert.equal((await fetch(f.origin+path.replace(/[a-f0-9]{32}$/,'0'.repeat(32)),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({qrcodeId:'QR1'})})).status,404,'endereço secreto');
 await fetch(f.origin+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({qrcodeId:'QR1',status:'APPROVED'})});
 assert.equal(f.engine.business.get('agenda',booking.id).status,'Pendente','status do aviso é ignorado');
 // Valor diferente vai para revisão.
 f.setStatus({status:'APPROVED',valor:1,endToEndId:'E1'});
 let r=(await f.player.request(f.portal+'/bookings/'+booking.id+'/pix',{})).data;assert.equal(r.pix.status,'review');assert.equal(r.booking.status,'Pendente');
});

test('PixPDV: pagamento confirmado marca a reserva como paga; pago depois da liberação vira reembolso',async t=>{
 const f=await fixture(t);
 const paid=await f.reserve();const charge=(await f.player.request(f.portal+'/bookings/'+paid.id+'/checkout',{})).data;
 f.setStatus({status:'APPROVED',valor:paid.value,endToEndId:'E123'});
 const hook=(await f.owner.request(f.app+'/integrations/pixpdv')).data.webhookUrl;
 const qr=f.store.db?null:null;void qr;void charge;
 const qrId=f.engine.business.db.prepare("SELECT preference_id FROM invoices WHERE source_id=?").get(paid.id).preference_id;
 assert.equal((await fetch(f.origin+new URL(hook).pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({qrcodeId:qrId})})).status,200);
 assert.equal(f.engine.business.get('agenda',paid.id).status,'Recebido');
 const ledger=f.engine.business.get('lancamentos','recebimento-'+paid.id);assert.equal(ledger?.paymentProvider,'pixpdv');
 // Segunda reserva: o prazo vence, o horário é liberado e o Pix chega depois.
 f.setStatus({status:'CREATED'});
 const late=await f.reserve();await f.player.request(f.portal+'/bookings/'+late.id+'/checkout',{});
 const past=new Date(Date.now()-60*60000).toISOString();
 f.store.db.prepare('UPDATE booking_holds SET hold_until=? WHERE booking_id=?').run(past,late.id);
 f.engine.business.db.prepare('UPDATE invoices SET expires_at=? WHERE source_id=?').run(past,late.id);
 const mine=(await f.player.request(f.portal+'/bookings')).data;assert.equal(mine.find(x=>x.id===late.id).status,'Cancelado');
 f.setStatus({status:'APPROVED',valor:late.value,endToEndId:'E999'});
 const invoice=f.engine.business.db.prepare('SELECT id FROM invoices WHERE source_id=?').get(late.id);
 await f.engine.business.pix.reconcile(invoice.id);
 assert.equal(f.engine.business.get('agenda',late.id).status,'Cancelado','reserva liberada não volta sozinha');
 const refund=f.store.refunds.forBooking(late.id);assert.ok(refund,'pedido de reembolso criado');assert.equal(refund.amount_cents,Math.round(late.value*100));assert.equal(refund.percent,100);
});

test('PixPDV: validar conexão usa /saldo, registrar aviso repetido não dá erro e aviso sem qrcodeId consulta as cobranças abertas',async t=>{
 const f=await fixture(t);
 const v=await f.owner.request(f.app+'/integrations/pixpdv/verify',{});assert.equal(v.status,200,JSON.stringify(v.data));assert.ok(!('disponivel' in v.data),'saldo não vai para a tela');
 assert.ok(f.calls.some(c=>c.url.pathname.endsWith('/saldo')));
 assert.equal((await f.owner.request(f.app+'/integrations/pixpdv/webhook',{})).status,200);
 const again=await f.owner.request(f.app+'/integrations/pixpdv/webhook',{});assert.equal(again.status,200,'409 da PixPDV = já cadastrado');assert.equal(again.data.already,true);
 const booking=await f.reserve();await f.player.request(f.portal+'/bookings/'+booking.id+'/checkout',{});
 f.setStatus({status:'APPROVED',valor:booking.value,endToEndId:'E555',sender:{nome:'Fulano',valor:booking.value}});
 const hook=(await f.owner.request(f.app+'/integrations/pixpdv')).data.webhookUrl;
 // Formato do /qrstatus: sem qrcodeId, só identificadorId/txId desconhecidos.
 assert.equal((await fetch(f.origin+new URL(hook).pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'APPROVED',identificadorId:'outro-id',txId:'tx1'})})).status,200);
 assert.equal(f.engine.business.get('agenda',booking.id).status,'Recebido','confirmado pela consulta, não pelo aviso');
 // Pagou valor diferente (sender.valor) vai para revisão.
 const other=await f.reserve();await f.player.request(f.portal+'/bookings/'+other.id+'/checkout',{});
 f.setStatus({status:'APPROVED',valor:other.value,sender:{valor:1}});
 const r=(await f.player.request(f.portal+'/bookings/'+other.id+'/pix',{})).data;assert.equal(r.pix.status,'review');
});
