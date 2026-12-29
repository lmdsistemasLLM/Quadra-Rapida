// Agenda em calendário mensal: resumo de reservas por dia (quantidade, valor, pagas/pendentes, ocupação).
const WEEK=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const mins=x=>Number(String(x).slice(0,2))*60+Number(String(x).slice(3,5));
export function monthSummary({bookings,lessons=()=>[],courts,hours,date}){
 const first=date.slice(0,7)+'-01',start=new Date(first+'T12:00:00Z'),month=start.getUTCMonth();
 const out=[];const day=new Date(start);
 while(day.getUTCMonth()===month){
  const iso=day.toISOString().slice(0,10),list=bookings.filter(b=>b.date===iso&&!['Cancelado','Estornado'].includes(b.status)),h=hours(iso);
  const open=h.closed?0:Math.max(0,mins(h.end)-mins(h.start))*courts,classes=h.closed?[]:lessons(iso),used=[...list,...classes].reduce((s,b)=>s+Math.max(0,mins(b.end)-mins(b.start)),0);
  out.push({date:iso,lessons:classes.length,count:list.length,value:list.reduce((s,b)=>s+Number(b.value||0),0),paid:list.filter(b=>b.status==='Recebido').length,pending:list.filter(b=>b.status!=='Recebido').length,closed:h.closed,occupancy:open?Math.min(100,Math.round(used/open*100)):0});
  day.setUTCDate(day.getUTCDate()+1);
 }
 return out;
}
export function monthView({summary,date,today,esc,money}){
 const first=new Date(summary[0].date+'T12:00:00Z'),lead=first.getUTCDay();
 const raw=first.toLocaleDateString('pt-BR',{timeZone:'UTC',month:'long',year:'numeric'}),title=raw[0].toUpperCase()+raw.slice(1);
 const total=summary.reduce((a,d)=>({count:a.count+d.count,value:a.value+d.value,paid:a.paid+d.paid,pending:a.pending+d.pending}),{count:0,value:0,paid:0,pending:0});
 const cells=[...Array(lead).fill('<div class="month-cell is-empty" aria-hidden="true"></div>'),...summary.map(d=>{
  const n=Number(d.date.slice(8)),level=d.occupancy>=70?'high':d.occupancy>=35?'mid':d.count?'low':'none';
  return `<button type="button" class="month-cell${d.date===today?' is-today':''}${d.date===date?' is-selected':''}${d.closed?' is-closed':''}" data-month-day="${esc(d.date)}" aria-label="${esc(new Date(d.date+'T12:00:00Z').toLocaleDateString('pt-BR',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'}))}: ${d.count} reservas">
<span class="month-day">${n}</span>${d.lessons?`<span class="month-lessons">${d.lessons} aula${d.lessons>1?'s':''}</span>`:''}${d.closed?'<span class="month-closed">Fechado</span>':d.count?`<span class="month-count"><b>${d.count}</b> ${d.count===1?'reserva':'reservas'}</span><span class="month-value">${money(d.value)}</span><span class="month-status">${d.paid?`<i class="ok">${d.paid} paga${d.paid>1?'s':''}</i>`:''}${d.pending?`<i class="warn">${d.pending} pendente${d.pending>1?'s':''}</i>`:''}</span><span class="month-bar" data-level="${level}"><span style="width:${d.occupancy}%"></span></span>`:'<span class="month-free">Livre</span>'}</button>`;})];
 return `<section class="month-agenda"><div class="month-head"><div class="month-nav"><button type="button" class="legacy-button icon" data-month="-1" aria-label="Mês anterior">«</button><h2>${esc(title)}</h2><button type="button" class="legacy-button icon" data-month="1" aria-label="Próximo mês">»</button><button type="button" class="legacy-button" id="month-today">Hoje</button></div>
<div class="month-totals"><span><b>${total.count}</b> reservas</span><span><b>${money(total.value)}</b> no mês</span><span class="ok"><b>${total.paid}</b> pagas</span><span class="warn"><b>${total.pending}</b> pendentes</span></div></div>
<div class="month-grid">${WEEK.map(w=>`<div class="month-week">${w}</div>`).join('')}${cells.join('')}</div>
<p class="month-hint">Toque em um dia para abrir a agenda daquele dia. A barra mostra a ocupação das quadras no horário de funcionamento.</p></section>`;
}
