import test from 'node:test';
import assert from 'node:assert/strict';
import {monthSummary,monthView} from '../public/agenda-month.mjs';

test('calendário do mês resume reservas por dia e ignora canceladas',()=>{
 const bookings=[
  {date:'2026-12-04',start:'18:00',end:'19:00',value:120,status:'Recebido'},
  {date:'2026-12-04',start:'19:00',end:'20:30',value:150,status:'Pendente'},
  {date:'2026-12-04',start:'20:00',end:'21:00',value:90,status:'Cancelado'},
  {date:'2026-11-30',start:'18:00',end:'19:00',value:100,status:'Recebido'}];
 const hours=d=>d==='2026-12-06'?{start:'08:00',end:'20:00',closed:true}:{start:'08:00',end:'18:00',closed:false};
 const days=monthSummary({bookings,courts:2,hours,date:'2026-12-10'});
 assert.equal(days.length,31);
 const d4=days.find(d=>d.date==='2026-12-04');
 assert.deepEqual({count:d4.count,value:d4.value,paid:d4.paid,pending:d4.pending},{count:2,value:270,paid:1,pending:1});
 assert.equal(d4.occupancy,Math.round(150/(600*2)*100));
 assert.equal(days.find(d=>d.date==='2026-12-06').closed,true);
 const esc=v=>String(v),money=n=>'R$ '+n;
 const html=monthView({summary:days,date:'2026-12-10',today:'2026-12-10',esc,money});
 assert.match(html,/Dezembro de 2026/);
 assert.match(html,/<b>2<\/b> reservas/);
 assert.equal((html.match(/data-month-day=/g)||[]).length,31);
 assert.equal((html.match(/month-cell is-empty/g)||[]).length,2,'dezembro de 2026 começa na terça');
});
