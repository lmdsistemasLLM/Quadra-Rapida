import test from 'node:test';
import assert from 'node:assert/strict';
import {periodRange,resultsModel,financeCsv} from '../bi-data.mjs';

test('períodos de resultados: dia, semana (seg a dom) e mês',()=>{
 assert.deepEqual([periodRange('dia','2026-12-17').from,periodRange('dia','2026-12-17').next],['2026-12-17','2026-12-18']);
 const w=periodRange('semana','2026-12-17');assert.deepEqual([w.from,w.to,w.prev,w.next],['2026-12-14','2026-12-20','2026-12-07','2026-12-21']);
 const m=periodRange('mes','2026-02-10');assert.deepEqual([m.from,m.to,m.prev,m.next],['2026-02-01','2026-02-28','2026-01-01','2026-03-01']);
 assert.equal(periodRange('mes','2026-12-31').next,'2027-01-01');
 assert.throws(()=>periodRange('ano','2026-12-17'));
});

test('resultados: financeiro, ocupação, ociosos, ticket e recorrentes',()=>{
 const records={
  horarios:[{id:'h',day:'Todos os dias',start:'08:00',end:'12:00',status:'Ativo'}],
  quadras:[{id:'q1',name:'Quadra 1',status:'Ativo'},{id:'q2',name:'Quadra 2',status:'Ativo'}],
  clientes:[{id:'c1',name:'Ana'},{id:'c2',name:'Bia'}],
  'categorias-financeiro':[{id:'luz',name:'Energia',kind:'Despesa'}],
  agenda:[
   {id:'a1',courtId:'q1',customerId:'c1',date:'2026-12-14',start:'08:00',end:'09:00',value:100,status:'Recebido',kind:'Avulsa'},
   {id:'a2',courtId:'q1',customerId:'c1',date:'2026-12-15',start:'08:00',end:'09:30',value:150,status:'Pendente',kind:'Avulsa'},
   {id:'a3',courtId:'q2',customerId:'c2',date:'2026-12-15',start:'10:00',end:'11:00',value:80,status:'Recebido',kind:'Avulsa'},
   {id:'a4',courtId:'q2',customerId:'c2',date:'2026-12-16',start:'10:00',end:'11:00',value:80,status:'Cancelado',kind:'Avulsa'}],
  lancamentos:[
   {id:'l1',name:'Reserva',kind:'Receita',value:100,date:'2026-12-14',status:'Recebido',sourceModule:'agenda'},
   {id:'l2',name:'Reserva',kind:'Receita',value:80,date:'2026-12-15',status:'Recebido',sourceModule:'agenda'},
   {id:'l3',name:'=HYPERLINK("x")',kind:'Receita',value:20,date:'2026-12-15',status:'Recebido',sourceModule:'pedidos-lanchonete'},
   {id:'l4',name:'Conta de luz',kind:'Despesa',value:50,date:'2026-12-16',status:'Recebido',categoryId:'luz'},
   {id:'l5',name:'Fora do período',kind:'Receita',value:999,date:'2026-12-30',status:'Recebido'},
   {id:'l6',name:'Pendente',kind:'Receita',value:40,date:'2026-12-17',status:'Pendente'}]};
 const r=resultsModel(records,periodRange('semana','2026-12-16'));
 assert.equal(r.finance.income,200);assert.equal(r.finance.expenses,50);assert.equal(r.finance.balance,150);assert.equal(r.finance.pending,40);
 assert.deepEqual(r.finance.byOrigin.map(g=>[g.label,g.value]),[['Reservas',180],['Lanchonete',20]]);
 assert.deepEqual(r.finance.byCategory.map(g=>g.label),['Energia']);
 // 7 dias × 4 h × 2 quadras = 56 h abertas; 3,5 h reservadas.
 assert.equal(r.bi.capacity,56);assert.equal(r.bi.hours,3.5);assert.equal(r.bi.occupancy,6.25);
 assert.equal(r.bi.bookings,3);assert.equal(r.bi.ticket,110);assert.equal(r.bi.cancelled,1);assert.equal(r.bi.cancelRate,25);
 assert.equal(r.bi.recurring,1);assert.equal(r.bi.customers,2);assert.equal(r.bi.topCustomers[0].name,'Ana');
 const mon8=r.bi.heat.find(h=>h.hour===8).cells[1];assert.equal(mon8,50);
 const tue9=r.bi.heat.find(h=>h.hour===9).cells[2];assert.equal(tue9,25);
 assert.equal(r.bi.idle[0].pct,0);assert.equal(r.bi.busiest[0].pct,50);
 const csv=financeCsv(r);
 assert.ok(csv.startsWith('\ufeffData;Descrição'));assert.match(csv,/"'=HYPERLINK\(""x""\)"/);assert.match(csv,/Saldo;;;;150,00/);assert.match(csv,/;-50,00/);
});
