import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createPlatform} from '../platform.mjs';
import {cancellationFor} from '../portal-policy.mjs';
import {cpfFor} from './cpf-teste.mjs';

const password='Senha-Teste-2026';
const day=offset=>{const d=new Date();d.setDate(d.getDate()+offset);return d.toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});};
const profile={document:'11222333000181',phone:'11988887777',cep:'01310100',street:'Rua A',number:'1',complement:'',district:'Centro',city:'são paulo',state:'SP',courts:[{name:'Q1',sport:'Beach Tennis',floor:'Areia'},{name:'Q2',sport:'Beach Tennis',floor:'Areia'}],hours:['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map(d=>({day:d,start:'07:00',end:'22:00'})),hourlyPrice:'100',planId:''};
async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'quadra-portal-'));
 const server=await createPlatform({dataDirectory:directory,publicUrl:'https://arena.example',secureCookies:false,mode:'test',requireEmailVerification:false,fetchImpl:async()=>{throw new Error('offline');},smtpFactory:()=>({verify:async()=>true,sendMail:async()=>({messageId:'x'})})});
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 const client=()=>{let cookie='',csrf='';return {async request(path,body,method=body?'POST':'GET'){const response=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',cookie,'X-CSRF-Token':csrf,origin},body:body?JSON.stringify(body):undefined});const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const data=await response.json();if(data?.csrf)csrf=data.csrf;return {status:response.status,data};},raw:path=>fetch(origin+path,{headers:{cookie}})};};
 const {store}=server.platform;store.initializeAdmin({name:'Admin',email:'admin@example.com',password});
 const admin=client();await admin.request('/api/auth/login',{email:'admin@example.com',password});
 const owner=client();assert.equal((await owner.request('/api/auth/register',{name:'Dona',company:'Arena Sol',slug:'arena-sol',email:'dona@example.com',password,profile})).status,201);
 const tenant=store.bySlug('arena-sol');await admin.request('/api/admin/tenants/'+tenant.id+'/access',{mode:'manual'});await owner.request('/api/auth/login',{email:'dona@example.com',password});
 const app='/app/arena-sol/api',portal='/reservar/arena-sol/api';
 const save=async extra=>{const current=(await owner.request(app+'/portal')).data;const r=await owner.request(app+'/portal',{...current,published:true,...extra},'PUT');assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 await save({});
 const player=client();await player.request(portal+'/session');assert.equal((await player.request(portal+'/register',{name:'Jogador',email:'jogador@example.com',password,profile:{document:cpfFor('jogador@example.com'),phone:'11987654321'}})).status,201);assert.equal((await player.request(portal+'/login',{email:'jogador@example.com',password})).status,200);
 const engine=await server.platform.engine(tenant);
 return {store,owner,player,app,portal,save,engine,tenant};
}
const pick=async(f,date,n)=>{const courts=(await f.player.request(f.portal+'/availability?date='+date)).data.courts;return courts[0].slots.slice(0,n).map(s=>({date,courtId:courts[0].id,start:s.start,tariffId:s.tariffId}));};

test('cliente reserva vários horários de uma vez e a reserva é tudo ou nada',async t=>{
 const f=await fixture(t),date=day(3);
 const items=await pick(f,date,4);const twoApart=[items[0],items[2]];
 const created=await f.player.request(f.portal+'/bookings',{items:twoApart,idempotencyKey:randomUUID()});assert.equal(created.status,201,JSON.stringify(created.data));assert.equal(created.data.length,2);
 const again=await f.player.request(f.portal+'/bookings',{items:twoApart,idempotencyKey:randomUUID()});assert.equal(again.status,409,'horários já reservados');
 const overlap=await f.player.request(f.portal+'/bookings',{items:[items[1],items[3]].map(x=>({...x})).concat([{...items[3]}]),idempotencyKey:randomUUID()});assert.equal(overlap.status,409);
 const before=f.engine.business.rows('agenda').length;
 const mixed=await f.player.request(f.portal+'/bookings',{items:[items[3],{...items[0]}],idempotencyKey:randomUUID()});assert.equal(mixed.status,409,'um horário ocupado derruba o pedido inteiro');
 assert.equal(f.engine.business.rows('agenda').length,before,'nada gravado pela metade');
 await f.save({maxSlots:2});const three=await pick(f,day(4),5);
 assert.equal((await f.player.request(f.portal+'/bookings',{items:[three[0],three[2],three[4]],idempotencyKey:randomUUID()})).status,400,'limite de horários por reserva');
 const key=randomUUID();const first=await f.player.request(f.portal+'/bookings',{items:[three[0],three[2]],idempotencyKey:key});const repeat=await f.player.request(f.portal+'/bookings',{items:[three[0],three[2]],idempotencyKey:key});
 assert.deepEqual(repeat.data.map(x=>x.id),first.data.map(x=>x.id),'repetição devolve as mesmas reservas');
});

test('cancelamento segue a política: libera horário, reembolso integral, parcial ou nenhum',async t=>{
 const f=await fixture(t),date=day(5);
 await f.save({cancel:{allowed:true,untilHours:2,refund:'integral',refundUntilHours:24}});
 const [slot]=await pick(f,date,1);const booking=(await f.player.request(f.portal+'/bookings',{...slot,idempotencyKey:randomUUID()})).data;
 assert.equal(booking.cancellation.allowed,true);
 const cancelled=await f.player.request(f.portal+'/bookings/'+booking.id+'/cancel',{reason:'Chuva'});assert.equal(cancelled.status,200);assert.equal(cancelled.data.status,'Cancelado');
 assert.ok((await pick(f,date,40)).some(x=>x.start===slot.start),'horário volta a ficar livre');
 assert.equal((await f.player.request(f.portal+'/bookings/'+booking.id+'/cancel',{})).status,409,'não cancela duas vezes');
 // reserva paga (recebida pela arena) gera solicitação de reembolso integral
 const [slot2]=await pick(f,day(6),1);const paid=(await f.player.request(f.portal+'/bookings',{...slot2,idempotencyKey:randomUUID()})).data;
 const row=f.engine.business.get('agenda',paid.id);f.engine.business.put('agenda',paid.id,{...row,status:'Recebido'});
 const paidCancel=await f.player.request(f.portal+'/bookings/'+paid.id+'/cancel',{});assert.equal(paidCancel.status,200,JSON.stringify(paidCancel.data));assert.equal(paidCancel.data.refund.amountCents,10000);assert.equal(paidCancel.data.refund.status,'pendente');
 const refunds=(await f.owner.request(f.app+'/refunds')).data;assert.equal(refunds.length,1);assert.equal(refunds[0].amount_cents,10000);
 assert.equal((await f.owner.request(f.app+'/refunds/'+refunds[0].id,{status:'reembolsado',note:'Pix devolvido'})).status,200);const expense=f.engine.business.get('lancamentos','refund-'+refunds[0].id);assert.equal(expense.kind,'Despesa');assert.equal(expense.value,100);
 assert.equal((await f.owner.request(f.app+'/refunds/'+refunds[0].id,{status:'recusado'})).status,409,'resolve uma vez');
 assert.equal((await f.player.request(f.app+'/refunds')).status,401,'jogador não acessa reembolsos da gestão');
 // parcial e sem reembolso (regra pura)
 const future={date:day(10),start:'10:00',status:'Recebido',value:120};
 assert.equal(cancellationFor({allowed:true,untilHours:0,refund:'parcial',refundPercent:50,refundUntilHours:24},future).refundCents,6000);
 assert.equal(cancellationFor({allowed:true,untilHours:0,refund:'sem',refundUntilHours:0},future).refundCents,0);
 assert.equal(cancellationFor({allowed:true,untilHours:0,refund:'integral',refundUntilHours:100000/3600*1000},future).refundCents,0,'fora do prazo do reembolso cancela sem devolver');
 assert.equal(cancellationFor({allowed:false},future).allowed,false);
 assert.equal(cancellationFor({allowed:true,untilHours:720,refund:'sem',refundUntilHours:720},future).allowed,false,'prazo para cancelar já passou');
});

test('personalização da página é validada e cidade precisa existir na UF',async t=>{
 const f=await fixture(t);
 const saved=await f.save({theme:'claro',accent:'#ff5a1f',instagram:'@arena.sol',whatsapp:'(11) 98888-7777',welcome:'Bem-vindo!',rules:'Use calçado adequado.',showPhone:false,daysAhead:30});
 assert.equal(saved.instagram,'arena.sol');assert.equal(saved.whatsapp,'11988887777');assert.equal(saved.showPhone,false);assert.equal(saved.daysAhead,30);
 assert.match((await f.player.request(f.portal+'/session')).data.portal.policyText,/Cancelamento pela página/);
 for(const bad of [{accent:'vermelho'},{theme:'neon'},{instagram:'nome com espaço'},{whatsapp:'123'},{daysAhead:0},{cancel:{refund:'dobro'}},{cancel:{refund:'parcial',refundPercent:120}},{cancel:{untilHours:48,refundUntilHours:12}}]){
  const current=(await f.owner.request(f.app+'/portal')).data;assert.equal((await f.owner.request(f.app+'/portal',{...current,...bad},'PUT')).status,400,JSON.stringify(bad));
 }
 assert.equal((await f.player.request(f.portal+'/availability?date='+day(45))).status,400,'respeita antecedência máxima');
 const png='data:image/png;base64,'+Buffer.from('imagem').toString('base64');
 assert.equal((await f.owner.request(f.app+'/portal/image',{kind:'logo',dataUrl:png},'PUT')).data.logo,png);
 assert.equal((await f.owner.request(f.app+'/portal/image',{kind:'logo',dataUrl:'data:image/svg+xml;base64,PHN2Zz4='},'PUT')).status,400,'SVG não é aceito');
 assert.equal((await f.owner.request(f.app+'/portal/image',{kind:'logo',dataUrl:''},'PUT')).data.logo,'');
 assert.equal(f.store.db.prepare('SELECT city FROM tenant_profiles WHERE tenant_id=?').get(f.tenant.id).city,'São Paulo','nome oficial gravado');
});

test('forma de pagamento: na arena não expira; pagar agora libera o horário sem pagamento no prazo',async t=>{
 const f=await fixture(t),date=day(4);
 // Sem Mercado Pago pronto, até "pagar agora" vira pagamento na arena.
 await f.save({payment:{mode:'online',holdMinutes:15}});
 let [item]=await pick(f,date,1);
 let created=(await f.player.request(f.portal+'/bookings',{...item,idempotencyKey:randomUUID()})).data;
 assert.equal(created.payment.mode,'local');assert.equal(created.payment.payUntil,null);
 // Com recebimento pronto: o jogador escolhe.
 f.engine.business.payments.status=()=>({ready:true,reasons:[]});
 await f.save({payment:{mode:'escolha',holdMinutes:15}});
 [item]=await pick(f,date,1);
 const local=(await f.player.request(f.portal+'/bookings',{...item,payment:'local',idempotencyKey:randomUUID()})).data;
 assert.equal(local.payment.mode,'local');
 [item]=await pick(f,date,1);
 const online=(await f.player.request(f.portal+'/bookings',{...item,payment:'online',idempotencyKey:randomUUID()})).data;
 assert.equal(online.payment.mode,'online');assert.ok(Date.parse(online.payment.payUntil)>Date.now()+14*60000);
 assert.ok(!(await pick(f,date,8)).some(x=>x.start===item.start&&x.courtId===item.courtId),'horário segurado enquanto o prazo corre');
 // Prazo vencido: o horário volta a ficar livre e a reserva aparece como liberada.
 const past=new Date(Date.now()-10*60000).toISOString();
 f.store.db.prepare('UPDATE booking_holds SET hold_until=? WHERE booking_id IN (?,?)').run(past,online.id,local.id);
 const late=await f.player.request(f.portal+'/bookings/'+online.id+'/checkout',{});assert.equal(late.status,409);assert.match(late.data.error,/prazo para pagar/);
 const mine=(await f.player.request(f.portal+'/bookings')).data;
 assert.equal(mine.find(x=>x.id===online.id).status,'Cancelado');assert.equal(mine.find(x=>x.id===online.id).payment.released,true);
 assert.equal(mine.find(x=>x.id===local.id).status,'Pendente','pagamento na arena não expira');
 assert.ok((await pick(f,date,8)).some(x=>x.start===item.start&&x.courtId===item.courtId),'horário liberado');
 // A arena não pode impor "pagar agora" com valores inválidos.
 assert.equal((await f.owner.request(f.app+'/portal',{...(await f.owner.request(f.app+'/portal')).data,payment:{mode:'pix',holdMinutes:15}},'PUT')).status,400);
 assert.equal((await f.owner.request(f.app+'/portal',{...(await f.owner.request(f.app+'/portal')).data,payment:{mode:'online',holdMinutes:3}},'PUT')).status,400);
});

test('modelos da página e prévia só para quem administra a arena',async t=>{
 const f=await fixture(t);
 await f.save({template:'agenda',page:'cor',published:false});
 assert.equal((await f.owner.request(f.app+'/portal',{...(await f.owner.request(f.app+'/portal')).data,template:'outro'},'PUT')).status,400);
 assert.equal((await f.player.request('/reservar/arena-sol/api/session')).status,404,'página não publicada');
 assert.equal((await f.player.request('/reservar/arena-sol/api/session?previa=1')).status,401,'jogador não vê a prévia');
 const preview=await f.owner.request('/reservar/arena-sol/api/session?previa=1');assert.equal(preview.status,200);assert.equal(preview.data.preview,true);assert.equal(preview.data.portal.template,'agenda');
 assert.equal((await f.owner.request('/reservar/arena-sol/api/availability?previa=1&date='+day(2))).status,200);
 assert.equal((await f.owner.request('/reservar/arena-sol/api/login?previa=1',{email:'dona@example.com',password})).status,403,'prévia não permite entrar nem reservar');
});

test('fotos de quadras e materiais: cadastro na gestão e exibição na página de reservas',async t=>{
 const f=await fixture(t);
 const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
 const court=f.engine.business.rows('quadras')[0];
 const added=await f.owner.request(f.app+'/photos/quadras/'+court.id,{dataUrl:png});assert.equal(added.status,201,JSON.stringify(added.data));assert.equal(added.data.length,1);
 assert.equal((await f.owner.request(f.app+'/photos/quadras/'+court.id,{dataUrl:'data:text/html;base64,PGgxPg=='})).status,400,'só imagens');
 assert.equal((await f.owner.request(f.app+'/photos/clientes/'+court.id,{dataUrl:png})).status,404,'outros cadastros não aceitam fotos');
 const product=f.engine.business.saveRecord('produtos-lanchonete',{name:'Água',cost:1,value:5,stock:10});
 const prodPhoto=await f.owner.request(f.app+'/photos/produtos-lanchonete/'+product.id,{dataUrl:png});assert.equal(prodPhoto.status,201);
 assert.equal((await f.player.raw('/reservar/arena-sol/api/photo/'+prodPhoto.data[0])).status,404,'foto de produto não é pública');
 const covers=await f.owner.request(f.app+'/photos/produtos-lanchonete');assert.equal(covers.status,200);assert.equal(covers.data[product.id],prodPhoto.data[0],'PDV recebe a capa de cada produto numa chamada');
 assert.equal((await f.player.raw('/reservar/arena-sol/api/photos/produtos-lanchonete')).status,404);
 const courts=(await f.player.request(f.portal+'/availability?date='+day(2))).data.courts,listed=courts.find(c=>c.id===court.id);
 assert.deepEqual(listed.photos,added.data);
 const pub=await f.player.raw('/reservar/arena-sol/api/photo/'+added.data[0]);assert.equal(pub.status,200);assert.equal(pub.headers.get('content-type'),'image/png');
 // Quadra fora da reserva online: a foto deixa de ser pública.
 await f.owner.request(f.app+'/records/quadras/'+court.id,{...court,online:'Não'},'PUT');
 assert.equal((await f.player.raw('/reservar/arena-sol/api/photo/'+added.data[0])).status,404);
 const removed=await f.owner.request(f.app+'/photos/quadras/'+court.id+'/'+added.data[0],undefined,'DELETE');assert.equal(removed.status,200);assert.deepEqual(removed.data,[]);
});

test('importação de clientes e reserva online pelo CPF não duplicam o cliente da arena',async t=>{
 const f=await fixture(t),cpf=cpfFor('jogador@example.com');
 const records=[{name:'Jogador Antigo',document:cpf,phone:'11 3333-4444',city:'Santos'},{name:'Outra Pessoa',document:'111.444.777-35',email:'outra@example.com'},{name:'Sem CPF válido',document:'123'}];
 const check=await f.owner.request(f.app+'/customers/import',{records,dryRun:true,update:true});
 assert.equal(check.status,200,JSON.stringify(check.data));assert.deepEqual(check.data.totals,{novo:2,completado:0,existente:0,erro:1});
 assert.equal(f.engine.business.rows('clientes').filter(c=>c.name==='Jogador Antigo').length,0,'conferir não grava');
 const done=await f.owner.request(f.app+'/customers/import',{records,update:true});assert.equal(done.status,201);assert.equal(done.data.totals.novo,2);
 const again=await f.owner.request(f.app+'/customers/import',{records,update:true});assert.equal(again.data.totals.novo,0,'reimportar o mesmo arquivo não duplica');
 const imported=f.engine.business.rows('clientes').find(c=>c.name==='Jogador Antigo');
 // Jogador que já tem CPF no cadastro da arena reserva: usa o cliente importado.
 const [slot]=await pick(f,day(3),1);
 const booked=await f.player.request(f.portal+'/bookings',{items:[slot],idempotencyKey:randomUUID()});assert.equal(booked.status,201,JSON.stringify(booked.data));
 const booking=f.engine.business.rows('agenda').find(b=>b.date===slot.date&&b.start===slot.start);
 assert.equal(booking.customerId,imported.id);
 assert.equal(f.engine.business.rows('clientes').filter(c=>String(c.id).startsWith('portal-')).length,0,'não criou cliente duplicado');
 const merged=f.engine.business.get('clientes',imported.id);assert.equal(merged.name,'Jogador Antigo','nome da arena é mantido');assert.equal(merged.email,'jogador@example.com','completa o que faltava');assert.equal(merged.city,'Santos');
 // Cadastro na página exige CPF/CNPJ válido e único na arena.
 const other=f.player;// mesma origem, só para chamar a rota
 assert.equal((await other.request(f.portal+'/register',{name:'Sem documento',email:'sem@example.com',password,profile:{phone:'11987654321'}})).status,400);
 assert.equal((await other.request(f.portal+'/register',{name:'Repetido',email:'rep@example.com',password,profile:{document:cpf,phone:'11987654321'}})).status,409);
 assert.ok([401,403].includes((await f.player.request(f.app+'/customers/import',{records})).status),'jogador não importa clientes');
});
