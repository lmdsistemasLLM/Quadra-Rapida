import {test} from 'node:test';
import {request as httpRequest} from 'node:http';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHmac,randomUUID} from 'node:crypto';
import {createPlatform} from '../platform.mjs';
import {createVault} from '../platform-security.mjs';
import {cpfFor} from './cpf-teste.mjs';
const testPassword='Senha-Teste-2026';
async function fixture(t,{publicUrl='https://arena.example',host='127.0.0.1'}={}){
 const directory=await mkdtemp(join(tmpdir(),'quadrinha-platform-')),mail=[],requests=[],payments=new Map();
 const fetchImpl=async(url,options={})=>{const auth=options.headers.Authorization;requests.push({url,options});let body;
  if(url.endsWith('/users/me'))body={id:auth==='Bearer platform-private'?100:auth==='Bearer arena-a-private'?200:300,site_id:'MLB'};
  else if(url.endsWith('/checkout/preferences')){const input=JSON.parse(options.body);body={id:'pref-'+requests.length,external_reference:input.external_reference,init_point:'https://www.mercadopago.com.br/checkout/test',sandbox_init_point:'https://sandbox.mercadopago.com.br/checkout/test'};}
  else if(url.includes('/v1/payments/')){body=payments.get(url.split('/').at(-1));if(!body)return new Response('{}',{status:404});}
  else if(url.startsWith('https://graph.facebook.com/')){if(options.method==='POST')body={messages:[{id:'wamid.test.123'}]};else body={id:'123456789',display_phone_number:'5511999999999',verified_name:'Arena de teste'};}
  else throw Error('Destino inesperado no teste');
  return new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}});
 };
 const smtpFactory=options=>{assert.equal(options.requireTLS,true);return {verify:async()=>true,sendMail:async message=>{mail.push(message);return {messageId:'smtp-test'};}};};
 const server=await createPlatform({dataDirectory:directory,publicUrl,secureCookies:false,mode:'test',fetchImpl,smtpFactory});server.listen(0,host);await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await rm(directory,{recursive:true,force:true});});
 function client(){let cookie='',csrf='';return {async request(path,body,method=body?'POST':'GET',headers={}){const response=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',cookie,'X-CSRF-Token':csrf,origin,...headers},body:body?JSON.stringify(body):undefined});const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const text=await response.text();let data;try{data=JSON.parse(text);}catch{data=text;}if(data?.csrf)csrf=data.csrf;return {status:response.status,data,headers:response.headers};}};}
 server.platform.initializeAdmin({name:'Proprietário Teste',email:'admin@example.com',password:testPassword});const admin=client();assert.equal((await admin.request('/api/auth/login',{email:'admin@example.com',password:testPassword})).status,200);
 assert.equal((await admin.request('/api/admin/integrations/smtp',{host:'smtp.example.com',port:587,user:'teste@example.com',password:'smtp-private-test',from:'teste@example.com'},'PUT')).status,200);
 async function register(slug='arena-a'){const owner=client(),address=slug+'@example.com';const response=await owner.request('/api/auth/register',{name:'Gestor Teste',company:slug,slug,email:address,password:testPassword});assert.equal(response.status,201,JSON.stringify(response.data));await verify(owner,address);assert.equal((await owner.request('/api/auth/login',{email:address,password:testPassword})).status,200);const t=server.platform.store.bySlug(slug);await admin.request('/api/admin/tenants/'+t.id+'/access',{mode:'manual'});return {owner,tenant:t,prefix:'/app/'+slug+'/api',portal:'/reservar/'+slug+'/api',address};}
 async function verify(actor,address,purpose='verify'){await server.platform.store.integrations.flush();const message=mail.filter(m=>m.to===address).at(-1);assert.ok(message,'Mensagem SMTP recebida pelo transporte do teste');const link=message.text.match(/https?:\/\/[^\s]+\/acesso\?[^\s]+/)[0],params=new URL(link).searchParams;const result=await actor.request('/api/auth/consume',{token:params.get('token'),purpose:params.get('purpose'),...(purpose!=='verify'?{password:testPassword+'Nova'}:{})});assert.equal(result.status,200);return {token:params.get('token'),purpose:params.get('purpose')};}
 async function configureGateway(actor,prefix,accessToken){const response=await actor.request(prefix+'/integrations/mercadopago',{environment:'test',enabled:true,accessToken,webhookSecret:'signed-private-test'},'PUT');assert.equal(response.status,200);assert.equal((await actor.request(prefix+'/integrations/mercadopago/verify',{})).status,200);}
 async function baseArena(a){const save=async(module,value)=>{const result=await a.owner.request(a.prefix+'/records/'+module,value);assert.equal(result.status,201,JSON.stringify(result.data));return result.data;};const court=await save('quadras',{name:'Areia A',floor:'Areia',sport:'Beach Tennis',covered:'Sim',online:'Sim',status:'Ativo'});const tariff=await save('tarifas',{name:'Avulsa',courtId:court.id,value:120,kind:'Avulsa',start:'07:00',end:'23:00',status:'Ativo'});const account=await save('contas-bancarias',{name:'Recebimentos da arena',status:'Ativo'});await configureGateway(a.owner,a.prefix,'arena-a-private');assert.equal((await a.owner.request(a.prefix+'/finance/config',{accountId:account.id,installments:3},'PUT')).status,200);await a.owner.request(a.prefix+'/portal',{published:true,title:'Arena Teste',description:'Descrição pública',duration:60,color:'#123456'},'PUT');return {save,court,tariff,account};}
 async function customer(a,address='jogador@example.com'){const actor=client();assert.equal((await actor.request(a.portal+'/register',{name:'Jogador Teste',email:address,password:testPassword,profile:{document:cpfFor(address),phone:'11987654321'}})).status,201);await verify(actor,address);assert.equal((await actor.request(a.portal+'/login',{email:address,password:testPassword})).status,200);return actor;}
 function approve(invoice,id,collector=200){payments.set(id,{id:Number(id),external_reference:invoice.id,collector_id:collector,currency_id:'BRL',transaction_amount:invoice.amount,status:'approved',live_mode:false,date_approved:new Date().toISOString(),date_last_updated:new Date().toISOString(),payment_method_id:'pix',fee_details:[{amount:1,fee_payer:'collector'}]});}
 async function webhook(path,id,secret='signed-private-test'){const ts=String(Math.floor(Date.now()/1000)),requestId=randomUUID(),signature=createHmac('sha256',secret).update(`id:${id};request-id:${requestId};ts:${ts};`).digest('hex');return client().request(path+'?data.id='+id,{type:'payment',data:{id}},'POST',{'x-signature':'ts='+ts+',v1='+signature,'x-request-id':requestId});}
 return {server,origin,directory,admin,client,register,verify,configureGateway,baseArena,customer,requests,payments,approve,webhook,mail};
}
test('três áreas: cadastro exige e-mail, token é único, cliente não vira administrador',async t=>{
 const f=await fixture(t),owner=f.client();assert.equal((await owner.request('/api/admin/overview')).status,401);
 const input={name:'Gestor',company:'Arena nova',slug:'arena-nova',email:'novo@example.com',password:testPassword,superadmin:true};assert.equal((await owner.request('/api/auth/register',input)).status,201);assert.equal((await owner.request('/api/auth/login',input)).status,403);
 const used=await f.verify(owner,input.email);assert.equal((await owner.request('/api/auth/consume',used)).status,400);await owner.request('/api/auth/login',input);assert.equal((await owner.request('/api/admin/overview')).status,403);assert.equal((await owner.request('/api/setup',{})).status,404);assert.equal((await owner.request('/data/platform/platform.sqlite')).status,404);
 const raw=await readFile(join(f.directory,'platform.sqlite'));assert.ok(!raw.includes(Buffer.from('smtp-private-test')));assert.equal(f.server.platform.store.db.prepare('SELECT verified FROM accounts WHERE email=?').get(input.email).verified,1);
});
test('isolamento por empresa, permissões, credenciais e bloqueio imediato das sessões existentes',async t=>{
 const f=await fixture(t),a=await f.register(),b=await f.register('arena-b');const {court}=await f.baseArena(a);
 const wrong=await b.owner.request(a.prefix+'/bootstrap');assert.equal(wrong.status,403);assert.equal((await b.owner.request(b.prefix+'/records/quadras')).data.length,0);
 assert.equal((await b.owner.request(b.prefix+'/records/quadras/'+court.id)).data,null);
 const config=await a.owner.request(a.prefix+'/integrations/mercadopago');assert.equal(config.data.tokenConfigured,true);assert.ok(!JSON.stringify(config).includes('arena-a-private'));
 assert.equal((await a.owner.request(a.prefix+'/setup',{})).status,403);assert.equal((await a.owner.request(a.prefix+'/records/clientes',{name:'Outro'},'POST',{'X-CSRF-Token':'forged'})).status,403);
 assert.equal((await f.admin.request('/api/admin/tenants/'+a.tenant.id+'/access',{mode:'disabled'})).status,200);
 assert.equal((await a.owner.request(a.prefix+'/bootstrap')).status,403);assert.equal((await f.client().request(a.portal+'/session')).status,404);assert.equal((await b.owner.request(b.prefix+'/bootstrap')).status,200);
});
test('portal só aceita usuário verificado, calcula preço, impede conflito e mantém reservas privadas',async t=>{
 const f=await fixture(t),a=await f.register(),{court,tariff}=await f.baseArena(a),customer=await f.customer(a),other=await f.customer(a,'outro@example.com');
 const date=new Date(Date.now()+86400000).toISOString().slice(0,10),input={date,courtId:court.id,tariffId:tariff.id,start:'18:00',amount:0.01,idempotencyKey:randomUUID()};
 assert.equal((await f.client().request(a.portal+'/bookings',input)).status,401);
 const response=await customer.request(a.portal+'/bookings',input);assert.equal(response.status,201,JSON.stringify(response.data));assert.equal(response.data.value,120);assert.equal((await customer.request(a.portal+'/bookings',input)).data.id,response.data.id);
 assert.equal((await other.request(a.portal+'/bookings',{...input,idempotencyKey:randomUUID()})).status,409);assert.deepEqual((await other.request(a.portal+'/bookings')).data,[]);
 assert.equal((await other.request(a.portal+'/bookings/'+response.data.id+'/checkout',{})).status,404);assert.equal((await customer.request(a.prefix+'/bootstrap')).status,401);assert.equal((await a.owner.request(a.prefix+'/notifications')).data.length,1);
 const available=await customer.request(a.portal+'/availability?date='+date);assert.ok(!available.data.courts[0].slots.some(s=>s.start==='18:00'));
});
test('com domínio próprio ativo o pagamento volta para ele e o aviso continua na plataforma',async t=>{
 const f=await fixture(t),a=await f.register(),{court,tariff}=await f.baseArena(a),customer=await f.customer(a),{store}=f.server.platform,date=new Date(Date.now()+86400000).toISOString().slice(0,10);
 const back=async start=>{const r=(await customer.request(a.portal+'/bookings',{date,courtId:court.id,tariffId:tariff.id,start,idempotencyKey:randomUUID()})).data;await customer.request(a.portal+'/bookings/'+r.id+'/checkout',{});return JSON.parse(f.requests.filter(r=>r.url.endsWith('/checkout/preferences')).at(-1).options.body);};
 assert.equal((await back('18:00')).back_urls.success,'https://arena.example/reservar/arena-a?checkout=return');
 store.saveFeatures({id:'t'},a.tenant,{'dominio-proprio':true});store.db.prepare("INSERT INTO tenant_domains(tenant_id,domain,status,created_at,verified_at,next_check) VALUES(?,'reservas.arena-a.com.br','ativo',?,?,0)").run(a.tenant.id,store.now(),store.now());
 const paid=await back('19:00');assert.equal(paid.back_urls.success,'https://reservas.arena-a.com.br/?checkout=return');assert.equal(paid.notification_url,'https://arena.example/app/arena-a/api/webhooks/mercadopago');
});
test('Checkout da reserva usa a chave da arena e o webhook da própria arena',async t=>{
 const f=await fixture(t),a=await f.register(),{court,tariff}=await f.baseArena(a),customer=await f.customer(a);const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
 const reservation=(await customer.request(a.portal+'/bookings',{date,courtId:court.id,tariffId:tariff.id,start:'18:00',idempotencyKey:randomUUID()})).data;
 const invoice=(await customer.request(a.portal+'/bookings/'+reservation.id+'/checkout',{})).data;assert.equal(invoice.amount,120);const pref=f.requests.filter(r=>r.url.endsWith('/checkout/preferences')).at(-1);assert.equal(pref.options.headers.Authorization,'Bearer arena-a-private');assert.equal(JSON.parse(pref.options.body).notification_url,'https://arena.example/app/arena-a/api/webhooks/mercadopago');
 f.approve(invoice,'123');assert.equal((await f.webhook('/app/arena-a/api/webhooks/mercadopago','123')).status,200);assert.equal((await f.webhook('/app/arena-a/api/webhooks/mercadopago','123')).status,200);assert.equal((await customer.request(a.portal+'/bookings')).data[0].status,'Recebido');
 const business=(await f.server.platform.engine(a.tenant)).business;assert.equal(business.rows('lancamentos').filter(x=>x.kind==='Receita').length,1);
});
test('recuperação pelo administrador envia link, revoga sessões e não devolve senha',async t=>{
 const f=await fixture(t),a=await f.register();const response=await f.admin.request('/api/admin/tenants/'+a.tenant.id+'/reset-owner',{});assert.deepEqual(response.data,{ok:true,mailQueued:true});const consumer=f.client(),used=await f.verify(consumer,a.address,'reset');assert.equal((await a.owner.request('/api/companies')).status,401);assert.equal((await consumer.request('/api/auth/consume',{...used,password:'OutraSenha-2026'})).status,400);assert.equal((await consumer.request('/api/auth/login',{email:a.address,password:testPassword})).status,401);assert.equal((await consumer.request('/api/auth/login',{email:a.address,password:testPassword+'Nova'})).status,200);
});
test('convite de equipe não redefine senha de outra conta e usuário consulta não configura gateway',async t=>{
 const f=await fixture(t),a=await f.register(),b=await f.register('arena-b');await f.baseArena(a);const invited=await a.owner.request(a.prefix+'/records/usuarios',{name:'Gestor B',email:b.address,password:'SenhaDoAtacante-123',role:'Consulta'});assert.equal(invited.status,201);assert.equal((await b.owner.request(a.prefix+'/bootstrap')).status,200);assert.equal((await b.owner.request(a.prefix+'/integrations/mercadopago')).status,403);assert.equal((await b.owner.request(a.prefix+'/records/quadras',{name:'Tentativa'})).status,403);await a.owner.request(a.prefix+'/records/usuarios/'+invited.data.id,undefined,'DELETE');assert.equal((await b.owner.request(a.prefix+'/bootstrap')).status,403);assert.equal((await b.owner.request('/api/auth/login',{email:b.address,password:testPassword})).status,200);
});
test('WhatsApp real adapter usa modelo aprovado e só webhook assinado registra entrega',async t=>{
 const f=await fixture(t),a=await f.register();const c={phoneNumberId:'123456789',accessToken:'whatsapp-private',appSecret:'app-private-test',verifyToken:'verify-private-test',template:'aviso_geral',language:'pt_BR',enabled:true};assert.equal((await a.owner.request(a.prefix+'/integrations/whatsapp',c,'PUT')).status,200);assert.equal((await a.owner.request(a.prefix+'/integrations/whatsapp/verify',{})).status,200);assert.equal((await a.owner.request(a.prefix+'/integrations/whatsapp/send',{phone:'5511999999999',consent:false})).status,400);assert.equal((await a.owner.request(a.prefix+'/integrations/whatsapp/send',{phone:'5511999999999',consent:true})).data.status,'accepted');
 const body={entry:[{changes:[{value:{metadata:{phone_number_id:'123456789'},statuses:[{id:'wamid.test.123',status:'delivered'}]}}]}]},path='/api/whatsapp/'+a.tenant.id;assert.equal((await f.client().request(path,body)).status,401);const signature='sha256='+createHmac('sha256',c.appSecret).update(JSON.stringify(body)).digest('hex');assert.equal((await f.client().request(path,body,'POST',{'x-hub-signature-256':signature})).status,200);assert.equal((await a.owner.request(a.prefix+'/whatsapp-messages')).data[0].status,'delivered');
});

test('banco mestre, sessões e cofre sobrevivem a reinício sem trocar a chave local',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'quadrinha-restart-'));let first,second;try{
  first=await createPlatform({dataDirectory:directory,mode:'test'});const {store}=first.platform;const user=store.initializeAdmin({name:'Admin',email:'restart@example.com',password:testPassword});store.integrations.save('platform','mercadopago',{environment:'test',enabled:false,accessToken:'private-restart-key',webhookSecret:'private-restart-webhook'});let cookie;store.setSession({setHeader:(_,value)=>cookie=value.split(';')[0]},store.accountById(user.id));
  const encrypted=store.db.prepare("SELECT encrypted FROM integrations WHERE provider='mercadopago'").get().encrypted;assert.ok(!encrypted.includes('private-restart-key'));first.emit('close');first=null;
  second=await createPlatform({dataDirectory:directory,mode:'test'});assert.equal(second.platform.store.authenticate({headers:{cookie}}).account.id,user.id);assert.equal(second.platform.store.integrations.get('platform','mercadopago').accessToken,'private-restart-key');const vault=await createVault({keyPath:join(directory,'platform.key')});assert.throws(()=>vault.open(encrypted,'different-tenant:mercadopago'),/Não foi possível abrir/);
 }finally{first?.emit('close');second?.emit('close');await rm(directory,{recursive:true,force:true});}
});

test('sem APP_PUBLIC_URL, usa a porta local para e-mails sem aceitar Host como origem e mantém pagamentos bloqueados',async t=>{
 const f=await fixture(t,{publicUrl:''}),owner=f.client();const input={name:'Gestor Local',company:'Arena Local',slug:'arena-local',email:'local@example.com',password:testPassword};
 const response=await new Promise((resolve,reject)=>{const req=httpRequest(f.origin+'/api/auth/register',{method:'POST',headers:{host:'host-forjado.example',origin:'http://host-forjado.example','Content-Type':'application/json'}},async res=>{let body='';for await(const chunk of res)body+=chunk;resolve({status:res.statusCode,data:JSON.parse(body)});});req.on('error',reject);req.end(JSON.stringify(input));});assert.equal(response.status,201,JSON.stringify(response.data));assert.equal((await owner.request('/api/auth/login',input)).status,403);
 await f.verify(owner,input.email);const sent=f.mail.find(m=>m.to===input.email);const link=new URL(sent.text.match(/http:\/\/[^\s]+\/acesso\?[^\s]+/)[0]);assert.equal(link.origin,f.origin);assert.ok(!sent.text.includes('host-forjado.example'));
 assert.equal((await owner.request('/api/auth/login',input)).status,200);const session=(await owner.request('/api/session')).data;assert.equal(session.domainConfigured,false);assert.equal(session.localUrl,f.origin);
 const tenant=f.server.platform.store.bySlug(input.slug);await f.admin.request('/api/admin/tenants/'+tenant.id+'/access',{mode:'manual'});assert.equal((await owner.request('/app/'+input.slug+'/api/bootstrap')).status,200);
 await owner.request('/api/auth/forgot',{email:input.email});await f.verify(f.client(),input.email,'reset');await owner.request('/api/auth/login',{email:input.email,password:testPassword+'Nova'});
 const a={owner,tenant,prefix:'/app/'+input.slug+'/api',portal:'/reservar/'+input.slug+'/api'};const base=await f.baseArena(a);const customer=await f.customer(a,'jogador-local@example.com');assert.equal((await customer.request(a.portal+'/session')).status,200);
 const config=(await owner.request(a.prefix+'/finance/config')).data;assert.equal(config.ready,false);assert.ok(config.reasons.some(reason=>reason.includes('HTTPS')));
 const checkoutCount=f.requests.filter(r=>r.url.endsWith('/checkout/preferences')).length;const date=new Date(Date.now()+86400000).toISOString().slice(0,10);const booking=(await customer.request(a.portal+'/bookings',{date,courtId:base.court.id,tariffId:base.tariff.id,start:'18:00',idempotencyKey:randomUUID()})).data;assert.equal(booking.status,'Pendente');assert.equal((await customer.request(a.portal+'/bookings/'+booking.id+'/checkout',{})).status,409);assert.equal(f.requests.filter(r=>r.url.endsWith('/checkout/preferences')).length,checkoutCount);
});

test('sem endereço público e vinculado a interface externa, não cria links locais de cadastro',async t=>{
 const f=await fixture(t,{publicUrl:'',host:'0.0.0.0'});const input={name:'Gestor',company:'Arena',slug:'arena-externa',email:'externo@example.com',password:testPassword};const response=await f.client().request('/api/auth/register',input);assert.equal(response.status,409);assert.match(response.data.error,/127\.0\.0\.1/);assert.equal(f.server.platform.store.bySlug(input.slug),undefined);assert.equal((await f.client().request('/api/session')).data.localUrl,null);
});
