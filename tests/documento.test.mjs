// CPF, CNPJ numérico e CNPJ alfanumérico (regras do License Control desde julho de 2026).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {normalizarDocumento,documentoValido,tipoDocumento,formatarDocumento,mascararDocumento} from '../document.mjs';
import {createPlatform} from '../platform.mjs';
import {createLicenseControl} from '../license-control.mjs';

test('normalizarDocumento mantém letras, tira pontuação e passa para maiúsculas',()=>{
 assert.equal(normalizarDocumento('12.abc.345/01de-35'),'12ABC34501DE35');
 assert.equal(normalizarDocumento(' 529.982.247-25 '),'52998224725');
 assert.equal(normalizarDocumento(null),'');
});

test('validação de CPF, CNPJ numérico e CNPJ alfanumérico',()=>{
 assert.equal(documentoValido('529.982.247-25'),true);assert.equal(tipoDocumento('529.982.247-25'),'cpf');
 assert.equal(documentoValido('529.982.247-24'),false);assert.equal(documentoValido('111.111.111-11'),false);
 assert.equal(documentoValido('11.222.333/0001-81'),true);assert.equal(tipoDocumento('11222333000181'),'cnpj');
 assert.equal(documentoValido('11.222.333/0001-82'),false);assert.equal(documentoValido('00.000.000/0000-00'),false);
 assert.equal(documentoValido('12.ABC.345/01DE-35'),true);assert.equal(documentoValido('12.abc.345/01de-35'),true);
 assert.equal(documentoValido('12.ABC.345/01DE-36'),false);assert.equal(documentoValido('12ABC34501DEAB'),false,'dígitos verificadores precisam ser números');
 assert.equal(documentoValido('123'),false);assert.equal(documentoValido(''),false);
});

test('formatação e máscara: CPF até 11 números, CNPJ acima disso ou com letra, no máximo 18 caracteres',()=>{
 assert.equal(formatarDocumento('52998224725'),'529.982.247-25');assert.equal(formatarDocumento('11222333000181'),'11.222.333/0001-81');assert.equal(formatarDocumento('12abc34501de35'),'12.ABC.345/01DE-35');
 assert.equal(mascararDocumento('5299822'),'529.982.2');assert.equal(mascararDocumento('52998224725'),'529.982.247-25');
 assert.equal(mascararDocumento('112223330001'),'11.222.333/0001');assert.equal(mascararDocumento('12ab'),'12.AB');
 assert.equal(mascararDocumento('12abc34501de35999').length,18);
});

test('migração do banco mestre: licenças antigas ganham tipo_documento pelo tamanho',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE license_tenants(tenant_id TEXT PRIMARY KEY,cnpj TEXT NOT NULL,empresa TEXT NOT NULL DEFAULT '',nome_fantasia TEXT NOT NULL DEFAULT '',produto TEXT NOT NULL DEFAULT '',status TEXT NOT NULL,validade TEXT,ativo INTEGER NOT NULL,group_id TEXT,group_name TEXT,updated_at TEXT NOT NULL,received_at TEXT NOT NULL)`);
 db.prepare("INSERT INTO license_tenants VALUES('antigo','01222333000181','','','','active',NULL,1,NULL,NULL,'2026-01-01','2026-01-01')").run();
 const lc=createLicenseControl({db,syncToken:'x'});
 const row=db.prepare("SELECT * FROM license_tenants WHERE tenant_id='antigo'").get();
 assert.equal(row.tipo_documento,'cnpj');assert.equal(row.cnpj,'01222333000181','zero à esquerda preservado');
 assert.equal(lc.isActive('01.222.333/0001-81'),true);
});

const testPassword='Senha-Teste-2026',syncToken='token-documento-teste',SYNC='/api/internal/license-control/tenants/sync';
const profile=document=>({document,phone:'11988887777',cep:'01310100',street:'Rua A',number:'1',complement:'',district:'Centro',city:'São Paulo',state:'SP',courts:[{name:'Q1',sport:'Beach Tennis',floor:'Areia'}],hours:[{day:'Segunda',start:'07:00',end:'22:00'}],hourlyPrice:'100'});
const payload=extra=>({tenant_id:'lc-1',empresa:'Maria da Silva',nome_fantasia:'Maria da Silva',produto:'Quadra Rápida',status:'active',validade:'2027-12-31T00:00:00.000Z',ativo:true,updated_at:'2026-12-09T12:00:00.000Z',...extra});
async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'quadra-documento-'));
 const server=await createPlatform({dataDirectory:directory,publicUrl:'https://arena.example',secureCookies:false,mode:'production',licenseSyncToken:syncToken,smtpFactory:()=>({verify:async()=>true,sendMail:async()=>({messageId:'x'})}),fetchImpl:async()=>{throw new Error('sem rede');},cepLookup:async()=>({found:false})});
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(r=>{server.close(r);server.closeAllConnections();});await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 const post=async(path,body,headers={})=>{const r=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json',origin,...headers},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};};
 const sync=body=>post(SYNC,body,{authorization:'Bearer '+syncToken});
 const register=(slug,document)=>post('/api/auth/register',{name:'Dona',company:'Arena '+slug,slug,email:slug+'@example.com',password:testPassword,profile:profile(document)});
 return {store:server.platform.store,sync,register};
}

test('sincronização: CPF com tipo_documento, CNPJ sem o campo, CNPJ alfanumérico e documento inválido',async t=>{
 const f=await fixture(t);
 assert.deepEqual((await f.sync(payload({cnpj:'52998224725',tipo_documento:'cpf'}))).data,{success:true,action:'created'});
 assert.equal((await f.sync(payload({tenant_id:'lc-2',cnpj:'11222333000181',empresa:'Arena Sol LTDA'}))).status,200);
 assert.equal((await f.sync(payload({tenant_id:'lc-3',cnpj:'12.abc.345/01de-35'}))).status,200);
 const list=f.store.licenses.list(),byId=Object.fromEntries(list.map(l=>[l.tenant_id,l]));
 assert.equal(byId['lc-1'].tipo_documento,'cpf');assert.equal(byId['lc-2'].tipo_documento,'cnpj');assert.equal(byId['lc-3'].cnpj,'12ABC34501DE35');
 for(const bad of [{cnpj:'12ABC34501DE36'},{cnpj:'52998224724'},{cnpj:'52998224725',tipo_documento:'cnpj'},{cnpj:'11222333000181',tipo_documento:'rg'}]){const r=await f.sync(payload({tenant_id:'lc-x',...bad}));assert.equal(r.status,400,JSON.stringify(bad));}
 assert.equal(f.store.licenses.isActive('529.982.247-25'),true);assert.equal(f.store.licenses.isActive('12.ABC.345/01DE-35'),true);
});

test('arena com CPF e com CNPJ alfanumérico abrem com a licença; arena antiga com CNPJ continua igual',async t=>{
 const f=await fixture(t);
 assert.equal((await f.register('arena-cpf','529.982.247-25')).status,201);
 assert.equal((await f.register('arena-alfa','12.abc.345/01de-35')).status,201);
 assert.equal((await f.register('arena-antiga','11.222.333/0001-81')).status,201);
 const cpf=f.store.bySlug('arena-cpf'),alfa=f.store.bySlug('arena-alfa'),antiga=f.store.bySlug('arena-antiga');
 assert.equal(cpf.cnpj,'52998224725');assert.equal(alfa.cnpj,'12ABC34501DE35');assert.equal(antiga.cnpj,'11222333000181');
 assert.equal(f.store.accessible(cpf),false);
 await f.sync(payload({cnpj:'52998224725',tipo_documento:'cpf'}));
 await f.sync(payload({tenant_id:'lc-alfa',cnpj:'12ABC34501DE35'}));
 await f.sync(payload({tenant_id:'lc-antiga',cnpj:'11222333000181'}));
 assert.equal(f.store.accessible(f.store.bySlug('arena-cpf')),true);assert.equal(f.store.accessible(f.store.bySlug('arena-alfa')),true);assert.equal(f.store.accessible(f.store.bySlug('arena-antiga')),true);
 const repeated=await f.register('arena-copia','52998224725');assert.equal(repeated.status,409);
 assert.equal((await f.register('arena-ruim','12.ABC.345/01DE-36')).status,400);
});
