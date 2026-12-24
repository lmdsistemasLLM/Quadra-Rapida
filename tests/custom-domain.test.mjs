import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlatform} from '../platform.mjs';
import {parseDomain} from '../custom-domain.mjs';
import {featureOn,normalizeFeatures} from '../features.mjs';

const TARGET='app.plataforma.example',IP='203.0.113.10',OWN='reservas.arena-um.com.br',password='Senha-Dominio-2026';
const profile={document:'11222333000181',phone:'11988887777',cep:'01310100',street:'Rua A',number:'1',complement:'',district:'Centro',city:'São Paulo',state:'SP',courts:[{name:'Q1',sport:'Beach Tennis',floor:'Areia'}],hours:['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map(day=>({day,start:'07:00',end:'23:00'})),hourlyPrice:'100'};

async function fixture(t,{target=TARGET}={}){
 const directory=await mkdtemp(join(tmpdir(),'quadra-dominio-')),mails=[],zone={[TARGET]:{a:[IP]}},net={down:false,probe:true};
 const ask=type=>async host=>{if(net.down)throw Object.assign(new Error('timeout'),{code:'ETIMEOUT'});const list=zone[host]?.[type];if(!list)throw Object.assign(new Error('x'),{code:'ENOTFOUND'});return list;};
 const server=await createPlatform({dataDirectory:directory,publicUrl:'https://'+TARGET,secureCookies:false,mode:'test',requireEmailVerification:false,domainTarget:target,
  domainDns:{cname:ask('cname'),a:ask('a'),aaaa:ask('aaaa')},domainProbe:async()=>net.probe,fetchImpl:async()=>{throw new Error('offline');},
  smtpFactory:()=>({verify:async()=>true,sendMail:async m=>{mails.push(m);return {messageId:'x'};}})});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port,{store}=server.platform;
 t.after(async()=>{await new Promise(r=>{server.close(r);server.closeAllConnections();});await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 // http.request porque o fetch não deixa trocar o Host, que é como o Caddy entrega o domínio da arena.
 const client=(host='127.0.0.1:'+port)=>{let cookie='',csrf='';const c={setCookie:'',request:(path,body,method=body?'POST':'GET',headers={})=>new Promise((ok,bad)=>{const q=http.request({port,host:'127.0.0.1',path,method,headers:{host,origin:'http://'+host,'content-type':'application/json',cookie,'x-csrf-token':csrf,...headers}},res=>{let text='';res.on('data',x=>text+=x);res.on('end',()=>{let data=null;try{data=JSON.parse(text);}catch{}const set=res.headers['set-cookie']?.[0];if(set){c.setCookie=set;cookie=set.split(';')[0];}if(data?.csrf)csrf=data.csrf;ok({status:res.statusCode,headers:res.headers,text,data});});});q.on('error',bad);q.end(body?JSON.stringify(body):undefined);})};return c;};
 const arena=async(slug,document,email)=>{const owner=client();const r=await owner.request('/api/auth/register',{name:'Dono',company:'Arena '+slug,slug,email,password,profile:{...profile,document}});assert.equal(r.status,201,r.text);
  const tenant=store.bySlug(slug);store.db.prepare("UPDATE tenants SET access_mode='manual' WHERE id=?").run(tenant.id);store.savePortal({id:tenant.owner_id},tenant,{...store.portal(tenant),published:true});store.saveFeatures({id:'t'},tenant,{'dominio-proprio':true});
  await owner.request('/api/auth/login',{email,password});return {tenant,owner,api:(path,body,method)=>owner.request('/app/'+slug+'/api'+path,body,method)};};
 return {store,zone,net,mails,client,arena,server};
}
const player={name:'Jogador Um',email:'jogador@dominio.local',password,profile:{phone:'11977776666',document:'52998224725'}};

test('domínio digitado: limpa, separa o nome do registro e recusa o que não é domínio',()=>{
 assert.deepEqual(parseDomain(' https://Reservas.Arena.com.br/quadras '),{domain:'reservas.arena.com.br',name:'reservas',apex:false});
 assert.deepEqual(parseDomain('arena.com.br'),{domain:'arena.com.br',name:'@',apex:true});
 assert.deepEqual(parseDomain('arena.com'),{domain:'arena.com',name:'@',apex:true});
 assert.deepEqual(parseDomain('quadras.sp.arena.com'),{domain:'quadras.sp.arena.com',name:'quadras.sp',apex:false});
 assert.equal(parseDomain('praça.com.br').domain,'xn--praa-2oa.com.br');
 for(const bad of ['','arena','com.br','10.0.0.1','a b.com','-x.com','arena.com:8080'])assert.throws(()=>parseDomain(bad),undefined,bad);
});

test('módulo começa desligado, inclusive em arena antiga, e os outros continuam ligados',()=>{
 assert.equal(featureOn({},'dominio-proprio'),false);assert.equal(featureOn(undefined,'dominio-proprio'),false);assert.equal(featureOn({},'caixa'),true);
 assert.deepEqual(normalizeFeatures({'dominio-proprio':true,caixa:false,agenda:false}),{'dominio-proprio':true,caixa:false});
 assert.deepEqual(normalizeFeatures({'dominio-proprio':false}),{});
});

test('do cadastro ao ar: aguardando, destino errado, HTTPS e ativo',async t=>{
 const f=await fixture(t),a=await f.arena('arena-um','11222333000181','um@dominio.local');
 f.store.saveFeatures({id:'t'},a.tenant,{});assert.equal((await a.api('/domain')).status,403,'módulo desligado');
 f.store.saveFeatures({id:'t'},a.tenant,{'dominio-proprio':true});
 assert.equal((await a.api('/domain',{domain:TARGET},'PUT')).status,400,'endereço da plataforma');
 let d=(await a.api('/domain',{domain:OWN},'PUT')).data;
 assert.equal(d.status,'aguardando');assert.deepEqual(d.records,[{type:'CNAME',name:'reservas',value:TARGET}]);
 d=(await a.api('/domain/check',{})).data;assert.equal(d.status,'aguardando');
 const allow='/api/internal/domains/allow?domain='+OWN,local=f.client();
 assert.equal((await local.request(allow)).status,404,'sem DNS certo não há certificado');
 assert.notEqual((await f.client(OWN).request('/')).text.includes('qr-portal'),true,'sem DNS certo o domínio não abre a arena');
 f.zone[OWN]={cname:['site.outro.example'],a:['198.51.100.1']};d=(await a.api('/domain/check',{})).data;
 assert.deepEqual([d.status,d.problem,d.found],['corrigir','destino','site.outro.example']);
 f.zone[OWN]={a:[IP],aaaa:['2001:db8::1']};d=(await a.api('/domain/check',{})).data;assert.deepEqual([d.status,d.problem],['corrigir','ipv6']);
 f.zone[OWN]={cname:[TARGET],a:[IP]};f.net.probe=false;d=(await a.api('/domain/check',{})).data;assert.equal(d.status,'ativando');
 assert.equal((await local.request(allow)).status,200);assert.equal((await local.request(allow,null,'GET',{'x-forwarded-for':'198.51.100.7'})).status,404,'pergunta de fora da máquina');
 assert.equal(f.store.domains.pageUrl(a.tenant,'https://'+TARGET),`https://${TARGET}/reservar/arena-um`,'links só mudam com o domínio no ar');
 f.net.probe=true;d=(await a.api('/domain/check',{})).data;assert.equal(d.status,'ativo');
 assert.equal(f.store.domains.pageUrl(a.tenant,'https://'+TARGET),'https://'+OWN);
 assert.ok((await a.api('/notifications')).data.some(n=>/Domínio próprio no ar/.test(n.title)));
});

test('domínio principal usa registro A e o www acompanha',async t=>{
 const f=await fixture(t),a=await f.arena('arena-um','11222333000181','um@dominio.local');
 let d=(await a.api('/domain',{domain:'arena-um.com.br'},'PUT')).data;assert.deepEqual(d.records,[{type:'A',name:'@',value:IP}]);
 f.zone['arena-um.com.br']={a:[IP]};assert.equal((await a.api('/domain/check',{})).data.status,'ativo');
 const www=await f.client('www.arena-um.com.br').request('/?dividir=abc');assert.equal(www.status,302);assert.equal(www.headers.location,'https://arena-um.com.br/?dividir=abc');
});

test('no domínio próprio só existe a página de reservas, com login e e-mails no mesmo endereço',async t=>{
 const f=await fixture(t),a=await f.arena('arena-um','11222333000181','um@dominio.local');f.zone[OWN]={cname:[TARGET],a:[IP]};
 await a.api('/domain',{domain:OWN},'PUT');await a.api('/domain/check',{});
 const p=f.client(OWN),home=await p.request('/');assert.equal(home.status,200);assert.match(home.text,/<meta name="qr-portal" content="arena-um">/);
 assert.equal((await p.request('/platform.css')).status,200);
 for(const path of ['/admin','/conta','/entrar','/cadastro','/app/arena-um/','/reservar/arena-um','/reservar/outra','/downloads/robo-impressao-windows.zip','/index.html','/data/x.js','/.env']){const r=await p.request(path);assert.equal(r.status,302,path);assert.equal(r.headers.location,'/',path);}
 for(const path of ['/api/admin/overview','/api/companies','/api/auth/login','/api/license-control'])assert.ok([401,404].includes((await p.request(path)).status),path);
 assert.equal((await p.request('/api/auth/register',{...player,company:'x',slug:'nova-arena'})).status>=400,true,'conta da plataforma não nasce aqui');assert.equal(f.store.bySlug('nova-arena'),undefined);
 assert.equal((await p.request('/api/session')).data.name,'Arena arena-um');
 assert.equal((await p.request('/api/register',player)).status,201);
 const login=await p.request('/api/login',{email:player.email,password});assert.equal(login.status,200,login.text);assert.match(p.setCookie,/qp_customer=\w+; Path=\/;/);
 assert.equal((await p.request('/api/bookings')).status,200);
 assert.equal((await p.request('/api/login',{email:player.email,password},'POST',{origin:'https://outro.example'})).status,403);
 // Nova senha: o link chega no domínio da arena e funciona nele.
 f.store.integrations.save('platform','smtp',{host:'smtp.x.example',port:587,user:'u',password:'p',from:'nao-responda@x.example'});
 await p.request('/api/forgot',{email:player.email});await f.store.integrations.flush({force:true});
 const link=f.mails.at(-1)?.text.match(/https:\/\/\S+token=(\w+)\S*/);assert.ok(link,'e-mail enviado');assert.ok(link[0].startsWith(`https://${OWN}/acesso?token=`));assert.ok(!f.mails.at(-1).text.includes(TARGET+'/reservar'));
 assert.equal((await p.request('/acesso?token='+link[1])).status,200);
 assert.equal((await p.request('/api/auth/consume',{token:link[1],purpose:'reset',password:'Outra-Senha-2026'})).status,200);
 await p.request('/api/login',{email:player.email,password:'Outra-Senha-2026'});assert.equal((await p.request('/api/logout',{})).status,200);assert.match(p.setCookie,/qp_customer=; Path=\/;/);
 // O endereço da plataforma continua abrindo a mesma página.
 const old=await f.client().request('/reservar/arena-um');assert.equal(old.status,200);assert.ok(!old.text.includes('qr-portal'));
});

test('domínio que para: só sai do ar na segunda falha, avisa a arena e volta sozinho',async t=>{
 const f=await fixture(t),a=await f.arena('arena-um','11222333000181','um@dominio.local'),due=()=>f.store.db.prepare('UPDATE tenant_domains SET next_check=0').run();f.zone[OWN]={cname:[TARGET],a:[IP]};
 await a.api('/domain',{domain:OWN},'PUT');await a.api('/domain/check',{});const changes=[],poll=async()=>{due();await f.store.domains.poll((id,c)=>changes.push(c.to));return f.store.domains.row(a.tenant.id).status;};
 f.net.down=true;for(let i=0;i<3;i++)assert.equal(await poll(),'ativo','falha de rede não derruba');f.net.down=false;
 delete f.zone[OWN];assert.equal(await poll(),'ativo');assert.equal(await poll(),'corrigir');assert.equal(f.store.domains.activeOrigin(a.tenant.id),'');
 f.zone[OWN]={cname:[TARGET],a:[IP]};assert.equal(await poll(),'ativo');assert.deepEqual(changes,['corrigir','ativo']);
});

test('um domínio é de uma arena só; desligar o módulo ou remover tira o acesso',async t=>{
 const f=await fixture(t),a=await f.arena('arena-um','11222333000181','um@dominio.local'),b=await f.arena('arena-dois','12345678000195','dois@dominio.local');f.zone[OWN]={cname:[TARGET],a:[IP]};
 await a.api('/domain',{domain:OWN},'PUT');assert.equal((await b.api('/domain',{domain:OWN},'PUT')).status,409);
 await a.api('/domain/check',{});
 f.store.saveFeatures({id:'t'},a.tenant,{});assert.equal(f.store.domains.activeOrigin(a.tenant.id),'');assert.equal(f.store.domains.allowed(OWN),false);
 let r=await f.client(OWN).request('/');assert.equal(r.status,404);assert.match(r.text,/Reservas indisponíveis/);
 f.store.saveFeatures({id:'t'},a.tenant,{'dominio-proprio':true});assert.equal((await a.api('/domain',null,'DELETE')).data.domain,null);
 r=await f.client(OWN).request('/admin',null,'GET',{'x-dominio-arena':'1'});assert.equal(r.status,404);assert.match(r.text,/Reservas indisponíveis/);
 assert.equal((await b.api('/domain',{domain:OWN},'PUT')).status,200);
});

test('sem endereço definitivo da plataforma a função avisa que não está disponível',async t=>{
 const f=await fixture(t,{target:''}),a=await f.arena('arena-um','11222333000181','um@dominio.local');
 assert.deepEqual((await a.api('/domain')).data,{ready:false,domain:null});assert.equal((await a.api('/domain',{domain:OWN},'PUT')).status,409);
});
