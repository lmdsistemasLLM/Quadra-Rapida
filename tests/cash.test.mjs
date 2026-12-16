// Caixa, recebimento de reservas no balcão e cancelamento com devolução/crédito.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {suggestedRefund} from '../booking-payments.mjs';

async function fixture(t,options={}){
 const server=await createApp({databasePath:':memory:',...options});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{await new Promise(r=>{server.close(r);server.closeAllConnections();});});
 const origin='http://127.0.0.1:'+server.address().port;let cookie='',csrf='';
 const request=async(path,body,method=body?'POST':'GET')=>{const res=await fetch(origin+'/api'+path,{method,headers:{'content-type':'application/json',cookie,'x-csrf-token':csrf,origin},body:body?JSON.stringify(body):undefined});const data=await res.json();const set=res.headers.get('set-cookie');if(set)cookie=set.split(';')[0];if(data.csrf)csrf=data.csrf;return{status:res.status,data};};
 await request('/setup',{name:'Carlos',email:'carlos@example.com',password:'SenhaDeTeste-2026',demo:false});
 const save=(key,data,id)=>request('/records/'+key+(id?'/'+id:''),data,id?'PUT':'POST');
 const court=(await save('quadras',{name:'Quadra 1',floor:'Areia',sport:'Beach Tennis',covered:'Sim',online:'Sim',status:'Ativo'})).data;
 const customer=(await save('clientes',{name:'Camila Torres',kind:'Pessoa física',phone:'(11) 98888-7777'})).data;
 const book=(date,extra={})=>save('agenda',{courtId:court.id,customerId:customer.id,date,start:'08:00',end:'09:00',value:90,kind:'Avulsa',status:'Pendente',...extra});
 return{request,save,court,customer,book,server};
}
const future=days=>{const d=new Date();d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
const ledger=async f=>(await f.request('/records/lancamentos')).data;

test('caixa: abre com troco, suprimento, sangria e fecha apontando a diferença',async t=>{
 const f=await fixture(t);
 assert.equal((await f.request('/cash/move',{kind:'suprimento',amount:10})).status,409,'caixa fechado não movimenta');
 const opened=(await f.request('/cash/open',{opening:'150'})).data;assert.equal(opened.openingCents,15000);assert.equal(opened.openedBy,'Carlos');
 assert.equal((await f.request('/cash/open',{opening:0})).status,409,'só um caixa aberto');
 assert.equal((await f.request('/cash/move',{kind:'sangria',amount:200,description:'Banco'})).status,409,'sangria maior que a gaveta');
 assert.equal((await f.request('/cash/move',{kind:'sangria',amount:50})).status,400,'sangria pede motivo');
 await f.request('/cash/move',{kind:'suprimento',amount:'50',description:'Moedas'});
 const after=(await f.request('/cash/move',{kind:'sangria',amount:120,description:'Depósito no banco'})).data;
 assert.equal(after.totals.cash,8000);
 const closed=(await f.request('/cash/close',{counted:{Dinheiro:'75','Cartão de débito':''},keep:'20',notes:'Faltou troco'})).data;
 assert.equal(closed.differenceCents,-500);assert.equal(closed.keepCents,2000);assert.ok(closed.closedAt);
 const status=(await f.request('/cash')).data;assert.equal(status.session,null);assert.equal(status.suggestedOpening,2000);assert.equal(status.history.length,1);
});

test('reserva: recebe em partes no balcão, com troco, e só com o caixa aberto',async t=>{
 const f=await fixture(t);const booking=(await f.book(future(3))).data;
 assert.equal((await f.request(`/agenda/${booking.id}/receive`,{method:'Dinheiro',amount:30})).status,409,'caixa fechado');
 await f.request('/cash/open',{opening:100});
 assert.equal((await f.request(`/agenda/${booking.id}/receive`,{method:'Cheque',amount:30})).status,400);
 assert.equal((await f.request(`/agenda/${booking.id}/receive`,{method:'Dinheiro',amount:100})).status,400,'mais que o devido');
 assert.equal((await f.request(`/agenda/${booking.id}/receive`,{method:'Dinheiro',amount:30,given:20})).status,400,'entregue menor');
 const part=(await f.request(`/agenda/${booking.id}/receive`,{method:'Dinheiro',amount:'30',given:'50'})).data;
 assert.equal(part.changeCents,2000);assert.equal(part.paidCents,3000);assert.equal(part.dueCents,6000);assert.equal(part.status,'Pendente');
 const rest=(await f.request(`/agenda/${booking.id}/receive`,{method:'Cartão de crédito',amount:60})).data;
 assert.equal(rest.status,'Recebido');assert.equal(rest.dueCents,0);
 assert.equal((await f.request(`/agenda/${booking.id}/receive`,{method:'Pix',amount:1})).status,409,'já paga');
 const lines=(await ledger(f)).filter(x=>x.sourceModule==='caixa');assert.deepEqual(lines.map(x=>x.value).sort(),[30,60]);
 assert.ok(!(await ledger(f)).some(x=>x.id==='recebimento-'+booking.id),'sem receita duplicada');
 // Editar a observação mantém o que foi recebido e não duplica receita.
 const saved=(await f.save('agenda',{...rest,...(await f.request('/records/agenda/'+booking.id)).data,notes:'Trouxe raquete'},booking.id));
 assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(saved.data.counterPaid,90);
 assert.ok(!(await ledger(f)).some(x=>x.id==='recebimento-'+booking.id));
 const cash=(await f.request('/cash')).data.session;assert.equal(cash.totals.cash,13000);assert.equal(cash.totals.courts,9000);assert.equal(cash.totals.received['Cartão de crédito'],6000);
});

test('reserva parcialmente paga: valor não fica menor que o recebido e status não muda pelo formulário',async t=>{
 const f=await fixture(t);await f.request('/cash/open',{opening:0});const booking=(await f.book(future(4))).data;
 await f.request(`/agenda/${booking.id}/receive`,{method:'Pix',amount:40});
 const row=(await f.request('/records/agenda/'+booking.id)).data;
 assert.equal((await f.save('agenda',{...row,value:30},booking.id)).status,409);
 assert.equal((await f.save('agenda',{...row,status:'Cancelado'},booking.id)).status,409);
 const paid=(await f.save('agenda',{...row,value:40},booking.id)).data;assert.equal(paid.status,'Recebido','valor igual ao recebido quita');
});

test('cancelar: devolve em dinheiro pelo caixa, horário fica livre',async t=>{
 const f=await fixture(t);await f.request('/cash/open',{opening:100});const booking=(await f.book(future(5))).data;
 await f.request(`/agenda/${booking.id}/receive`,{method:'Dinheiro',amount:90});
 const preview=(await f.request(`/agenda/${booking.id}/payment`)).data;assert.equal(preview.paidCents,9000);assert.equal(preview.suggestion.percent,100);
 const done=(await f.request(`/agenda/${booking.id}/cancel`,{action:'devolver',scope:'one',reason:'Chuva'})).data;
 assert.equal(done.cancelled,1);assert.equal(done.refundCents,9000);
 const row=(await f.request('/records/agenda/'+booking.id)).data;assert.equal(row.status,'Cancelado');assert.equal(row.cancel.reason,'Chuva');
 assert.equal((await f.request('/cash')).data.session.totals.cash,10000);
 assert.ok((await ledger(f)).some(x=>x.kind==='Despesa'&&x.value===90));
 assert.equal((await f.book(future(5))).status,201,'horário liberado');
 assert.equal((await f.request(`/agenda/${booking.id}/cancel`,{action:'reter'})).status,409,'já cancelada');
});

test('cancelar: vira crédito do cliente, que paga a próxima reserva sem passar pelo caixa',async t=>{
 const f=await fixture(t);await f.request('/cash/open',{opening:0});const booking=(await f.book(future(6))).data;
 await f.request(`/agenda/${booking.id}/receive`,{method:'Pix',amount:90});
 const done=(await f.request(`/agenda/${booking.id}/cancel`,{action:'credito'})).data;assert.equal(done.creditCents,9000);
 const next=(await f.book(future(13))).data;const summary=(await f.request(`/agenda/${next.id}/payment`)).data;assert.equal(summary.creditCents,9000);
 await f.request('/cash/close',{counted:{Dinheiro:0}});
 const paid=(await f.request(`/agenda/${next.id}/receive`,{method:'Crédito do cliente',amount:90})).data;assert.equal(paid.status,'Recebido','crédito não exige caixa aberto');assert.equal(paid.creditCents,0);
 assert.equal((await f.request(`/agenda/${(await f.book(future(20))).data.id}/receive`,{method:'Crédito do cliente',amount:10})).status,409,'sem saldo');
 // Cancelar a reserva paga com crédito devolve o crédito.
 await f.request(`/agenda/${next.id}/cancel`,{action:'reter'});assert.equal((await f.request(`/agenda/${(await f.book(future(27))).data.id}/payment`)).data.creditCents,9000);
});

test('cancelar esta e as próximas semanas; não devolver mantém a receita',async t=>{
 const f=await fixture(t);await f.request('/cash/open',{opening:0});
 const series=(await f.book(future(2),{recurrenceWeeks:4})).data.records;assert.equal(series.length,4);
 await f.request(`/agenda/${series[1].id}/receive`,{method:'Dinheiro',amount:90});
 const preview=(await f.request(`/agenda/${series[1].id}/payment`)).data;assert.equal(preview.next.length,2);
 const done=(await f.request(`/agenda/${series[1].id}/cancel`,{action:'reter',scope:'next'})).data;assert.equal(done.cancelled,3);assert.equal(done.keptCents,9000);
 const rows=(await f.request('/records/agenda')).data;assert.equal(rows.filter(x=>x.status==='Cancelado').length,3);assert.equal(rows.find(x=>x.id===series[0].id).status,'Pendente');
 assert.equal((await f.request('/cash')).data.session.totals.cash,9000);
});

test('devolução parcial pelo percentual e regra sugerida pela política',async t=>{
 const f=await fixture(t,{cancelPolicy:()=>({allowed:true,untilHours:2,refund:'parcial',refundPercent:50,refundUntilHours:24})});
 await f.request('/cash/open',{opening:0});const booking=(await f.book(future(10))).data;
 await f.request(`/agenda/${booking.id}/receive`,{method:'Dinheiro',amount:90});
 assert.equal((await f.request(`/agenda/${booking.id}/payment`)).data.suggestion.percent,50);
 const done=(await f.request(`/agenda/${booking.id}/cancel`,{action:'devolver',percent:50})).data;assert.equal(done.refundCents,4500);assert.equal(done.keptCents,4500);
 assert.equal(suggestedRefund({refund:'integral',refundUntilHours:24},{date:'2020-01-01',start:'08:00'}).percent,0,'horário passado');
});

test('PDV: venda recebida entra no caixa e precisa do caixa aberto; sem o módulo Caixa, não precisa',async t=>{
 const f=await fixture(t);const product=(await f.save('produtos-lanchonete',{name:'Água',cost:2,value:5,stock:10,status:'Ativo'})).data;
 const order={date:future(0),items:[{productId:product.id,quantity:2}],status:'Recebido',payment:'Pix',orderType:'Balcão'};
 assert.equal((await f.save('pedidos-lanchonete',order)).status,409);
 await f.request('/cash/open',{opening:0});const saved=(await f.save('pedidos-lanchonete',order)).data;
 const s=(await f.request('/cash')).data.session;assert.equal(s.totals.bar,1000);assert.equal(s.totals.received.Pix,1000);
 assert.equal((await ledger(f)).filter(x=>x.sourceId===saved.id).length,1,'uma receita só');
 const off=await fixture(t,{features:()=>({caixa:false})});const p2=(await off.save('produtos-lanchonete',{name:'Água',cost:2,value:5,stock:10,status:'Ativo'})).data;
 assert.equal((await off.save('pedidos-lanchonete',{...order,items:[{productId:p2.id,quantity:1}]})).status,201);
 const b=(await off.book(future(3))).data;assert.equal((await off.request(`/agenda/${b.id}/receive`,{method:'Dinheiro',amount:90})).data.status,'Recebido');
});

test('cancelamento com parte paga online pede devolução online pelo gancho da plataforma',async t=>{
 const calls=[];const f=await fixture(t,{onlineRefund:item=>{calls.push(item);return {message:'Devolução online registrada.'};}});
 const booking=(await f.book(future(8))).data;
 // Cobrança online aprovada (simulada direto no banco, como a conciliação faria).
 const db=f.server.business.db,now=new Date().toISOString();
 db.prepare("INSERT INTO invoices(id,source_module,source_id,billing_module,billing_id,description,amount_cents,currency,account_id,environment,merchant_id,status,idempotency_key,created_at,updated_at,expires_at,created_by) VALUES('inv1','agenda',?,'agenda',?,'Reserva',9000,'BRL','acc','test','m','paid','k1',?,?,?,'u')").run(booking.id,booking.id,now,now,now);
 db.prepare("INSERT INTO provider_payments VALUES('p1','inv1','approved',9000,0,0,'pix',?,?,?)").run(now,now,now);
 f.server.business.put('agenda',booking.id,{...booking,status:'Recebido'});
 const s=(await f.request(`/agenda/${booking.id}/payment`)).data;assert.equal(s.onlineCents,9000);assert.equal(s.dueCents,0);
 const done=(await f.request(`/agenda/${booking.id}/cancel`,{action:'devolver'})).data;
 assert.equal(done.onlineRefundCents,9000);assert.deepEqual(done.messages,['Devolução online registrada.']);assert.equal(calls[0].bookingId,booking.id);
});

test('cobrança de sócio: Receber entra no caixa com troco, gera uma receita e desfazer devolve',async t=>{
 const f=await fixture(t);
 const member=(await f.save('socios',{customerId:f.customer.id,name:'Sócio Prata · Camila Torres',value:119,dueDay:10,status:'Ativo'})).data;
 const charge=(await f.save('cobrancas-socios',{memberId:member.id,name:'Mensalidade 2026-12 · Camila Torres',value:119,dueDate:'2026-12-10',status:'Pendente'})).data;
 const info=(await f.request(`/records/cobrancas-socios/${charge.id}/payment`)).data;
 assert.equal(info.valueCents,11900);assert.equal(info.payer,'Camila Torres');assert.equal(info.cashRequired,true);assert.equal(info.cashOpen,false);
 assert.equal((await f.request(`/records/cobrancas-socios/${charge.id}/receive`,{method:'Pix'})).status,409,'caixa fechado');
 await f.request('/cash/open',{opening:0});
 assert.equal((await f.request(`/records/cobrancas-socios/${charge.id}/receive`,{method:'Cheque'})).status,400);
 assert.equal((await f.request(`/records/cobrancas-socios/${charge.id}/receive`,{method:'Dinheiro',given:100})).status,400,'entregue menor que o valor');
 const done=(await f.request(`/records/cobrancas-socios/${charge.id}/receive`,{method:'Dinheiro',given:150})).data;
 assert.equal(done.status,'Recebido');assert.equal(done.changeCents,3100);assert.equal(done.payment,'Dinheiro');assert.equal(done.movements.length,1);
 assert.equal((await f.request(`/records/cobrancas-socios/${charge.id}/receive`,{method:'Pix'})).status,409,'não recebe duas vezes');
 const revenue=(await ledger(f)).filter(x=>x.kind==='Receita'&&x.status==='Recebido');
 assert.equal(revenue.length,1,'uma receita só');assert.equal(revenue[0].sourceModule,'cobrancas-socios');assert.equal(revenue[0].value,119);
 assert.equal((await f.request('/cash')).data.session.totals.cash,11900);
 // Editar as observações mantém a forma de pagamento; voltar para Pendente devolve do caixa.
 const row=(await f.request('/records/cobrancas-socios/'+charge.id)).data;
 await f.save('cobrancas-socios',{...row,notes:'Pagou na recepção'},charge.id);
 assert.equal((await f.request('/records/cobrancas-socios/'+charge.id)).data.payment,'Dinheiro');
 await f.save('cobrancas-socios',{...row,status:'Pendente'},charge.id);
 assert.equal((await f.request('/cash')).data.session.totals.cash,0);
 assert.equal((await ledger(f)).filter(x=>x.kind==='Receita'&&x.status==='Recebido').length,0);
});
