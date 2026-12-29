import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {normalizeGroup,priceLine} from '../catalog.mjs';
import {prepDoc} from '../print-doc.mjs';
import {buildProducts,buildGroups,isGroupTable,guessProductMapping,parseList,parseMoney} from '../product-import.mjs';

async function fixture(t){
 const server=await createApp({databasePath:':memory:'});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{await new Promise(r=>{server.close(r);server.closeAllConnections();});});
 const origin='http://127.0.0.1:'+server.address().port;let cookie='',csrf='';
 const api=async(path,body,method=body?'POST':'GET')=>{const res=await fetch(origin+'/api'+path,{method,headers:{'content-type':'application/json',cookie,'x-csrf-token':csrf,origin},body:body?JSON.stringify(body):undefined});const data=await res.json();const set=res.headers.get('set-cookie');if(set)cookie=set.split(';')[0];if(data.csrf)csrf=data.csrf;return{status:res.status,data};};
 await api('/setup',{name:'Gestor',email:'gestor@example.com',password:'SenhaDeTeste-2026',demo:false});await api('/cash/open',{opening:0});
 return{api,list:async key=>(await api('/records/'+key)).data};
}
const BURGER={name:'X-Burger',category:'Lanches',value:'25,00',addons:'Bacon=4,00 | Queijo extra=3,00',removals:'Cebola | sem Tomate'};

test('lê listas e preços nos formatos comuns',()=>{
 assert.deepEqual(parseList('Bacon=4,00 | Queijo extra (R$ 3,50), Ovo R$ 2 ; Molho: 1.5'),[{name:'Bacon',price:4},{name:'Queijo extra',price:3.5},{name:'Ovo',price:2},{name:'Molho',price:1.5}]);
 assert.deepEqual(parseList('Coca 350'),[{name:'Coca 350',price:0}],'número no nome não é preço');
 assert.deepEqual(parseList('sem Cebola, Tomate',{removal:true}).map(x=>x.name),['Cebola','Tomate']);
 assert.equal(parseMoney('R$ 1.234,50'),1234.5);assert.equal(parseMoney(''),null);assert.ok(Number.isNaN(parseMoney('abc')));
 assert.deepEqual(guessProductMapping(['Produto','Preço de Venda','Adicional 1','Adicional 2','Retiradas','Outra']),['name','value','addons','addons','removals','']);
 assert.deepEqual(guessProductMapping(['nome','custo','valor','estoque','codigo_barras']),['name','cost','value','stock','barcode'],'o modelo antigo continua valendo');
});

test('junta linhas do mesmo produto e aponta conflito',()=>{
 const [acai]=buildProducts([{name:'Açaí',size:'300 ml',value:'15',group:'Frutas',max:'3',item:'Morango',itemPrice:'2'},{size:'500 ml',value:'22',group:'Frutas',item:'Banana'},{name:'acai',group:'Cobertura',min:'sim',max:'1',item:'Mel'}]);
 assert.deepEqual(acai.errors,[]);assert.deepEqual(acai.variants.map(v=>[v.name,v.price]),[['300 ml',15],['500 ml',22]]);
 assert.deepEqual(acai.groups.map(g=>[g.name,g.min,g.max,g.items.length]),[['Frutas',null,3,2],['Cobertura',1,1,1]]);
 assert.match(buildProducts([{name:'Suco',size:'P',value:'5'},{name:'Suco',size:'P',value:'6'}])[0].errors[0],/dois preços/);
 assert.match(buildProducts([{name:'Água',value:'abc'}])[0].errors[0],/Preço inválido/);
 assert.equal(buildProducts([{name:'Água',value:'5'},{name:'Água',value:'5'}])[1].repeated,2);
 assert.equal(buildProducts([{name:'Boné',value:'5',barcode:'1'},{name:'Boné',value:'5',barcode:'2'}]).filter(p=>!p.repeated).length,2);
});

test('retirada não muda o preço e sai em destaque para a cozinha',()=>{
 const g={...normalizeGroup({name:'Retiradas',kind:'Retiradas',min:2,items:[{id:'ceb',name:'Cebola',price:9},{id:'tom',name:'Tomate'}]}),id:'g'};
 assert.deepEqual([g.min,g.max,g.items[0].price],[0,2,0]);
 const line=priceLine({id:'p',name:'X-Burger',kind:'Montável',value:25,groups:['g']},{quantity:1,options:[{groupId:'g',itemId:'ceb'}]},()=>g);
 assert.equal(line.unitPrice,25);assert.equal(line.options[0].name,'Sem cebola');
 assert.ok(prepDoc({arena:'A',sector:'Cozinha',label:'Mesa 1',items:[line],by:'',at:0}).lines.some(l=>l.b&&l.v.trim()==='SEM CEBOLA'));
});

test('importa acréscimos e retiradas, vende com o preço certo e não duplica',async t=>{
 const f=await fixture(t),records=buildProducts([BURGER,{...BURGER,name:'X-Salada',value:'22'},{...BURGER,name:'X-Bacon',value:'30',addons:'Bacon=5,00'},{name:'Água',value:'5',stock:'20'},{name:'Ruim',value:'5',addons:'Bacon=-1'}]);
 const preview=await f.api('/products/import',{records,dryRun:true,update:true});
 assert.equal(preview.status,200,JSON.stringify(preview.data));assert.deepEqual(preview.data.totals,{novo:4,completado:0,existente:0,erro:1});
 for(const key of ['produtos-lanchonete','grupos-complementos','categorias-produtos-lanchonete'])assert.equal((await f.list(key)).length,0,'a conferência não grava');
 assert.equal((await f.api('/products/import',{records,update:true})).data.totals.novo,4);
 const products=await f.list('produtos-lanchonete'),groups=await f.list('grupos-complementos'),burger=products.find(p=>p.name==='X-Burger');
 assert.deepEqual(groups.map(g=>g.name).sort(),['Acréscimos','Acréscimos · X-Bacon','Retiradas'],'grupo igual é aproveitado');
 assert.deepEqual(products.find(p=>p.name==='X-Salada').groups,burger.groups);assert.equal(burger.kind,'Montável');assert.equal(burger.stockControl,'Não');assert.equal(products.find(p=>p.name==='Água').stock,20);
 const add=groups.find(g=>g.name==='Acréscimos'),out=groups.find(g=>g.name==='Retiradas');
 const order=await f.api('/records/pedidos-lanchonete',{orderType:'Balcão',date:'2026-12-29',status:'Aberto',items:[{productId:burger.id,variantId:burger.variants[0].id,quantity:2,options:[{groupId:add.id,itemId:add.items[0].id},{groupId:out.id,itemId:out.items[0].id}]}]});
 assert.equal(order.status,201,JSON.stringify(order.data));assert.equal(order.data.value,58);assert.deepEqual(order.data.items[0].options.map(o=>o.name),['Bacon','Sem cebola']);
 assert.deepEqual((await f.api('/products/import',{records,update:true})).data.totals,{novo:0,completado:0,existente:4,erro:1});assert.equal((await f.list('grupos-complementos')).length,3);
});

test('completa produto que já existia sem mexer em preço e estoque',async t=>{
 const f=await fixture(t);await f.api('/records/produtos-lanchonete',{name:'x-burger',value:20,cost:8,stock:7,status:'Ativo'});
 const records=buildProducts([BURGER]);
 assert.equal((await f.api('/products/import',{records,update:false})).data.totals.existente,1);
 assert.deepEqual((await f.api('/products/import',{records,update:true})).data.rows[0].fields,['Acréscimos','Retiradas','Categoria']);
 const [p]=await f.list('produtos-lanchonete');assert.deepEqual([p.name,p.value,p.cost,p.stock,p.kind,p.groups.length],['x-burger',20,8,7,'Montável',2]);assert.deepEqual(p.variants.map(v=>[v.name,v.price]),[['Único',20]]);
});

test('produto com erro no meio não deixa grupo nem categoria para trás',async t=>{
 const f=await fixture(t);const r=await f.api('/products/import',{records:[{line:2,name:'Quebrado',category:'Nova',value:5,stock:-1,groups:[{name:'Molhos',kind:'Complementos',items:[{name:'Barbecue',price:1}]}]},{line:3,name:'Bom',value:5}]});
 assert.deepEqual(r.data.totals,{novo:1,completado:0,existente:0,erro:1});assert.equal((await f.list('grupos-complementos')).length,0);assert.equal((await f.list('categorias-produtos-lanchonete')).length,0);
});

const ADDONS=[['grupo','tipo','minimo','maximo','item','valor_item'],['Adicionais de lanche','','','','Bacon','4'],['','','','','Ovo','2,50'],['Retiradas de lanche','Retiradas','','','sem Cebola',''],['Cobertura','','1','1','Mel','0']];
test('aba de adicionais cadastra uma vez e os produtos só citam o nome',async t=>{
 assert.ok(isGroupTable(ADDONS[0]));assert.ok(!isGroupTable(['nome','grupo','item']));
 const groups=buildGroups(ADDONS),records=buildProducts(['X-Burger','X-Salada'].map(name=>({name,value:'20',groups:'Adicionais de lanche | retiradas de LANCHE'})).concat({name:'Erro',value:'1',groups:'Não existe'}));
 assert.deepEqual(groups.map(g=>[g.name,g.kind,g.items.map(i=>i.name).join()]),[['Adicionais de lanche','Complementos','Bacon,Ovo'],['Retiradas de lanche','Retiradas','Cebola'],['Cobertura','Complementos','Mel']]);
 const f=await fixture(t),r=(await f.api('/products/import',{records,groups,update:true})).data;
 assert.equal(r.groups.totals.novo,3);assert.deepEqual([r.totals.novo,r.totals.erro],[2,1]);assert.match(r.rows[2].message,/Não existe/);
 const list=await f.list('grupos-complementos'),products=await f.list('produtos-lanchonete');assert.equal(list.length,3);assert.deepEqual(products[0].groups,products[1].groups);assert.equal(products[0].groups.length,2);
 // Reenviar: inclui o item novo, não troca o preço que já está cadastrado.
 const again=(await f.api('/products/import',{records:[],groups:buildGroups([ADDONS[0],['Adicionais de lanche','','','','Bacon','9'],['','','','','Queijo','3']]),update:true})).data;
 assert.equal(again.groups.totals.completado,1);assert.match(again.groups.rows[0].message,/Queijo.*mantido em Bacon/);
 const g=(await f.list('grupos-complementos')).find(x=>x.name==='Adicionais de lanche');assert.deepEqual(g.items.map(i=>i.price),[4,2.5,3]);assert.equal(g.max,3);
 assert.match(buildGroups([ADDONS[0],['A','','','','X','1'],['B','','','','Y','abc']])[1].errors[0],/inválido em Y/);
});

test('produto usa só parte dos itens do grupo',async t=>{
 const f=await fixture(t),g=(await f.api('/records/grupos-complementos',{name:'Adicionais',kind:'Complementos',min:2,max:2,status:'Ativo',items:[{id:'bac',name:'Bacon',price:4},{id:'ovo',name:'Ovo',price:2}]})).data;
 const p=(await f.api('/records/produtos-lanchonete',{name:'X-Bacon',kind:'Montável',status:'Ativo',stockControl:'Não',variants:[{id:'u',name:'Único',price:20}],groups:[g.id],hiddenItems:{[g.id]:['bac'],outro:['x']}})).data;
 assert.deepEqual(p.hiddenItems,{[g.id]:['bac']});
 const order=item=>f.api('/records/pedidos-lanchonete',{orderType:'Balcão',date:'2026-12-29',status:'Aberto',items:[{productId:p.id,variantId:'u',quantity:1,options:[{groupId:g.id,itemId:item}]}]});
 assert.equal((await order('bac')).status,400);const ok=await order('ovo');assert.equal(ok.status,201,JSON.stringify(ok.data));assert.equal(ok.data.value,22);
});
