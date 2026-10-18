import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlatform} from '../platform.mjs';
import {validCpf,validCnpj,normalizeOnboarding} from '../onboarding.mjs';

const testPassword='Senha-Teste-2026';
const profile=(extra={})=>({document:'529.982.247-25',phone:'(11) 98888-7777',cep:'01310-100',street:'Avenida Paulista',number:'1000',complement:'',district:'Bela Vista',city:'São Paulo',state:'SP',courts:[{name:'Quadra 1',sport:'Beach Tennis',floor:'Areia',covered:true},{name:'Quadra 2',sport:'Futevôlei',floor:'Areia',covered:false}],hours:[{day:'Segunda',start:'07:00',end:'22:00'},{day:'Sábado',start:'08:00',end:'18:00'}],hourlyPrice:'120',...extra});

async function fixture(t,{requireEmailVerification=true,mode='test'}={}){
 const directory=await mkdtemp(join(tmpdir(),'quadra-onboarding-')),mail=[],cepCalls=[];
 const smtpFactory=()=>({verify:async()=>true,sendMail:async message=>{mail.push(message);return {messageId:'smtp-test'};}});
 const cepLookup=async cep=>{cepCalls.push(cep);return cep==='01310100'?{found:true,street:'Avenida Paulista',district:'Bela Vista',city:'São Paulo',state:'SP'}:{found:false};};
 const server=await createPlatform({dataDirectory:directory,publicUrl:'https://arena.example',secureCookies:false,mode:'test',fetchImpl:async()=>{throw new Error('Sem chamadas externas neste teste');},smtpFactory,cepLookup,requireEmailVerification,mode});
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 function client(){let cookie='',csrf='';return {async request(path,body,method=body?'POST':'GET'){const response=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',cookie,'X-CSRF-Token':csrf,origin},body:body?JSON.stringify(body):undefined});const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const data=await response.json();if(data?.csrf)csrf=data.csrf;return {status:response.status,data};}};}
 server.platform.initializeAdmin({name:'Proprietário Teste',email:'admin@example.com',password:testPassword});
 const admin=client();assert.equal((await admin.request('/api/auth/login',{email:'admin@example.com',password:testPassword})).status,200);
 return {server,client,admin,mail,cepCalls,store:server.platform.store};
}

test('CPF e CNPJ são validados pelos dígitos verificadores',()=>{
 assert.equal(validCpf('529.982.247-25'),true);assert.equal(validCpf('529.982.247-24'),false);assert.equal(validCpf('111.111.111-11'),false);
 assert.equal(validCnpj('11.222.333/0001-81'),true);assert.equal(validCnpj('11.222.333/0001-82'),false);assert.equal(validCnpj('00.000.000/0000-00'),false);
 assert.equal(normalizeOnboarding({}),null);
});

test('cadastro completo grava perfil, quadras, horários, tarifa e página de reservas da arena',async t=>{
 const f=await fixture(t);
 const options=(await f.client().request('/api/onboarding/options')).data;assert.ok(options.sports.includes('Beach Tennis'));assert.equal(options.states.length,27);
 assert.deepEqual((await f.client().request('/api/onboarding/slug?value=arena-sol')).data,{value:'arena-sol',valid:true,available:true});
 const owner=f.client();
 const response=await owner.request('/api/auth/register',{name:'Dona da Arena',company:'Arena Sol',slug:'arena-sol',email:'dona@example.com',password:testPassword,profile:profile()});
 assert.equal(response.status,201,JSON.stringify(response.data));
 assert.equal((await f.client().request('/api/onboarding/slug?value=arena-sol')).data.available,false);
 const t1=f.store.bySlug('arena-sol');
 const stored=f.store.db.prepare('SELECT * FROM tenant_profiles WHERE tenant_id=?').get(t1.id);
 assert.equal(stored.document,'52998224725');assert.equal(stored.document_type,'CPF');assert.equal(stored.phone,'11988887777');assert.equal(stored.state,'SP');assert.equal(stored.courts,2);assert.equal(stored.hourly_price_cents,12000);assert.equal(stored.setup_status,'ready');
 const e=await f.server.platform.engine(t1);
 const courts=e.business.rows('quadras').sort((a,b)=>a.position-b.position);assert.deepEqual(courts.map(c=>[c.name,c.sport,c.covered,c.online,c.status]),[['Quadra 1','Beach Tennis','Sim','Sim','Ativo'],['Quadra 2','Futevôlei','Não','Sim','Ativo']]);
 assert.deepEqual(e.business.rows('horarios').map(h=>[h.day,h.start,h.end]).sort(),[['Segunda','07:00','22:00'],['Sábado','08:00','18:00']]);
 const tariffs=e.business.rows('tarifas');assert.equal(tariffs.length,2);assert.ok(tariffs.every(x=>x.value===120&&x.kind==='Avulsa'&&x.start==='07:00'&&x.end==='22:00'));
 const portal=f.store.portal(t1);assert.equal(portal.published,false);assert.match(portal.address,/Avenida Paulista, 1000/);assert.equal(portal.phone,'(11) 98888-7777');
 const summary=(await f.admin.request('/api/admin/overview')).data.tenants.find(x=>x.id===t1.id);assert.equal(summary.profile.city,'São Paulo');assert.deepEqual(summary.profile.sports,['Beach Tennis','Futevôlei']);
});

test('dados inválidos não criam conta nem empresa',async t=>{
 const f=await fixture(t);const owner=f.client();
 const base={name:'Dono',company:'Arena X',slug:'arena-x',email:'x@example.com',password:testPassword};
 for(const [extra,pattern] of [[{document:'123.456.789-00'},/CPF ou CNPJ/],[{phone:'1234'},/celular/],[{state:'XX'},/UF/],[{city:'Cidade Inventada'},/Cidade não encontrada/],[{city:'Muriaé'},/Cidade não encontrada em SP/],[{courts:[]},/ao menos uma quadra/],[{courts:Array.from({length:6},(_,i)=>({name:'Q'+i,sport:'Beach Tennis',floor:'Areia'}))},/até 5 quadras/],[{hours:[{day:'Segunda',start:'10:00',end:'10:30'}]},/1 hora/],[{hourlyPrice:'0'},/valor por hora/],[{planId:'start'},/plano escolhido/]]){
  const response=await owner.request('/api/auth/register',{...base,profile:profile(extra)});assert.equal(response.status,400,JSON.stringify(extra));assert.match(response.data.error,pattern);
 }
 assert.equal(f.store.bySlug('arena-x'),undefined);assert.equal(f.store.db.prepare("SELECT count(*) AS total FROM accounts WHERE email='x@example.com'").get().total,0);
});

test('plano publicado escolhido no cadastro amplia o limite de quadras e fica registrado',async t=>{
 const f=await fixture(t);
 assert.equal((await f.admin.request('/api/admin/plans/premium',{name:'Quadra Premium',amount:'3904.92',periodMonths:'12',courtLimit:'8',description:'Plano completo',published:true,amountCents:390492},'PUT')).status,200);
 const courts=Array.from({length:7},(_,i)=>({name:'Quadra '+(i+1),sport:'Pádel',floor:'Sintético',covered:true}));
 const response=await f.client().request('/api/auth/register',{name:'Dono',company:'Arena Padel',slug:'arena-padel',email:'padel@example.com',password:testPassword,profile:profile({courts,planId:'premium',document:'11.222.333/0001-81'})});
 assert.equal(response.status,201,JSON.stringify(response.data));
 const t1=f.store.bySlug('arena-padel'),stored=f.store.db.prepare('SELECT * FROM tenant_profiles WHERE tenant_id=?').get(t1.id);
 assert.equal(stored.desired_plan_id,'premium');assert.equal(stored.document_type,'CNPJ');assert.equal((await f.server.platform.engine(t1)).business.rows('quadras').length,7);
});

test('consulta de CEP passa pelo servidor e valida o formato',async t=>{
 const f=await fixture(t);const c=f.client();
 assert.deepEqual((await c.request('/api/onboarding/cep/01310100')).data,{found:true,street:'Avenida Paulista',district:'Bela Vista',city:'São Paulo',state:'SP'});
 assert.equal((await c.request('/api/onboarding/cep/99999999')).data.found,false);
 assert.equal((await c.request('/api/onboarding/cep/123')).status,400);assert.deepEqual(f.cepCalls,['01310100','99999999']);
});

test('demonstração pode dispensar a confirmação de e-mail; a plataforma oficial sempre exige',async t=>{
 const demo=await fixture(t,{requireEmailVerification:false});const owner=demo.client();
 const created=await owner.request('/api/auth/register',{name:'Dono Demo',company:'Arena Demo',slug:'arena-demo',email:'demo@example.com',password:testPassword,profile:profile()});
 assert.equal(created.status,201);assert.equal(created.data.emailVerificationRequired,false);assert.equal(demo.mail.length,0);
 assert.equal((await owner.request('/api/auth/login',{email:'demo@example.com',password:testPassword})).status,200);
 assert.equal((await demo.client().request('/api/session')).data.emailVerificationRequired,false);
 const official=await fixture(t);const other=official.client();
 assert.equal((await other.request('/api/auth/register',{name:'Dono',company:'Arena Oficial',slug:'arena-oficial',email:'oficial@example.com',password:testPassword})).data.emailVerificationRequired,true);
 assert.equal((await other.request('/api/auth/login',{email:'oficial@example.com',password:testPassword})).status,403);
 assert.equal((await official.client().request('/api/session')).data.emailVerificationRequired,true);
 await assert.rejects(createPlatform({dataDirectory:join(tmpdir(),'nunca-criado'),mode:'production',requireEmailVerification:false}),/demonstração/);
});
