import test from 'node:test';
import assert from 'node:assert/strict';
import {customerCard} from '../public/customer-card.mjs';

test('ficha do cliente soma pago, pendências e mostra próximas reservas',()=>{
 const records={
  clientes:[{id:'c1',name:'Ana Lima',document:'52998224725',phone:'11987654321',email:'ana@exemplo.invalid'}],
  quadras:[{id:'q1',name:'Quadra 1'}],
  agenda:[
   {id:'a1',customerId:'c1',courtId:'q1',date:'2026-12-01',start:'18:00',end:'19:00',value:100,status:'Recebido'},
   {id:'a2',customerId:'c1',courtId:'q1',date:'2026-12-05',start:'18:00',end:'19:00',value:120,status:'Pendente'},
   {id:'a3',customerId:'c1',courtId:'q1',date:'2026-12-20',start:'19:00',end:'20:00',value:130,status:'Pendente'},
   {id:'a4',customerId:'c1',courtId:'q1',date:'2026-12-02',start:'18:00',end:'19:00',value:999,status:'Cancelado'},
   {id:'a5',customerId:'outro',courtId:'q1',date:'2026-12-02',start:'18:00',end:'19:00',value:500,status:'Recebido'}],
  'cobrancas-avulso':[{id:'x',customerId:'c1',name:'Uniforme',value:50,dueDate:'2026-12-08',status:'Pendente'}],
  'pedidos-lanchonete':[{id:'p',customerId:'c1',value:30,date:'2026-12-09',status:'Recebido'}],
  creditos:[{id:'cr',customerId:'c1',value:25}]};
 const all=k=>records[k]||[],get=(k,id)=>all(k).find(x=>x.id===id);
 const html=customerCard({row:records.clientes[0],all,get,esc:v=>String(v??''),money:n=>'R$'+Number(n).toFixed(2),displayDate:d=>d,formatDoc:d=>d,today:'2026-12-10',canEdit:true});
 assert.match(html,/<small>Reservas<\/small><b>3<\/b>/);
 assert.match(html,/Total pago<\/small><b>R\$130.00/,'100 da reserva + 30 da lanchonete');
 assert.match(html,/Em aberto<\/small><b>R\$170.00/,'reserva vencida 120 + cobrança 50; a futura não conta');
 assert.match(html,/Créditos<\/small><b>R\$25.00/);
 assert.match(html,/Próximas reservas/);
 assert.match(html,/wa\.me\/5511987654321/);
 assert.doesNotMatch(html,/999/);
});
