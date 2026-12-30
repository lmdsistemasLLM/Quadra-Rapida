import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {planTables} from '../catalog.mjs';
import {buildGroups,buildProducts,guessProductMapping,productSheet} from '../product-import.mjs';

async function fixture(t){
 const server=await createApp({databasePath:':memory:'});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{await new Promise(r=>{server.close(r);server.closeAllConnections();});});
 const origin='http://127.0.0.1:'+server.address().port;let cookie='',csrf='';
 const api=async(path,body,method=body?'POST':'GET')=>{const res=await fetch(origin+'/api'+path,{method,headers:{'content-type':'application/json',cookie,'x-csrf-token':csrf,origin},body:body?JSON.stringify(body):undefined});const data=await res.json();const set=res.headers.get('set-cookie');if(set)cookie=set.split(';')[0];if(data.csrf)csrf=data.csrf;return{status:res.status,data};};
 await api('/setup',{name:'Gestor',email:'gestor@example.com',password:'SenhaDeTeste-2026',demo:false});
 return{api,list:async key=>(await api('/records/'+key)).data,sheet:async()=>{const res=await fetch(origin+'/api/products/sheet',{headers:{cookie}});assert.equal(res.status,200);assert.equal(Buffer.from(await res.arrayBuffer()).subarray(0,2).toString(),'PK');
  // O leitor de .xlsx precisa do navegador (DOMParser): a volta do arquivo de verdade é conferida em review:arena.
  const list=async key=>(await api('/records/'+key)).data;return productSheet({products:await list('produtos-lanchonete'),categories:await list('categorias-produtos-lanchonete'),groups:await list('grupos-complementos')}).map(x=>({name:x.name,rows:[x.columns.map(c=>c.title),...x.rows.map(r=>r.map(String))]}));}};
}
const parse=([p,a])=>{const map=guessProductMapping(p.rows[0]);return{records:buildProducts(p.rows.slice(1).map(row=>Object.fromEntries(map.map((k,i)=>[k,row[i]??''])))),groups:buildGroups(a.rows)};};
const column=(sheet,name)=>sheet.rows[0].indexOf(name),line=(sheet,...values)=>sheet.rows.find(r=>values.every(v=>r.includes(v)));

test('planilha de produtos: sai preenchida, volta sem mudança e atualiza com antes e depois',async t=>{
 const f=await fixture(t);
 const start=buildProducts([{name:'X-Burger',category:'Lanches',value:'25',cost:'10',stock:'8',addons:'Bacon=4 | Queijo=3',removals:'Cebola'},{name:'Açaí',size:'300 ml',value:'15',cost:'5'},{name:'Açaí',size:'500 ml',value:'22',cost:'7'},{name:'Água',value:'4',barcode:'789'}]);
 assert.equal((await f.api('/products/import',{records:start})).data.totals.novo,3);
 const before=await f.list('produtos-lanchonete');let tabs=await f.sheet();assert.deepEqual(tabs.map(x=>x.name),['Produtos','Adicionais','Como alterar']);
 assert.equal(tabs[0].rows.length,5);assert.equal(guessProductMapping(tabs[0].rows[0]).filter(x=>!x).length,0,'todas as colunas são reconhecidas');
 let sent=parse(tabs),same=(await f.api('/products/import',{...sent,overwrite:true})).data;
 assert.deepEqual([same.totals,same.groups.totals],[{novo:0,completado:0,existente:3,erro:0},{novo:0,completado:0,existente:2,erro:0}]);
 assert.deepEqual(await f.list('produtos-lanchonete'),before,'sem mudança nada é gravado');

 // Reajuste, troca de nome, tamanho novo e preço do adicional.
 const [p,a]=tabs,price=column(p,'valor');line(p,'X-Burger')[price]='27,5';line(p,'X-Burger')[column(p,'nome')]='X-Burger da casa';line(p,'500 ml')[price]='24';line(p,'500 ml')[column(p,'custo')]='8';line(p,'Água')[price]='';
 p.rows.push(['Açaí','','700 ml','30'],['Suco','Bebidas','','9','','5']);line(a,'Bacon')[column(a,'valor_item')]='5';
 sent=parse(tabs);
 const old=(await f.api('/products/import',{...sent,update:true,dryRun:true})).data;assert.ok(!old.rows.find(r=>r.name==='X-Burger da casa').changes,'sem a opção, preço e nome ficam como estão');
 const preview=(await f.api('/products/import',{...sent,overwrite:true,dryRun:true})).data;assert.deepEqual(preview.totals,{novo:1,completado:2,existente:1,erro:0});
 assert.deepEqual(preview.rows.find(r=>r.name==='X-Burger da casa').changes,[{label:'Nome',from:'X-Burger',to:'X-Burger da casa'},{label:'Preço',from:25,to:27.5,money:true}]);
 assert.deepEqual(preview.groups.rows.find(r=>r.changes).changes,[{label:'Bacon',from:4,to:5,money:true}]);
 assert.deepEqual(await f.list('produtos-lanchonete'),before,'a conferência não grava');
 await f.api('/products/import',{...sent,overwrite:true});
 const now=await f.list('produtos-lanchonete'),by=n=>now.find(x=>x.name===n),burger=by('X-Burger da casa');
 assert.equal(now.length,4);assert.equal(burger.id,before.find(x=>x.name==='X-Burger').id);assert.equal(burger.value,27.5);assert.equal(burger.stock,8,'estoque não muda');assert.equal(burger.groups.length,2);
 assert.deepEqual(by('Açaí').variants.map(v=>[v.name,v.price,v.cost]),[['300 ml',15,5],['500 ml',24,8],['700 ml',30,0]]);assert.equal(by('Açaí').variants[0].id,before.find(x=>x.name==='Açaí').variants[0].id);
 assert.equal(by('Água').value,4,'em branco não muda');assert.equal(by('Suco').stock,5);
 assert.equal((await f.list('grupos-complementos')).flatMap(g=>g.items).find(x=>x.name==='Bacon').price,5);
 const again=(await f.api('/products/import',{...parse(await f.sheet()),overwrite:true})).data;assert.equal(again.totals.existente,4);assert.equal(again.groups.totals.existente,2);
});

test('planilha de produtos: nomes iguais, id copiado e grupo com vírgula',async t=>{
 const f=await fixture(t);const add=async(key,data)=>{const r=await f.api('/records/'+key,data);assert.ok(r.status<300,JSON.stringify(r.data));return r.data;};
 const g=await add('grupos-complementos',{name:'Frutas, caldas e mais',kind:'Complementos',min:0,max:1,repeat:'Não',status:'Ativo',items:[{name:'Mel',price:1}]});
 const twin=await add('grupos-complementos',{name:'Outros',kind:'Complementos',min:0,max:1,repeat:'Não',status:'Ativo',items:[{name:'Mel',price:2}]});
 await f.api('/products/import',{records:buildProducts([{name:'Boné',value:'5',barcode:'1'},{name:'Boné',value:'6',barcode:'2'},{name:'Taça',value:'9',groups:'Frutas, caldas e mais |'}])});
 const tabs=await f.sheet(),same=(await f.api('/products/import',{...parse(tabs),overwrite:true})).data;assert.deepEqual([same.totals.existente,same.totals.erro,same.groups.totals.existente],[3,0,2],JSON.stringify(same.rows));
 assert.deepEqual((await f.list('produtos-lanchonete')).find(x=>x.name==='Taça').groups,[g.id]);assert.ok(twin.id);
 const [p]=tabs,copy=[...line(p,'Taça')];copy[0]='Taça nova';p.rows.push(copy);
 const r=(await f.api('/products/import',{...parse(tabs),overwrite:true,dryRun:true})).data;assert.equal(r.totals.erro,1);assert.match(r.rows.find(x=>x.action==='erro').message,/deixe o id em branco/);
 const sized=await f.api('/products/import',{records:buildProducts([{name:'Pizza',size:'P',value:'20'},{name:'Pizza',size:'G',value:'40'}])});assert.equal(sized.data.totals.novo,1);
 assert.match((await f.api('/products/import',{records:buildProducts([{name:'Pizza',value:'50'}]),overwrite:true})).data.rows[0].message,/Informe o tamanho/);
});

test('gerador de mesas: cria a sequência, pula as existentes e valida os números',async t=>{
 assert.deepEqual(planTables({prefix:'Mesa',from:9,to:10,zeros:true},['mesa 9']).map(x=>[x.name,x.exists]),[['Mesa 09',true],['Mesa 10',false]]);
 assert.deepEqual(planTables({prefix:'',from:1,to:2}).map(x=>x.name),['1','2']);
 const f=await fixture(t);await f.api('/records/mesas-lanchonete',{name:'Mesa 02',status:'Ocupada'});
 const r=await f.api('/pdv/tables',{prefix:'Mesa',from:1,to:12});assert.equal(r.status,201);assert.equal(r.data.created.length,11);assert.deepEqual(r.data.existing,['Mesa 2']);
 const rows=await f.list('mesas-lanchonete');assert.equal(rows.length,12);assert.equal(rows.find(x=>x.name==='Mesa 02').status,'Ocupada');assert.equal(rows.find(x=>x.name==='Mesa 12').status,'Livre');
 assert.equal((await f.api('/pdv/tables',{prefix:'Mesa',from:1,to:12})).data.created.length,0);
 for(const bad of [{from:5,to:1},{from:0,to:3},{from:1,to:500},{from:'a',to:3}])assert.equal((await f.api('/pdv/tables',{prefix:'Mesa',...bad})).status,400);
});
