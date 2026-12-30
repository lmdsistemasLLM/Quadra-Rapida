import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {readStockRows,stockSheet} from '../stock-sheet.mjs';

async function fixture(t){
 const server=await createApp({databasePath:':memory:'});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{await new Promise(r=>{server.close(r);server.closeAllConnections();});});
 const origin='http://127.0.0.1:'+server.address().port;let cookie='',csrf='';
 const raw=(path,body,method=body?'POST':'GET')=>fetch(origin+'/api'+path,{method,headers:{'content-type':'application/json',cookie,'x-csrf-token':csrf,origin},body:body?JSON.stringify(body):undefined});
 const api=async(...a)=>{const res=await raw(...a),data=await res.json(),set=res.headers.get('set-cookie');if(set)cookie=set.split(';')[0];if(data.csrf)csrf=data.csrf;return{status:res.status,data};};
 await api('/setup',{name:'Gestor',email:'gestor@example.com',password:'SenhaDeTeste-2026',demo:false});
 return{api,raw,list:async key=>(await api('/records/'+key)).data,add:async data=>(await api('/records/produtos-lanchonete',{value:5,status:'Ativo',...data})).data};
}

test('lê a planilha exportada e só leva as linhas preenchidas',()=>{
 const [sheet]=stockSheet({products:[{id:'a',name:'Água',stock:3,minimum:1},{id:'b',name:'Suco',stockControl:'Não'},{id:'c',name:'Velho',status:'Inativo'}],categories:[]});
 assert.deepEqual(sheet.rows.map(r=>[r[0],r[4]]),[['Água',3],['Suco','']]);
 const rows=[sheet.columns.map(c=>c.title),...sheet.rows.map(r=>r.map(String))];rows[1][5]='10';rows[2][6]='';
 assert.deepEqual(readStockRows(rows).rows,[{line:2,id:'a',name:'Água',current:'3',stock:'10',minimum:'1'}]);
 assert.equal(readStockRows([['Produto','Estoque'],['Água','7']]).rows[0].stock,'7','planilha própria');
 assert.throws(()=>readStockRows([['x'],['1']]),/precisa da coluna/);
});

test('exporta em Excel e importa registrando entrada e saída',async t=>{
 const f=await fixture(t),agua=await f.add({name:'Água <1>',stock:10,barcode:'0078'}),suco=await f.add({name:'Suco',stock:5}),lanche=await f.add({name:'Lanche',stockControl:'Não'}),igual=await f.add({name:'Igual',stock:4});
 const res=await f.raw('/products/stock-sheet'),file=Buffer.from(await res.arrayBuffer());assert.equal(res.status,200);assert.match(res.headers.get('content-disposition'),/estoque-\d{4}-\d\d-\d\d\.xlsx/);assert.equal(file.subarray(0,2).toString(),'PK');assert.ok(file.includes('Água &lt;1&gt;'));assert.ok(file.includes('>0078<'),'zero à esquerda preservado');
 const records=[{line:2,id:agua.id,stock:'25',current:'12'},{line:3,name:'suco',stock:'2',minimum:'3'},{line:4,id:lanche.id,stock:'8'},{line:5,id:igual.id,stock:'4'},{line:6,name:'Não tem',stock:'1'},{line:7,id:agua.id,stock:'1'},{line:8,id:igual.id,stock:'1,5'}];
 const preview=await f.api('/products/stock',{records,dryRun:true});assert.equal(preview.status,200,JSON.stringify(preview.data));assert.deepEqual(preview.data.totals,{alterado:3,igual:1,erro:3});assert.match(preview.data.rows[0].message,/mudou de 12 para 10/);
 assert.equal((await f.list('estoque-lanchonete')).length,0,'a conferência não grava');assert.equal((await f.list('produtos-lanchonete')).find(p=>p.id===agua.id).stock,10);
 assert.equal((await f.api('/products/stock',{records})).status,201);
 const products=await f.list('produtos-lanchonete'),by=id=>products.find(p=>p.id===id);assert.deepEqual([by(agua.id).stock,by(suco.id).stock,by(suco.id).minimum,by(lanche.id).stock,by(lanche.id).stockControl,by(igual.id).stock],[25,2,3,8,'Sim',4]);
 assert.deepEqual((await f.list('estoque-lanchonete')).map(m=>`${m.kind} ${m.quantity} ${m.notes}`).sort(),['Entrada 15 Planilha de estoque','Entrada 8 Planilha de estoque','Saída 3 Planilha de estoque']);
 assert.deepEqual((await f.api('/products/stock',{records:records.slice(0,3)})).data.totals,{alterado:0,igual:3,erro:0},'reenviar não soma de novo');
});
