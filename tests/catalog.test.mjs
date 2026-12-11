import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {priceLine,normalizeGroup,normalizeProduct,normalizePdvConfig} from '../catalog.mjs';

async function fixture(t){
 const server=await createApp({databasePath:':memory:'});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{await new Promise(r=>{server.close(r);server.closeAllConnections();});});
 const origin='http://127.0.0.1:'+server.address().port;
 const client=()=>{let cookie='',csrf='';return async(path,body,method=body?'POST':'GET')=>{const res=await fetch(origin+'/api'+path,{method,headers:{'content-type':'application/json',cookie,'x-csrf-token':csrf,origin},body:body?JSON.stringify(body):undefined});const data=await res.json();const set=res.headers.get('set-cookie');if(set)cookie=set.split(';')[0];if(data.csrf)csrf=data.csrf;return{status:res.status,data};};};
 const admin=client();await admin('/setup',{name:'Gestor',email:'gestor@example.com',password:'SenhaDeTeste-2026',demo:false});await admin('/cash/open',{opening:0});
 const save=(key,data,id,who=admin)=>who('/records/'+key+(id?'/'+id:''),data,id?'PUT':'POST');
 return{admin,client,save,server};
}

test('preço da linha: tamanho + complementos; sabores cobram pelo maior ou pela média',()=>{
 const frutas={...normalizeGroup({name:'Frutas',min:0,max:2,items:[{id:'mor',name:'Morango',price:2},{id:'ban',name:'Banana',price:0},{id:'kiw',name:'Kiwi',price:3,available:false}]}),id:'g1'};
 const cob={...normalizeGroup({name:'Cobertura',min:1,max:1,items:[{id:'lc',name:'Leite condensado',price:0},{id:'nut',name:'Creme de avelã',price:4}]}),id:'g2'};
 const sab={...normalizeGroup({name:'Sabores',kind:'Sabores',min:1,max:1,pricing:'maior',items:[{id:'cal',name:'Calabresa',price:0},{id:'cam',name:'Camarão',price:12}]}),id:'g3'};
 const groups={g1:frutas,g2:cob,g3:sab},getGroup=id=>groups[id];
 const acai={id:'p1',name:'Açaí',value:15,...normalizeProduct({kind:'Montável',variants:[{id:'v300',name:'300 ml',price:15},{id:'v500',name:'500 ml',price:22}],groups:['g1','g2']})};
 assert.equal(acai.value,15,'preço "a partir de" é o menor tamanho');
 const line=priceLine(acai,{variantId:'v500',quantity:2,options:[{groupId:'g1',itemId:'mor'},{groupId:'g1',itemId:'ban'},{groupId:'g2',itemId:'nut'}],unitPrice:0.01},getGroup);
 assert.equal(line.unitPrice,28);assert.equal(line.variantName,'500 ml');assert.equal(line.options.length,3);
 // Grupo gravado com repeat 'Não' (string) não pode cobrar o mesmo item várias vezes.
 const stored={...frutas,repeat:'Não'},again=priceLine(acai,{variantId:'v300',quantity:1,options:[{groupId:'g1',itemId:'mor',quantity:5},{groupId:'g2',itemId:'lc'}]},id=>id==='g1'?stored:groups[id]);
 assert.equal(again.unitPrice,17);assert.equal(again.options[0].quantity,1);
 const extra={...frutas,repeat:'Sim',max:5},twice=priceLine(acai,{variantId:'v300',quantity:1,options:[{groupId:'g1',itemId:'mor',quantity:3},{groupId:'g2',itemId:'lc'}]},id=>id==='g1'?extra:groups[id]);
 assert.equal(twice.unitPrice,21);
 assert.throws(()=>priceLine(acai,{variantId:'v500',quantity:1,options:[]},getGroup),/escolha 1 opção em Cobertura/);
 assert.throws(()=>priceLine(acai,{variantId:'v500',quantity:1,options:[{groupId:'g2',itemId:'lc'},{groupId:'g1',itemId:'kiw'}]},getGroup),/Kiwi está em falta/);
 assert.throws(()=>priceLine(acai,{quantity:1,options:[{groupId:'g2',itemId:'lc'}]},getGroup),/Escolha o tamanho/);
 assert.throws(()=>priceLine(acai,{variantId:'v300',quantity:1,options:[{groupId:'g2',itemId:'lc'},{groupId:'g9',itemId:'x'}]},getGroup),/não pertence/);
 const pizza={id:'p2',name:'Pizza',...normalizeProduct({kind:'Montável',variants:[{id:'g',name:'G',price:50,maxFlavors:2}],groups:['g3']})};
 const half={variantId:'g',quantity:1,options:[{groupId:'g3',itemId:'cal'},{groupId:'g3',itemId:'cam'}]};
 assert.equal(priceLine(pizza,half,getGroup).unitPrice,62,'meio a meio cobra o sabor mais caro; G aceita 2 sabores');
 groups.g3={...sab,pricing:'media'};assert.equal(priceLine(pizza,half,getGroup).unitPrice,56);
 assert.throws(()=>normalizeProduct({kind:'Montável',variants:[],groups:[]}),/ao menos um grupo/);
 assert.equal(normalizePdvConfig({serviceFee:'12,5',comandas:'30',theme:'escuro'}).serviceFee,12.5);
 assert.throws(()=>normalizePdvConfig({discountMax:150}),/Percentual/);
});

test('pedido montável: servidor calcula o preço, comanda não duplica, mesa ocupa e estoque opcional',async t=>{
 const f=await fixture(t);
 const g=(await f.save('grupos-complementos',{name:'Cobertura',kind:'Complementos',min:1,max:1,items:[{id:'lc',name:'Leite condensado',price:0},{id:'nut',name:'Creme de avelã',price:4}],status:'Ativo'})).data;
 assert.ok(g.id,JSON.stringify(g));
 const acai=(await f.save('produtos-lanchonete',{name:'Açaí',kind:'Montável',stockControl:'Não',variants:[{id:'v500',name:'500 ml',price:22,cost:8}],groups:[g.id],status:'Ativo'})).data;
 assert.equal(acai.value,22,JSON.stringify(acai));
 const agua=(await f.save('produtos-lanchonete',{name:'Água',value:5,cost:2,stock:3,status:'Ativo'})).data;
 const mesa=(await f.save('mesas-lanchonete',{name:'Mesa 04',status:'Livre'})).data;
 const order=await f.save('pedidos-lanchonete',{orderType:'Comanda',comanda:'12',tableId:mesa.id,date:'2026-12-11',status:'Aberto',serviceFee:2.6,items:[{productId:acai.id,variantId:'v500',quantity:1,options:[{groupId:g.id,itemId:'nut'}],unitPrice:1},{productId:agua.id,quantity:1}]});
 assert.equal(order.status,201,JSON.stringify(order.data));
 assert.equal(order.data.items[0].unitPrice,26);assert.equal(order.data.value,33.6);
 const boot=(await f.admin('/bootstrap')).data.records;
 assert.equal(boot['mesas-lanchonete'][0].status,'Ocupada');
 assert.equal(boot['produtos-lanchonete'].find(x=>x.id===acai.id).stock??0,0,'açaí sem controle de estoque');
 assert.equal(boot['produtos-lanchonete'].find(x=>x.id===agua.id).stock,2);
 assert.equal((await f.save('pedidos-lanchonete',{orderType:'Comanda',comanda:'12',date:'2026-12-11',status:'Aberto',items:[{productId:agua.id,quantity:1}]})).status,409,'comanda 12 já aberta');
 // Lança mais itens na comanda: linha antiga mantém o preço; nova é calculada.
 await f.save('produtos-lanchonete',{...boot['produtos-lanchonete'].find(x=>x.id===agua.id),value:6},agua.id);
 const more=await f.save('pedidos-lanchonete',{...order.data,items:[...order.data.items,{productId:agua.id,quantity:1}],status:'Recebido',payment:'Pix'},order.data.id);
 assert.equal(more.status,200,JSON.stringify(more.data));
 assert.deepEqual(more.data.items.map(x=>x.unitPrice),[26,5,6]);assert.equal(more.data.payment,'Pix');
 const after=(await f.admin('/bootstrap')).data.records;
 assert.equal(after['mesas-lanchonete'][0].status,'Livre','pedido recebido libera a mesa');
 assert.ok(after.lancamentos.some(x=>x.sourceId===order.data.id&&x.value===more.data.value),'entra no caixa');
 assert.equal((await f.admin('/records/grupos-complementos/'+g.id,undefined,'DELETE')).status,409,'grupo em uso');
 // Configurações e desconto do atendente.
 assert.equal((await f.admin('/pdv/config',{discountMax:5,comandas:20},'PUT')).status,200);
 assert.equal((await f.admin('/records/usuarios',{name:'Caixa',email:'caixa@example.com',password:'SenhaDoCaixa-2026',role:'Atendente'})).status,200);
 const caixa=f.client();assert.equal((await caixa('/login',{email:'caixa@example.com',password:'SenhaDoCaixa-2026'})).status,200);
 assert.equal((await caixa('/pdv/config',{discountMax:50},'PUT')).status,403);
 const base={orderType:'Balcão',date:'2026-12-11',status:'Recebido',items:[{productId:acai.id,variantId:'v500',quantity:1,options:[{groupId:g.id,itemId:'lc'}]}]};
 assert.equal((await f.save('pedidos-lanchonete',{...base,discount:5},undefined,caixa)).status,403,'acima de 5%');
 assert.equal((await f.save('pedidos-lanchonete',{...base,discount:1},undefined,caixa)).status,201);
 assert.equal((await f.save('pedidos-lanchonete',{...base,discount:5})).status,201,'administrador pode');
 const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
 const img=await f.admin('/pdv/idle-image',{dataUrl:png},'PUT');assert.equal(img.status,200);
 assert.equal((await f.admin('/bootstrap')).data.settings['pdv-idle-image'],img.data.image);
 assert.equal((await caixa('/pdv/idle-image',{dataUrl:png},'PUT')).status,403);
});

test('comanda por nome, vários pedidos na mesa, acréscimo e pagar parte com taxa proporcional',async t=>{
 const f=await fixture(t);
 const agua=(await f.save('produtos-lanchonete',{name:'Água',value:5,cost:2,stock:30,status:'Ativo'})).data;
 const cerveja=(await f.save('produtos-lanchonete',{name:'Cerveja',value:12,stockControl:'Não',status:'Ativo'})).data;
 const mesa=(await f.save('mesas-lanchonete',{name:'Mesa 07',status:'Livre'})).data;
 const pedro=await f.save('pedidos-lanchonete',{orderType:'Comanda',comanda:'  Pedro ',date:'2026-12-11',status:'Aberto',items:[{productId:agua.id,quantity:1}]});
 assert.equal(pedro.status,201,JSON.stringify(pedro.data));assert.equal(pedro.data.comanda,'Pedro');
 assert.equal((await f.save('pedidos-lanchonete',{orderType:'Comanda',comanda:'pedro',date:'2026-12-11',status:'Aberto',items:[{productId:agua.id,quantity:1}]})).status,409,'mesmo nome aberto');
 assert.equal((await f.save('pedidos-lanchonete',{orderType:'Comanda',comanda:'P',date:'2026-12-11',status:'Aberto',items:[{productId:agua.id,quantity:1}]})).status,400,'nome curto');
 // Dois pedidos na mesma mesa, um por pessoa; o da Maria tem acréscimo.
 const joao=(await f.save('pedidos-lanchonete',{orderType:'Mesa',tableId:mesa.id,person:'João',date:'2026-12-11',status:'Aberto',serviceFee:10,items:[{productId:agua.id,quantity:20}]})).data;
 const maria=(await f.save('pedidos-lanchonete',{orderType:'Mesa',tableId:mesa.id,person:'Maria',date:'2026-12-11',status:'Aberto',surcharge:8,surchargeReason:'Couvert',items:[{productId:cerveja.id,quantity:2}]})).data;
 assert.equal(joao.value,110);assert.equal(maria.value,32,'24 + 8 de acréscimo');assert.equal(maria.surchargeReason,'Couvert');
 assert.equal((await f.admin('/records/produtos-lanchonete')).data.find(x=>x.id===agua.id).stock,9,'30 - 1 - 20');
 // Carlos paga 5 águas do pedido do João: 25 + 2,50 de taxa proporcional.
 const part=await f.admin(`/pedidos-lanchonete/${joao.id}/pagar-parte`,{items:[{id:joao.items[0].id,quantity:5}],payment:'Pix',person:'Carlos'});
 assert.equal(part.status,200,JSON.stringify(part.data));
 assert.equal(part.data.paid.value,27.5);assert.equal(part.data.paid.status,'Recebido');assert.equal(part.data.paid.person,'Carlos');assert.equal(part.data.paid.tableId,mesa.id);
 assert.equal(part.data.paid.items[0].unitPrice,5);
 assert.equal(part.data.remaining.value,82.5);assert.equal(part.data.remaining.items[0].quantity,15);assert.equal(part.data.remaining.status,'Aberto');
 assert.equal((await f.admin('/records/produtos-lanchonete')).data.find(x=>x.id===agua.id).stock,9,'estoque não muda ao dividir');
 const cash=(await f.admin('/cash')).data;assert.equal(cash.session.totals.expected.Pix,2750,'parte entra no caixa');
 // Não paga mais do que foi lançado nem o pedido inteiro por aqui.
 assert.equal((await f.admin(`/pedidos-lanchonete/${joao.id}/pagar-parte`,{items:[{id:joao.items[0].id,quantity:16}]})).status,400);
 assert.equal((await f.admin(`/pedidos-lanchonete/${joao.id}/pagar-parte`,{items:[{id:joao.items[0].id,quantity:15}]})).status,400,'pedido inteiro usa Fechar e receber');
 // Caixa fechado desfaz tudo (o pedido aberto continua igual).
 const c=(await f.admin('/cash')).data.session;assert.equal((await f.admin('/cash/close',{counted:{Dinheiro:c.totals.expected.Dinheiro/100},keep:0})).status,200);
 assert.equal((await f.admin(`/pedidos-lanchonete/${maria.id}/pagar-parte`,{items:[{id:maria.items[0].id,quantity:1}],payment:'Dinheiro'})).status,409);
 const still=(await f.admin('/records/pedidos-lanchonete')).data.find(x=>x.id===maria.id);assert.equal(still.items[0].quantity,2);assert.equal(still.value,32);
});

test('várias pessoas na mesma comanda: cada item guarda de quem é e a pessoa paga só o dela',async t=>{
 const f=await fixture(t);
 const cerveja=(await f.save('produtos-lanchonete',{name:'Cerveja',value:12,stockControl:'Não',status:'Ativo'})).data;
 const batata=(await f.save('produtos-lanchonete',{name:'Batata',value:35,stockControl:'Não',status:'Ativo'})).data;
 const o=(await f.save('pedidos-lanchonete',{orderType:'Comanda',comanda:'Turma do João',date:'2026-12-11',status:'Aberto',serviceFee:8.1,items:[{productId:cerveja.id,quantity:2,person:'João'},{productId:batata.id,quantity:1,person:' Maria '},{productId:cerveja.id,quantity:1,person:'Pedro'}]})).data;
 assert.deepEqual(o.items.map(x=>x.person),['João','Maria','Pedro']);
 // Ao lançar mais itens, as linhas já gravadas mantêm o nome.
 const more=(await f.save('pedidos-lanchonete',{...o,items:[...o.items.map(x=>({id:x.id,productId:x.productId,quantity:x.quantity})),{productId:cerveja.id,quantity:1,person:'Lucas'}]},o.id)).data;
 assert.deepEqual(more.items.map(x=>x.person),['João','Maria','Pedro','Lucas']);
 const maria=more.items.find(x=>x.person==='Maria');
 const part=(await f.admin(`/pedidos-lanchonete/${o.id}/pagar-parte`,{items:[{id:maria.id,quantity:1}],payment:'Pix',person:'Maria'})).data;
 assert.equal(part.paid.items[0].person,'Maria');assert.equal(part.paid.serviceFee,3.42,'taxa proporcional: 8,10 × 35/83');
 assert.equal(part.paid.value,38.42);assert.equal(part.remaining.items.length,3);assert.equal(part.remaining.serviceFee,4.68);
});
