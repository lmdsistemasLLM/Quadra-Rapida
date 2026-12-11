import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlatform} from '../platform.mjs';

// Cadastro novo: aviso para a LMD ao confirmar o e-mail, demonstração só de leitura por 7 dias e situação comercial.
const senha='Senha-Teste-2026';
const profile={document:'11444777000161',phone:'11988887777',cep:'01310100',street:'Rua das Quadras',number:'100',complement:'',district:'Centro',city:'São Paulo',state:'SP',courts:[{name:'Quadra 1',sport:'Beach Tennis',floor:'Areia',covered:true}],hourlyPrice:'120',hours:[{day:'Segunda',start:'07:00',end:'22:00'}]};

test('cadastro avisa a LMD, libera demonstração só de leitura e expira em 7 dias',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'quadra-demo-')),mail=[];
 const server=await createPlatform({dataDirectory:directory,publicUrl:'https://quadra.example.com',secureCookies:false,mode:'production',smtpFactory:()=>({verify:async()=>true,sendMail:async m=>{mail.push(m);return {messageId:'x'};}})});
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(r=>{server.close(r);server.closeAllConnections();});await rm(directory,{recursive:true,force:true});});
 const client=()=>{let cookie='',csrf='';return {async request(path,body,method=body?'POST':'GET'){const r=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',cookie,'X-CSRF-Token':csrf,origin},body:body?JSON.stringify(body):undefined});const set=r.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const data=await r.json().catch(()=>null);if(data?.csrf)csrf=data.csrf;return {status:r.status,data};}};};
 const {store}=server.platform;
 store.integrations.save('platform','smtp',{host:'smtp.example.com',port:587,user:'envio@example.com',password:'smtp-teste',from:'envio@example.com'});
 store.saveLeadRecipients({id:'teste'},{emails:'comercial@example.com, vendas@example.com'});

 const owner=client();
 assert.equal((await owner.request('/api/auth/register',{name:'Maria Souza',company:'Arena Sol',slug:'arena-sol',email:'maria@example.com',password:senha,profile})).status,201);
 await store.integrations.flush({force:true});
 assert.equal(mail.filter(m=>m.to==='comercial@example.com').length,0,'sem aviso antes de confirmar o e-mail');
 const link=mail.find(m=>m.to==='maria@example.com').text.match(/https?:\/\/\S+\/acesso\?\S+/)[0],params=new URL(link).searchParams;
 assert.equal((await owner.request('/api/auth/consume',{token:params.get('token'),purpose:'verify'})).status,200);
 await store.integrations.flush({force:true});
 const lead=mail.find(m=>m.to==='comercial@example.com');
 assert.ok(lead,'aviso enviado ao setor responsável');assert.ok(mail.find(m=>m.to==='vendas@example.com'));
 assert.match(lead.subject,/Arena Sol/);assert.match(lead.text,/Maria Souza/);assert.match(lead.text,/\(11\) 98888-7777/);assert.match(lead.text,/https:\/\/quadra\.example\.com\/admin/);

 // Demonstração liberada enquanto a arena aguarda licença.
 assert.equal((await owner.request('/api/auth/login',{email:'maria@example.com',password:senha})).status,200);
 const companies=(await owner.request('/api/companies')).data;
 assert.equal(companies.demo.available,true);assert.ok(companies.demo.until);assert.equal(companies.companies.length,1);
 const prefix=companies.demo.path.replace(/\/$/,'')+'/api';
 const tenant=(await owner.request(prefix+"/tenant")).data;assert.ok(tenant.demo,JSON.stringify(tenant)+prefix);
 const boot=(await owner.request(prefix+'/bootstrap'));assert.equal(boot.status,200);
 assert.equal(boot.data.records.quadras.length,4);assert.ok(boot.data.records.agenda.length>20,'agenda fictícia preenchida');
 assert.ok(!JSON.stringify(boot.data).includes('maria@example.com'),'quem olha a demonstração não aparece nos dados dela');
 // Conteúdo em todas as telas: aulas, lanchonete com fotos, financeiro, sócios e agenda variada.
 const r=boot.data.records;
 for(const key of ['escolinha','professores','planos-aulas','matriculas','mensalidades-aulas','frequencias','aulas','produtos-lanchonete','pedidos-lanchonete','mesas-lanchonete','lancamentos','categorias-financeiro','socios','cobrancas-socios','materiais','cobrancas-avulso','creditos'])assert.ok(r[key]?.length>0,'demonstração com '+key);
 assert.ok(r.clientes.every(c=>/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(c.document||'')),'clientes com CPF');
 assert.ok(new Set(r.agenda.map(b=>b.kind)).size>=3,'tipos de locação variados');assert.ok(new Set(r.agenda.map(b=>b.value)).size>=3,'valores variados');
 assert.ok(r.agenda.some(b=>b.materials?.length),'aluguel de material na agenda');
 const demoT=store.db.prepare('SELECT * FROM tenants WHERE is_demo=1').get(),e=await server.platform.engine(demoT);
 assert.ok(e.business.photos.list('quadras',r.quadras[0].id).length>0,'quadra com foto');assert.ok(r['produtos-lanchonete'].some(p=>e.business.photos.list('produtos-lanchonete',p.id).length),'produto com foto');
 // Página de reservas da demonstração: publicada, aberta a qualquer pessoa, sem entrar nem reservar.
 const visitor=client(),pub='/reservar/'+demoT.slug+'/api';
 const session=(await visitor.request(pub+'/session')).data;assert.equal(session.demo,true);assert.equal(session.portal.published,true);assert.ok(session.portal.cover.startsWith('data:image/jpeg'));
 const avail=await visitor.request(pub+'/availability?date='+new Date(Date.now()+86400000).toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}));assert.equal(avail.data?.courts?.length,4,JSON.stringify(avail));
 assert.equal((await visitor.request(pub+'/login',{email:'x@example.com',password:'x'})).status,403);
 const blocked=await owner.request(prefix+'/records/clientes',{name:'Teste'});
 assert.equal(blocked.status,403);assert.match(blocked.data.error,/demonstração não é possível salvar/);
 // O administrador da plataforma pode personalizar a demonstração (sem pagamentos, integrações nem usuários reais).
 server.platform.initializeAdmin({name:'Dono da Plataforma',email:'admin@example.com',password:senha});
 const admin=client();assert.equal((await admin.request('/api/auth/login',{email:'admin@example.com',password:senha})).status,200);
 assert.equal((await admin.request(prefix+'/tenant')).data.demo.editable,true);assert.equal((await owner.request(prefix+'/tenant')).data.demo.editable,false);
 const edited=await admin.request(prefix+'/records/clientes',{name:'Cliente da vitrine',kind:'Pessoa física',status:'Ativo'});assert.equal(edited.status,201,JSON.stringify(edited.data));
 assert.ok((await owner.request(prefix+'/bootstrap')).data.records.clientes.some(c=>c.name==='Cliente da vitrine'),'visitantes veem o que o administrador salvou');
 assert.equal((await admin.request(prefix+'/pdv/config',{idleTitle:'Bem-vindo'},'PUT')).status,200);
 for(const [path,body,method] of [['/integrations/mercadopago',{accessToken:'x'},'PUT'],['/finance/config',{},'PUT'],['/records/usuarios',{name:'X',email:'x@example.com'},'POST']]){const r=await admin.request(prefix+path,body,method);assert.equal(r.status,403,path);assert.match(r.data.error,/pagamentos, integrações nem usuários/);}
 // Demonstração não aparece entre as arenas do painel administrativo.
 assert.ok(!store.db.prepare('SELECT 1 FROM tenants WHERE is_demo=1 AND slug=?').get('arena-sol'));

 // Situação comercial.
 const t1=store.bySlug('arena-sol');assert.equal(t1.lead_status,'novo');
 store.setLead({id:'admin'},t1,{status:'em_contato',note:'Ligar segunda.'});
 assert.equal(store.bySlug('arena-sol').lead_status,'em_contato');assert.equal(store.bySlug('arena-sol').lead_note,'Ligar segunda.');
 assert.throws(()=>store.setLead({id:'admin'},t1,{status:'qualquer'}),/Situação inválida/);

 // Depois de 7 dias a demonstração fecha.
 store.db.prepare('UPDATE accounts SET created_at=? WHERE email=?').run(new Date(Date.now()-8*86400000).toISOString(),'maria@example.com');
 const expired=await owner.request(prefix+'/bootstrap');assert.equal(expired.status,403);
 assert.equal((await owner.request('/api/companies')).data.demo.available,false);
});
