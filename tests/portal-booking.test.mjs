import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createPlatform} from '../platform.mjs';
import {cancellationFor,lastMinuteFor} from '../portal-policy.mjs';
import {createWeather} from '../weather.mjs';
import {DatabaseSync} from 'node:sqlite';
import {cpfFor} from './cpf-teste.mjs';

const password='Senha-Teste-2026';
const day=offset=>{const d=new Date();d.setDate(d.getDate()+offset);return d.toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});};
const profile={document:'11222333000181',phone:'11988887777',cep:'01310100',street:'Rua A',number:'1',complement:'',district:'Centro',city:'são paulo',state:'SP',courts:[{name:'Q1',sport:'Beach Tennis',floor:'Areia'},{name:'Q2',sport:'Beach Tennis',floor:'Areia'}],hours:['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map(d=>({day:d,start:'07:00',end:'22:00'})),hourlyPrice:'100',planId:''};
async function fixture(t,{weatherFetch}={}){
 const directory=await mkdtemp(join(tmpdir(),'quadra-portal-'));
 const server=await createPlatform({dataDirectory:directory,publicUrl:'https://arena.example',secureCookies:false,mode:'test',requireEmailVerification:false,fetchImpl:async()=>{throw new Error('offline');},...(weatherFetch?{weatherFetch}:{}),smtpFactory:()=>({verify:async()=>true,sendMail:async()=>({messageId:'x'})})});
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
 return {store,owner,player,admin,app,portal,save,engine,tenant,newClient:client};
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

test('Disponível agora: desconto só hoje, dentro da janela, e o valor da reserva respeita o desconto',async t=>{
 const at=Date.parse('2026-12-17T13:00:00Z'); // 10:00 em São Paulo
 const cfg={lastMinute:{enabled:true,percent:30,hoursBefore:3}};
 assert.equal(lastMinuteFor(cfg,'2026-12-17','12:00',at),30);
 assert.equal(lastMinuteFor(cfg,'2026-12-17','14:00',at),0,'fora da janela');
 assert.equal(lastMinuteFor(cfg,'2026-12-18','11:00',at),0,'só vale para hoje');
 assert.equal(lastMinuteFor({lastMinute:{...cfg.lastMinute,enabled:false}},'2026-12-17','12:00',at),0,'desligado');
 const f=await fixture(t);
 assert.equal((await f.owner.request(f.app+'/portal',{...(await f.owner.request(f.app+'/portal')).data,lastMinute:{enabled:true,percent:90,hoursBefore:3}},'PUT')).status,400,'desconto acima do limite');
 await f.save({lastMinute:{enabled:true,percent:30,hoursBefore:12}});
 const later=(await f.player.request(f.portal+'/availability?date='+day(2))).data.courts[0].slots;assert.ok(later.every(s=>!s.promo&&s.amountCents===10000),'outras datas: preço cheio');
 const today=(await f.player.request(f.portal+'/availability?date='+day(0))).data.courts[0].slots.filter(s=>s.promo);
 for(const s of today){assert.equal(s.promo.percent,30);assert.equal(s.promo.fullCents,10000);assert.equal(s.amountCents,7000);}
 if(today.length){const s=today[0],booking=(await f.player.request(f.portal+'/bookings',{date:day(0),courtId:(await f.player.request(f.portal+'/availability?date='+day(0))).data.courts[0].id,start:s.start,tariffId:s.tariffId,idempotencyKey:randomUUID()})).data;
  const row=f.engine.business.get('agenda',booking.id);assert.equal(row.value,70);assert.equal(row.promo.percent,30);assert.match(row.notes,/Disponível agora −30%/);}
});

test('clima: previsão por horário com cache, aviso de chuva e desligável pela arena',async t=>{
 const date=day(1),calls=[];
 const weatherFetch=async url=>{calls.push(String(url));const body=String(url).includes('geocoding')?{results:[{name:'São Paulo',admin1:'São Paulo',latitude:-23.55,longitude:-46.63},{name:'São Paulo',admin1:'Minas Gerais',latitude:-1,longitude:-1}]}:{hourly:{time:Array.from({length:24},(_,h)=>`${date}T${String(h).padStart(2,'0')}:00`),temperature_2m:Array.from({length:24},(_,h)=>20+h/2),precipitation_probability:Array.from({length:24},(_,h)=>h>=18&&h<=19?80:5),weather_code:Array.from({length:24},(_,h)=>h>=18&&h<=19?61:0)}};return {ok:true,json:async()=>body};};
 const f=await fixture(t,{weatherFetch});
 const wx=(await f.player.request(f.portal+'/weather?date='+date)).data;
 assert.equal(wx.enabled,true);assert.equal(wx.hours['18:00'].rain,80);assert.equal(wx.hours['18:00'].text,'Chuva');assert.equal(wx.hours['10:00'].text,'Céu limpo');
 assert.ok(calls[0].includes('countryCode=BR'));assert.ok(calls[1].includes('latitude=-23.55'),'escolhe a cidade do estado certo');
 await f.player.request(f.portal+'/weather?date='+date);assert.equal(calls.length,2,'segunda consulta sai do cache');
 assert.equal((await f.player.request(f.portal+'/weather?date='+day(30))).data.hours,null,'além de 15 dias não há previsão');
 await f.save({weather:false});assert.deepEqual((await f.player.request(f.portal+'/weather?date='+date)).data,{enabled:false});
 const w=createWeather({db:new DatabaseSync(':memory:'),fetchImpl:async()=>{throw new Error('x');}});
 const forecast={hours:{'18:00':{temp:22,rain:80,code:61,text:'Chuva',icon:'cloud-rain',wetCode:true},'19:00':{temp:21,rain:40,code:3,text:'Nublado',icon:'cloud',wetCode:false},'10:00':{temp:25,rain:10,code:0,text:'Céu limpo',icon:'sun',wetCode:false}}};
 assert.equal(w.slot(forecast,'18:00','19:00').wet,true);assert.equal(w.slot(forecast,'10:00','11:00').wet,false);assert.equal(w.slot(forecast,'18:30','19:30').rain,80);
 assert.equal(await w.day({city:'X',state:'SP',date}),null,'sem internet a página segue sem clima');
});

test('lista de espera: avisa o primeiro, guarda o horário pelo prazo e passa para o próximo',async t=>{
 const f=await fixture(t),date=day(4);
 const [slot]=await pick(f,date,1);const booking=(await f.player.request(f.portal+'/bookings',{...slot,idempotencyKey:randomUUID()})).data;
 const make=async email=>{const c=(await (async()=>{const x=f.newClient();await x.request(f.portal+'/session');await x.request(f.portal+'/register',{name:'Fila '+email,email,password,profile:{document:cpfFor(email),phone:'11987654300'}});await x.request(f.portal+'/login',{email,password});return x;})());return c;};
 const a=await make('a@example.com'),c=await make('c@example.com');
 const [free]=(await pick(f,date,3)).filter(x=>x.start!==slot.start);
 assert.equal((await a.request(f.portal+'/waitlist',{date,courtId:free.courtId,start:free.start})).status,409,'horário livre: reserve direto');
 assert.equal((await a.request(f.portal+'/waitlist',{date,courtId:slot.courtId,start:slot.start})).status,201);
 assert.equal((await a.request(f.portal+'/waitlist',{date,courtId:slot.courtId,start:slot.start})).status,409,'não entra duas vezes');
 const second=(await c.request(f.portal+'/waitlist',{date,courtId:slot.courtId,start:slot.start})).data;assert.equal(second[0].position,2);
 await f.save({waitlist:{enabled:true,minutes:30}});
 assert.equal((await f.player.request(f.portal+'/bookings/'+booking.id+'/cancel',{})).status,200);
 const offer=(await a.request(f.portal+'/waitlist')).data[0];assert.equal(offer.status,'oferecido');
 const minutesLeft=(Date.parse(offer.expiresAt)-Date.now())/60000;assert.ok(minutesLeft>28&&minutesLeft<=30,'prazo da arena');
 assert.ok(f.store.db.prepare("SELECT 1 FROM notifications WHERE account_id<>'' AND title LIKE 'Vagou%'").get(),'aviso na central do jogador');
 assert.ok(!(await c.request(f.portal+'/availability?date='+date)).data.courts[0].slots.some(x=>x.start===slot.start),'guardado para o primeiro');
 // Primeiro não reservou no prazo: passa para o próximo.
 f.store.db.prepare("UPDATE waitlist SET expires_at=? WHERE status='oferecido'").run(new Date(Date.now()-1000).toISOString());
 assert.equal((await c.request(f.portal+'/waitlist')).data[0].status,'oferecido');
 assert.deepEqual((await a.request(f.portal+'/waitlist')).data,[],'quem perdeu o prazo sai da fila');
 // Desistir libera para todos.
 const id=(await c.request(f.portal+'/waitlist')).data[0].id;assert.deepEqual((await c.request(f.portal+'/waitlist/'+id+'/leave',{})).data,[]);
 assert.ok((await a.request(f.portal+'/availability?date='+date)).data.courts[0].slots.some(x=>x.start===slot.start));
 await f.save({waitlist:{enabled:false,minutes:30}});assert.equal((await a.request(f.portal+'/waitlist',{date,courtId:slot.courtId,start:slot.start})).status,409,'desligada pela arena');
});

test('bloqueios de horário e remarcação pela arena',async t=>{
 const f=await fixture(t),date=day(5);
 const courts=(await f.player.request(f.portal+'/availability?date='+date)).data.courts,[q1,q2]=courts;
 const block=await f.owner.request(f.app+'/records/bloqueios-agenda',{courtId:q1.id,name:'Troca da areia',kind:'Manutenção',date,start:'10:00',end:'12:00'});assert.equal(block.status,201,JSON.stringify(block.data));
 const after=(await f.player.request(f.portal+'/availability?date='+date)).data.courts;
 assert.ok(!after[0].slots.some(s=>['10:00','11:00'].includes(s.start)),'some da página de reservas');assert.ok(!after[0].taken.some(s=>s.start==='10:00'),'bloqueio não entra na lista de espera');
 assert.ok(after[1].slots.some(s=>s.start==='10:00'),'outra quadra segue livre');
 const cli=(await f.owner.request(f.app+'/records/clientes',{name:'Cliente Balcão',kind:'Pessoa física',status:'Ativo'})).data;
 const over=await f.owner.request(f.app+'/records/agenda',{courtId:q1.id,customerId:cli.id,date,start:'10:30',end:'11:30',kind:'Avulsa',status:'Pendente',value:100});assert.equal(over.status,409,JSON.stringify(over.data));assert.match(over.data.error,/bloqueado/);
 // Bloqueio por cima de reserva existente é recusado.
 const [slot]=await pick(f,day(6),1);const booking=(await f.player.request(f.portal+'/bookings',{...slot,idempotencyKey:randomUUID()})).data;
 const clash=await f.owner.request(f.app+'/records/bloqueios-agenda',{name:'Torneio',kind:'Torneio',date:day(6),until:day(7),start:'06:00',end:'23:00'});assert.equal(clash.status,409);assert.match(clash.data.error,/1 reserva/);
 // Remarcar: mantém valor, muda data/quadra/horário e avisa o jogador.
 const moved=await f.owner.request(f.app+'/agenda/'+booking.id+'/reschedule',{date:day(7),courtId:q2.id,start:'15:00'});assert.equal(moved.status,200,JSON.stringify(moved.data));
 assert.equal(moved.data.date,day(7));assert.equal(moved.data.courtId,q2.id);assert.equal(moved.data.start,'15:00');assert.equal(moved.data.end,'16:00');assert.equal(moved.data.value,100);assert.equal(moved.data.rescheduled.length,1);
 assert.ok(f.store.db.prepare("SELECT 1 FROM notifications WHERE account_id<>'' AND title='Sua reserva foi remarcada'").get(),'jogador avisado');
 assert.ok((await f.player.request(f.portal+'/availability?date='+day(6))).data.courts[0].slots.some(s=>s.start===slot.start),'horário antigo liberado');
 const [other]=await pick(f,day(8),1);await f.player.request(f.portal+'/bookings',{...other,idempotencyKey:randomUUID()});
 assert.equal((await f.owner.request(f.app+'/agenda/'+booking.id+'/reschedule',{date:day(8),courtId:other.courtId,start:other.start})).status,409,'não remarca em cima de outra reserva');
 assert.equal((await f.owner.request(f.app+'/agenda/'+booking.id+'/reschedule',{date,courtId:q1.id,start:'11:00'})).status,409,'nem em horário bloqueado');
});

test('iluminação: taxa por hora somada depois do horário da luz, no portal e na reserva',async t=>{
 const f=await fixture(t),date=day(9),b=f.engine.business;
 const court=b.rows('quadras')[0];const {id,createdAt,...data}=court;
 assert.equal((await f.owner.request(f.app+'/records/quadras/'+id,{...data,lighting:'Sim',lightFee:20,lightFrom:''},'PUT')).status,400,'exige horário da luz');
 assert.equal((await f.owner.request(f.app+'/records/quadras/'+id,{...data,lighting:'Sim',lightFee:20,lightFrom:'18:30',capacity:4},'PUT')).status,200);
 const c=(await f.player.request(f.portal+'/availability?date='+date)).data.courts.find(x=>x.id===id);assert.equal(c.lighting,true);assert.equal(c.capacity,4);
 const at=s=>c.slots.find(x=>x.start===s);assert.equal(at('17:00').amountCents,10000);assert.equal(at('18:00').amountCents,11000,'meia hora de luz');assert.equal(at('19:00').amountCents,12000);
 const s=at('19:00'),booking=(await f.player.request(f.portal+'/bookings',{date,courtId:id,start:s.start,tariffId:s.tariffId,idempotencyKey:randomUUID()})).data;assert.equal(booking.value,120);
});

test('cupom: desconto no portal, limite por jogador e de usos, cancelado libera o uso',async t=>{
 const f=await fixture(t);
 const bad=await f.owner.request(f.app+'/records/cupons',{code:'x',kind:'Percentual',amount:10,status:'Ativo'});assert.equal(bad.status,400);
 assert.equal((await f.owner.request(f.app+'/records/cupons',{code:'off',kind:'Percentual',amount:150,status:'Ativo'})).status,400,'percentual até 100');
 const c=await f.owner.request(f.app+'/records/cupons',{code:'Verao 10',kind:'Percentual',amount:10,maxUses:2,perPlayer:'Uma vez',status:'Ativo'});assert.equal(c.status,201,JSON.stringify(c.data));assert.equal(c.data.code,'VERAO10');
 assert.equal((await f.owner.request(f.app+'/records/cupons',{code:'verao10',kind:'Valor fixo',amount:5,status:'Ativo'})).status,409,'código único');
 const avail=(await f.player.request(f.portal+'/availability?date='+day(3))).data;assert.equal(avail.coupons,true);
 const slots=await pick(f,day(3),2);
 const quote=await f.player.request(f.portal+'/coupon',{code:'verao10',items:slots});assert.equal(quote.status,200,JSON.stringify(quote.data));assert.equal(quote.data.discountCents,2000);assert.equal(quote.data.totalCents,18000);
 assert.equal((await f.player.request(f.portal+'/coupon',{code:'NADA',items:slots})).status,409);
 const made=await f.player.request(f.portal+'/bookings',{items:slots,coupon:'verao10',idempotencyKey:randomUUID()});assert.equal(made.status,201,JSON.stringify(made.data));
 const b=f.engine.business;const saved=made.data.map(x=>b.get('agenda',x.id));assert.deepEqual(saved.map(x=>x.value),[90,90]);assert.equal(saved[0].coupon.discount,10);assert.equal(saved[0].coupon.order,saved[1].coupon.order,'um pedido = um uso');
 const again=await f.player.request(f.portal+'/bookings',{...(await pick(f,day(4),1))[0],coupon:'VERAO10',idempotencyKey:randomUUID()});assert.equal(again.status,409);assert.match(again.data.error,/já usou/);
 // Outro jogador usa (2º uso) e o terceiro esbarra no limite; cancelamento devolve o uso.
 const p2=f.newClient();await p2.request(f.portal+'/session');await p2.request(f.portal+'/register',{name:'Dois',email:'dois@example.com',password,profile:{document:cpfFor('dois@example.com'),phone:'11987654300'}});await p2.request(f.portal+'/login',{email:'dois@example.com',password});
 const [s2]=await pick(f,day(5),1);const second=await p2.request(f.portal+'/bookings',{...s2,coupon:'VERAO10',idempotencyKey:randomUUID()});assert.equal(second.status,201,JSON.stringify(second.data));
 const p3=f.newClient();await p3.request(f.portal+'/session');await p3.request(f.portal+'/register',{name:'Tres',email:'tres@example.com',password,profile:{document:cpfFor('tres@example.com'),phone:'11987654301'}});await p3.request(f.portal+'/login',{email:'tres@example.com',password});
 const [s3]=await pick(f,day(6),1);assert.match((await p3.request(f.portal+'/bookings',{...s3,coupon:'VERAO10',idempotencyKey:randomUUID()})).data.error,/limite/);
 assert.equal((await p2.request(f.portal+'/bookings/'+second.data.id+'/cancel',{})).status,200);
 assert.equal((await p3.request(f.portal+'/bookings',{...s3,coupon:'VERAO10',idempotencyKey:randomUUID()})).status,201,'uso liberado após cancelamento');
});

test('pacote de crédito: crédito só depois de receber, retirado se estornar a cobrança',async t=>{
 const f=await fixture(t),b=f.engine.business;
 const pkg=(await f.owner.request(f.app+'/records/pacotes',{name:'10 horas',value:500,credit:600,status:'Ativo'})).data;
 const cli=(await f.owner.request(f.app+'/records/clientes',{name:'Cliente Pacote',kind:'Pessoa física',status:'Ativo'})).data;
 const sale=await f.owner.request(f.app+'/records/cobrancas-avulso',{customerId:cli.id,packageId:pkg.id,name:'Pacote 10 horas',dueDate:day(0),status:'Pendente',packageCredit:99999});
 assert.equal(sale.status,201,JSON.stringify(sale.data));assert.equal(sale.data.value,500);assert.equal(sale.data.packageCredit,600,'crédito vem do pacote, não do formulário');
 const balance=()=>b.rows('creditos').filter(x=>x.customerId===cli.id).reduce((n,x)=>n+(x.kind==='Uso'?-1:1)*x.value,0);
 assert.equal(balance(),0,'nada antes de receber');
 assert.equal((await f.owner.request(f.app+'/cash/open',{opening:0})).status,200);
 const got=await f.owner.request(f.app+'/records/cobrancas-avulso/'+sale.data.id+'/receive',{method:'Pix'});assert.equal(got.status,200,JSON.stringify(got.data));
 assert.equal(balance(),600);
 const {id,createdAt,...data}=b.get('cobrancas-avulso',sale.data.id);b.saveRecord('cobrancas-avulso',{...data,status:'Cancelado'},id);
 assert.equal(balance(),0,'cancelar retira o crédito');
});

test('fidelidade: pontos por reserva paga, indicação e troca por crédito',async t=>{
 const f=await fixture(t),b=f.engine.business;
 assert.equal((await f.owner.request(f.app+'/settings/fidelidade',{enabled:'Sim',perReal:'1',redeemPoints:'150',redeemValue:'20',referralPoints:'100',since:''},'PUT')).status,200);
 assert.equal((await f.owner.request(f.app+'/settings/fidelidade',{enabled:'Sim',perReal:'abc',redeemPoints:'150',redeemValue:'20',referralPoints:'100'},'PUT')).status,400);
 const first=(await f.player.request(f.portal+'/loyalty')).data;assert.equal(first.config.enabled,true);assert.equal(first.balance,0);
 const [slot]=await pick(f,day(2),1);const made=(await f.player.request(f.portal+'/bookings',{...slot,idempotencyKey:randomUUID()})).data;
 const mine=(await f.player.request(f.portal+'/loyalty')).data;assert.equal(mine.balance,0,'pendente não pontua');assert.match(mine.code,/^[A-Z2-9]{6}$/);
 const bk=b.get('agenda',made.id);{const {id,createdAt,...data}=bk;b.saveRecord('agenda',{...data,status:'Recebido'},id);}
 assert.equal((await f.player.request(f.portal+'/loyalty')).data.balance,100);
 // Amigo novo pelo link: ganha a indicação quando a primeira reserva dele é paga.
 const friend=f.newClient();await friend.request(f.portal+'/session');await friend.request(f.portal+'/register',{name:'Amigo Novo',email:'amigo@example.com',password,profile:{document:cpfFor('amigo@example.com'),phone:'11987654399'}});await friend.request(f.portal+'/login',{email:'amigo@example.com',password});
 const [fs]=await pick(f,day(3),1);const fb=(await friend.request(f.portal+'/bookings',{...fs,ref:mine.code,idempotencyKey:randomUUID()})).data;
 assert.equal((await f.player.request(f.portal+'/loyalty')).data.referred[0].ok,false);
 {const {id,createdAt,...data}=b.get('agenda',fb.id);b.saveRecord('agenda',{...data,status:'Recebido'},id);}
 const after=(await f.player.request(f.portal+'/loyalty')).data;assert.equal(after.balance,200);assert.equal(after.referral,100);assert.equal(after.canRedeem,true);
 const red=await f.player.request(f.portal+'/loyalty/redeem',{});assert.equal(red.status,200,JSON.stringify(red.data));assert.equal(red.data.balance,50);assert.equal(red.data.spent,150);
 const credit=b.rows('creditos').find(x=>x.points===150);assert.equal(credit.value,20);assert.equal(credit.kind,'Entrada');
 assert.equal((await f.player.request(f.portal+'/loyalty/redeem',{})).status,409,'sem saldo para nova troca');
 // Gestão vê o mesmo saldo.
 assert.equal((await f.owner.request(f.app+'/loyalty/'+bk.customerId)).data.balance,50);
});

test('avaliações: só quem jogou, uma por jogador, resposta da arena e moderação da plataforma',async t=>{
 const f=await fixture(t),b=f.engine.business;
 const anon=f.newClient();const pub=(await anon.request(f.portal+'/reviews')).data;assert.equal(pub.summary.count,0);assert.equal(pub.canReview,false);
 assert.equal((await f.player.request(f.portal+'/reviews',{rating:5,comment:'Top'})).status,403,'sem jogo, sem avaliação');
 // Reserva já encerrada (ontem) conta como jogo.
 const [slot]=await pick(f,day(1),1);const made=(await f.player.request(f.portal+'/bookings',{...slot,idempotencyKey:randomUUID()})).data;
 {const {id,createdAt,...data}=b.get('agenda',made.id);b.put('agenda',id,{...data,date:day(-1),createdAt});}
 assert.equal((await f.player.request(f.portal+'/reviews')).data.canReview,true);
 assert.equal((await f.player.request(f.portal+'/reviews',{rating:7})).status,400);
 const first=await f.player.request(f.portal+'/reviews',{rating:4,comment:'Quadra boa\u0007, areia fofa'});assert.equal(first.status,201,JSON.stringify(first.data));assert.equal(first.data.author,'Jogador');assert.equal(first.data.comment,'Quadra boa, areia fofa');
 assert.equal((await f.player.request(f.portal+'/reviews',{rating:5,comment:'Melhorou'})).status,200,'atualiza a mesma');
 const after=(await anon.request(f.portal+'/reviews')).data;assert.equal(after.summary.count,1);assert.equal(after.summary.average,5);assert.equal(after.list[0].comment,'Melhorou');
 assert.ok(f.store.db.prepare("SELECT 1 FROM notifications WHERE account_id='' AND title='Nova avaliação na página de reservas'").get(),'dono avisado');
 // Dono responde; jogador recebe na central.
 const id=after.list[0].id;
 const rep=await f.owner.request(f.app+'/reviews/'+id+'/reply',{text:'Obrigado, volte sempre!'});assert.equal(rep.status,200);assert.equal(rep.data.reply,'Obrigado, volte sempre!');
 const notes=(await f.player.request(f.portal+'/notifications')).data;assert.ok(notes.some(n=>n.title==='A arena respondeu sua avaliação'&&!n.read_at));
 assert.equal((await f.player.request(f.portal+'/notifications/read',{})).status,200);assert.ok((await f.player.request(f.portal+'/notifications')).data.every(n=>n.read_at));
 // Dono não oculta: pede revisão; a plataforma oculta com motivo e a nota some.
 assert.equal((await f.owner.request(f.app+'/reviews/'+id+'/flag',{reason:''})).status,400);
 assert.equal((await f.owner.request(f.app+'/reviews/'+id+'/flag',{reason:'Ofensiva'})).status,200);
 assert.equal((await f.owner.request('/api/admin/reviews')).status,403,'dono não modera');
 assert.equal((await f.admin.request('/api/admin/reviews')).data[0].flagReason,'Ofensiva');
 assert.equal((await f.admin.request('/api/admin/reviews/'+id,{hidden:true,reason:''})).status,400,'ocultar exige motivo');
 assert.equal((await f.admin.request('/api/admin/reviews/'+id,{hidden:true,reason:'Linguagem ofensiva'})).data.hidden,true);
 assert.equal((await anon.request(f.portal+'/reviews')).data.summary.count,0);
 assert.equal((await f.owner.request(f.app+'/reviews')).data.list[0].hidden,true,'dono vê que foi ocultada');
});

test('central de notificações: pagamento e cancelamento pela arena avisam o jogador; dono marca como lidas',async t=>{
 const f=await fixture(t),b=f.engine.business;
 const [s1,s2]=await pick(f,day(2),2);
 const one=(await f.player.request(f.portal+'/bookings',{...s1,idempotencyKey:randomUUID()})).data,two=(await f.player.request(f.portal+'/bookings',{...s2,idempotencyKey:randomUUID()})).data;
 assert.equal((await f.owner.request(f.app+'/cash/open',{opening:0})).status,200);
 const paid=await f.owner.request(f.app+'/agenda/'+one.id+'/receive',{method:'Pix',amount:one.value});
 if(paid.status!==200){const {id,createdAt,...data}=b.get('agenda',one.id);b.saveRecord('agenda',{...data,status:'Recebido'},id);}
 const cancel=await f.owner.request(f.app+'/agenda/'+two.id+'/cancel',{action:'devolver',reason:'Chuva forte'});assert.equal(cancel.status,200,JSON.stringify(cancel.data));
 const notes=(await f.player.request(f.portal+'/notifications')).data;
 assert.ok(notes.some(n=>n.title==='Pagamento confirmado'),'pagamento');
 const c=notes.find(n=>n.title==='Reserva cancelada pela arena');assert.ok(c,'cancelamento');assert.match(c.content,/Chuva forte/);
 const staff=(await f.owner.request(f.app+'/notifications')).data;assert.ok(staff.some(n=>n.title==='Nova reserva online'&&!n.read_at));
 assert.ok(!staff.some(n=>n.title==='Pagamento confirmado'),'aviso do jogador não aparece para a arena');
 assert.equal((await f.owner.request(f.app+'/notifications/read',{ids:[staff[0].id]})).status,200);
 const again=(await f.owner.request(f.app+'/notifications')).data;assert.ok(again.find(n=>n.id===staff[0].id).read_at);
 await f.owner.request(f.app+'/notifications/read',{});assert.ok((await f.owner.request(f.app+'/notifications')).data.every(n=>n.read_at));
});
