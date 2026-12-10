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
const profile={document:'11222333000181',phone:'11988887777',cep:'01310100',street:'Rua A',number:'1',complement:'',district:'Centro',city:'são paulo',state:'SP',courts:[{name:'Q1',sport:'Beach Tennis',floor:'Areia'},{name:'Q2',sport:'Beach Tennis',floor:'Areia'}],hours:['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map(d=>({day:d,start:'07:00',end:'22:00'})),hourlyPrice:'100',planId:''};
async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'quadra-portal-'));
 const server=await createPlatform({dataDirectory:directory,publicUrl:'https://arena.example',secureCookies:false,mode:'test',requireEmailVerification:false,fetchImpl:async()=>{throw new Error('offline');},smtpFactory:()=>({verify:async()=>true,sendMail:async()=>({messageId:'x'})})});
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 const client=()=>{let cookie='',csrf='';return {async request(path,body,method=body?'POST':'GET'){const response=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',cookie,'X-CSRF-Token':csrf,origin},body:body?JSON.stringify(body):undefined});const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const data=await response.json();if(data?.csrf)csrf=data.csrf;return {status:response.status,data};}};};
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

test('tarifas avulsas que se sobrepõem na mesma quadra e dia são recusadas',async t=>{
 const f=await fixture(t),court=f.engine.business.rows('quadras')[0];
 const base={name:'Manhã',courtId:court.id,value:150,kind:'Avulsa',modality:'Avulsa',start:'07:00',end:'12:00',days:['Segunda'],duration:'Todas',status:'Ativo'};
 const clash=await f.owner.request(f.app+'/records/tarifas',base);assert.equal(clash.status,409,'a tarifa do cadastro inicial já cobre segunda das 07h às 22h');
 const seed=f.engine.business.rows('tarifas').find(x=>x.courtId===court.id);
 assert.equal((await f.owner.request(f.app+'/records/tarifas/'+seed.id,{...seed,days:['Terça','Quarta']},'PUT')).status,200);
 assert.equal((await f.owner.request(f.app+'/records/tarifas',base)).status,201,'outro dia não conflita');
 assert.equal((await f.owner.request(f.app+'/records/tarifas',{...base,name:'Sobreposta',start:'11:00',end:'13:00'})).status,409);
 assert.equal((await f.owner.request(f.app+'/records/tarifas',{...base,name:'Tarde',start:'12:00',end:'18:00'})).status,201,'horário encostado não conflita');
 assert.equal((await f.owner.request(f.app+'/records/tarifas',{...base,name:'Mensal',kind:'Mensalista',modality:'Mensalista'})).status,201,'outra modalidade não conflita');
});

test('reservas online de 1 hora mostram somente horas cheias',async t=>{
 const f=await fixture(t);const courts=(await f.player.request(f.portal+'/availability?date='+day(2))).data.courts;
 const starts=courts[0].slots.map(s=>s.start);assert.ok(starts.length>5);assert.ok(starts.every(s=>s.endsWith(':00')),starts.join(' '));assert.equal(starts[0],'07:00');
});

test('jogador informa celular e endereço e o cliente da arena recebe os dados',async t=>{
 const f=await fixture(t);
 assert.equal((await f.player.request(f.portal+'/profile',{phone:'123'})).status,400);
 const saved=await f.player.request(f.portal+'/profile',{phone:'(11) 97777-6666',document:'529.982.247-25',zip:'01310-100',address:'Av. Paulista',number:'1000',district:'Bela Vista',city:'São Paulo',state:'sp'});
 assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(saved.data.phone,'11977776666');assert.equal(saved.data.state,'SP');
 const customer=f.engine.business.rows('clientes').find(x=>x.email==='jogador@example.com');assert.equal(customer.phone,'11977776666');assert.equal(customer.city,'São Paulo');
 const fresh=await f.player.request(f.portal+'/profile');assert.equal(fresh.data.district,'Bela Vista');
 assert.equal(customer.document,'529.982.247-25');assert.equal(customer.kind,'Pessoa física');
 // Jogador com CNPJ alfanumérico (empresa): aceito em minúsculas e com pontuação; dígito errado é recusado.
 assert.equal((await f.player.request(f.portal+'/profile',{phone:'11977776666',document:'12.ABC.345/01DE-36'})).status,400);
 const company=await f.player.request(f.portal+'/profile',{phone:'11977776666',document:'12.abc.345/01de-35'});assert.equal(company.status,200,JSON.stringify(company.data));assert.equal(company.data.document,'12ABC34501DE35');
 const linked=f.engine.business.rows('clientes').find(x=>x.email==='jogador@example.com');assert.equal(linked.document,'12.ABC.345/01DE-35');assert.equal(linked.kind,'Pessoa jurídica');
});

test('Meus Dados da arena começam com os dados do cadastro em etapas',async t=>{
 const f=await fixture(t);const boot=(await f.owner.request(f.app+'/bootstrap')).data;
 assert.equal(boot.settings['meus-dados'].name,'Arena Sol');assert.equal(boot.settings['meus-dados'].document,'11.222.333/0001-81');assert.equal(boot.settings['meus-dados'].phone,'(11) 98888-7777');assert.equal(boot.settings['meus-dados'].zip,'01310-100');
});

test('jogador aluga materiais com a reserva, o valor soma e o estoque vale por horário',async t=>{
 const f=await fixture(t);
 const material=(await f.owner.request(f.app+'/records/materiais',{name:'Raquete',value:15,quantity:2,status:'Ativo',online:'Sim'})).data;
 const hidden=(await f.owner.request(f.app+'/records/materiais',{name:'Interno',value:5,quantity:1,status:'Ativo',online:'Não'})).data;
 const date=day(3),available=(await f.player.request(f.portal+'/availability?date='+date)).data;
 assert.deepEqual(available.materials.map(x=>x.name),['Raquete']);
 const [c1,c2]=available.courts,slot=c1.slots[0];
 const item=court=>({date,courtId:court.id,start:slot.start,tariffId:court.slots.find(s=>s.start===slot.start).tariffId});
 assert.equal((await f.player.request(f.portal+'/bookings',{items:[item(c1)],materials:[{materialId:hidden.id,quantity:1}],idempotencyKey:randomUUID()})).status,400,'material fora da reserva online');
 const created=await f.player.request(f.portal+'/bookings',{items:[item(c1)],materials:[{materialId:material.id,quantity:2}],idempotencyKey:randomUUID()});
 assert.equal(created.status,201,JSON.stringify(created.data));
 const booking=f.engine.business.get('agenda',created.data[0].id);assert.equal(booking.value,130);assert.deepEqual(booking.materials.map(x=>[x.name,x.quantity,x.unitValue]),[['Raquete',2,15]]);
 const other=await f.player.request(f.portal+'/bookings',{items:[item(c2)],materials:[{materialId:material.id,quantity:1}],idempotencyKey:randomUUID()});
 assert.equal(other.status,409,'as duas raquetes já estão alugadas nesse horário');
 assert.equal((await f.player.request(f.portal+'/bookings',{items:[item(c2)],idempotencyKey:randomUUID()})).status,201,'sem material a quadra 2 continua disponível');
});

test('Meus Dados recusa cidade que não existe na UF e normaliza o nome oficial',async t=>{
 const f=await fixture(t);const base={name:'Arena Sol',document:'52998224725',email:'dona@example.com',phone:'11988887777',zip:'01310100',address:'Rua A',number:'1',complement:'',district:'Centro'};
 assert.equal((await f.owner.request(f.app+'/settings/meus-dados',{...base,state:'MG',city:'muriaeds'},'PUT')).status,400);
 assert.equal((await f.owner.request(f.app+'/settings/meus-dados',{...base,state:'XX',city:'Muriaé'},'PUT')).status,400);
 assert.equal((await f.owner.request(f.app+'/settings/meus-dados',{...base,state:'MG',city:'muriae'},'PUT')).status,200);
 const saved=(await f.owner.request(f.app+'/bootstrap')).data.settings['meus-dados'];assert.equal(saved.city,'Muriaé');assert.equal(saved.phone,'(11) 98888-7777');assert.equal(saved.document,'529.982.247-25');
});

test('CPF/CNPJ alfanumérico em Meus Dados e nos cadastros; documento antigo gravado continua aceito',async t=>{
 const f=await fixture(t);const base={name:'Arena Sol',email:'dona@example.com',phone:'11988887777',zip:'01310100',address:'Rua A',number:'1',complement:'',district:'Centro',state:'SP',city:'São Paulo'};
 assert.equal((await f.owner.request(f.app+'/settings/meus-dados',{...base,document:'12.abc.345/01de-35'},'PUT')).status,200);
 assert.equal((await f.owner.request(f.app+'/bootstrap')).data.settings['meus-dados'].document,'12.ABC.345/01DE-35');
 assert.equal((await f.owner.request(f.app+'/settings/meus-dados',{...base,document:'12.ABC.345/01DE-36'},'PUT')).status,400);
 // Documento antigo com dígito errado já gravado: salvar outro campo sem mexer nele continua funcionando.
 f.engine.business.db.prepare("UPDATE settings SET data=? WHERE key='meus-dados'").run(JSON.stringify({...base,document:'11.222.333/0001-82'}));
 assert.equal((await f.owner.request(f.app+'/settings/meus-dados',{...base,document:'11.222.333/0001-82',number:'2'},'PUT')).status,200);
 const client=await f.owner.request(f.app+'/records/clientes',{name:'Maria da Silva',kind:'Pessoa física',document:'52998224725',status:'Ativo'},'POST');
 assert.equal(client.status,201,JSON.stringify(client.data));assert.equal(f.engine.business.get('clientes',client.data.id).document,'529.982.247-25');
 assert.equal((await f.owner.request(f.app+'/records/clientes',{name:'Errado',document:'529.982.247-24'},'POST')).status,400);
});
