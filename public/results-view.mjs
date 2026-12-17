// Resultados da arena: financeiro por dia/semana/mês, exportação (planilha e PDF) e indicadores (BI).
// Organizado em abas curtas para a página não crescer com o volume de dados.
import {periodRange,resultsModel,financeCsv,WEEKDAYS} from '/bi-data.mjs';

const TABS=[['financeiro','Financeiro','fas fa-wallet'],['quadras','Quadras','fas fa-th'],['clientes','Clientes','fas fa-users'],['lancamentos','Lançamentos','fas fa-list']];
const PER_PAGE=15;

export function createResultsUI({state,esc,money,icon,pageHeader,today,arenaName}){
 const read=()=>{try{return JSON.parse(sessionStorage.getItem('qr-results')||'{}');}catch{return{};}};
 const save=v=>{try{sessionStorage.setItem('qr-results',JSON.stringify(v));}catch{}};
 const current=()=>{const s=read();return {mode:['dia','semana','mes'].includes(s.mode)?s.mode:'mes',anchor:/^\d{4}-\d{2}-\d{2}$/.test(s.anchor||'')?s.anchor:today(),tab:TABS.some(t=>t[0]===s.tab)?s.tab:'financeiro',page:Number(s.page)>0?Number(s.page):1};};
 const viewPref=()=>{try{return localStorage.getItem('qr-results-view')==='tabela'?'tabela':'grafico';}catch{return 'grafico';}};
 const pct=v=>v.toFixed(1).replace('.',',')+'%';
 const num=v=>String(v).replace('.',',');
 const br=d=>d.slice(8,10)+'/'+d.slice(5,7);
 const hh=h=>String(h).padStart(2,'0')+'h';
 const kpi=(label,value,note,cls='')=>`<article class="rs-kpi ${cls}"><span>${label}</span><strong>${value}</strong>${note?`<small>${note}</small>`:''}</article>`;
 const empty=text=>`<p class="rs-empty">${text}</p>`;
 // Lista curta: até 5 itens e o resto somado em "Outros".
 const bars=(list,total,tone,unit=g=>`${g.count} lançamento(s)`,fmt=money)=>{
  if(!list.length)return empty('Nada no período.');
  const top=list.slice(0,5),rest=list.slice(5),rows=rest.length?[...top,{label:`Outros (${rest.length})`,count:rest.reduce((n,g)=>n+g.count,0),value:rest.reduce((n,g)=>n+g.value,0)}]:top;
  return `<ul class="rs-bars">${rows.map(g=>`<li><span>${esc(g.label)}<small>${unit(g)}</small></span><b>${fmt(g.value)}</b><i style="--w:${total?Math.max(2,g.value/total*100):0}%" class="${tone}"></i></li>`).join('')}</ul>`;
 };
 // Gráfico de colunas por dia (receitas e despesas), altura fixa qualquer que seja o período.
 function dailyChart(days){
  const max=Math.max(1,...days.map(d=>Math.max(d.income,d.expenses))),w=100/days.length;
  const label=(d,i)=>days.length<=7?WEEKDAYS[new Date(d.date+'T12:00:00Z').getUTCDay()]+' '+br(d.date):(i%5===0||i===days.length-1?br(d.date):'');
  return `<div class="rs-chart" role="img" aria-label="Receitas e despesas por dia"><div class="rs-cols">${days.map((d,i)=>`<div class="rs-col" style="width:${w}%" title="${br(d.date)} · receitas ${money(d.income)} · despesas ${money(d.expenses)}"><span class="in" style="height:${d.income/max*100}%"></span><span class="out" style="height:${d.expenses/max*100}%"></span><em>${label(d,i)}</em></div>`).join('')}</div><p class="rs-legend"><span class="lg-in"></span>Receitas <span class="lg-out"></span>Despesas <b>maior dia: ${money(max)}</b></p></div>`;
 }
 const table=(head,rows,emptyText)=>`<div class="tablewrap"><table class="reference-table rs-table"><thead><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')||`<tr><td colspan="${head.length}" class="empty">${emptyText}</td></tr>`}</tbody></table></div>`;
 const pager=(p,pages,total,what)=>pages>1?`<div class="rs-pager"><button type="button" data-rs-page="${p-1}" ${p<=1?'disabled':''} aria-label="Página anterior">${icon('fas fa-chevron-left')}</button><span>Página ${p} de ${pages} · ${total} ${what}</span><button type="button" data-rs-page="${p+1}" ${p>=pages?'disabled':''} aria-label="Próxima página">${icon('fas fa-chevron-right')}</button></div>`:'';
 const groupTable=(list,total,first)=>table([first,'Qtde.','Valor','%'],list.map(g=>`<tr><td>${esc(g.label)}</td><td>${g.count}</td><td>${money(g.value)}</td><td>${total?pct(g.value/total*100):'—'}</td></tr>`),'Nada no período.');
 function financeTable(f,mode,page,print){
  const days=f.days.filter(d=>d.income||d.expenses),pages=Math.max(1,Math.ceil(days.length/PER_PAGE)),p=Math.min(page,pages),list=print?days:days.slice((p-1)*PER_PAGE,p*PER_PAGE);
  return `${mode==='dia'?'':`<section class="rs-card"><h2>${icon('fas fa-calendar-alt')} Dia a dia</h2>${table(['Dia','Receitas','Despesas','Saldo'],list.map(d=>`<tr><td>${WEEKDAYS[new Date(d.date+'T12:00:00Z').getUTCDay()]} ${br(d.date)}</td><td>${money(d.income)}</td><td>${money(d.expenses)}</td><td class="${d.balance<0?'neg':''}">${money(d.balance)}</td></tr>`),'Sem movimento no período.')}${print?'':pager(p,pages,days.length,'dias com movimento')}</section>`}
   <div class="rs-grid"><section class="rs-card"><h2>${icon('fas fa-arrow-down')} Receitas por origem</h2>${groupTable(f.byOrigin,f.income,'Origem')}</section><section class="rs-card"><h2>${icon('fas fa-arrow-up')} Despesas por categoria</h2>${groupTable(f.byCategory,f.expenses,'Categoria')}</section></div>`;
 }
 function financeTab(f,mode,view='grafico',page=1,print=false){
  return `<div class="rs-kpis">${kpi('Receitas',money(f.income),'recebidas no período','pos')}${kpi('Despesas',money(f.expenses),'pagas no período','neg')}${kpi('Saldo',money(f.balance),f.income?'margem '+pct(f.balance/f.income*100):'',f.balance<0?'neg':'')}${kpi('A receber',money(f.pending),'pendentes no período')}</div>
   ${view==='tabela'?financeTable(f,mode,page,print):`${mode==='dia'?'':`<section class="rs-card">${f.days.some(d=>d.income||d.expenses)?dailyChart(f.days):empty('Sem movimento no período.')}</section>`}
   <div class="rs-grid"><section class="rs-card"><h2>${icon('fas fa-arrow-down')} Receitas por origem</h2>${bars(f.byOrigin,f.income,'pos')}</section><section class="rs-card"><h2>${icon('fas fa-arrow-up')} Despesas por categoria</h2>${bars(f.byCategory,f.expenses,'neg')}</section></div>`}`;
 }
 function courtsTab(bi,view='grafico'){
  const tone=v=>v===null?'off':v>=75?'h4':v>=50?'h3':v>=25?'h2':v>0?'h1':'h0';
  const heat=bi.heat.length?`<div class="rs-heat" role="table" aria-label="Ocupação por dia da semana e hora"><div role="row" class="rs-heat-row head"><span></span>${WEEKDAYS.map(w=>`<span role="columnheader">${w}</span>`).join('')}</div>${bi.heat.map(r=>`<div role="row" class="rs-heat-row"><span role="rowheader">${hh(r.hour)}</span>${r.cells.map((v,w)=>`<span role="cell" class="${view==='tabela'?'num':tone(v)}" title="${WEEKDAYS[w]} ${hh(r.hour)}: ${v===null?'fechado':pct(v)}">${view==='tabela'?(v===null?'—':Math.round(v)+'%'):''}</span>`).join('')}</div>`).join('')}</div>${view==='tabela'?'<p class="rs-legend">Percentual de horas reservadas sobre as horas abertas · — fechado</p>':`<p class="rs-legend"><span class="h0"></span>vazio <span class="h1"></span>até 25% <span class="h2"></span>até 50% <span class="h3"></span>até 75% <span class="h4"></span>mais de 75%</p>`}`:empty('Cadastre o horário de funcionamento e as quadras para ver a ocupação.');
  const slots=(list,title)=>list.length?`<h3>${title}</h3><ol class="rs-list">${list.map(s=>`<li><span>${WEEKDAYS[s.weekday]} · ${hh(s.hour)}</span><b>${pct(s.pct)}</b></li>`).join('')}</ol>`:'';
  return `<div class="rs-kpis">${kpi('Ocupação',pct(bi.occupancy),`${num(bi.hours)} h de ${num(bi.capacity)} h abertas`)}${kpi('Ticket médio',money(bi.ticket),`${bi.bookings} reserva(s)`)}${kpi('Valor em reservas',money(bi.bookingValue),'reservas não canceladas')}${kpi('Cancelamentos',pct(bi.cancelRate),`${bi.cancelled} cancelada(s)`,bi.cancelRate>15?'neg':'')}</div>
   <div class="rs-grid rs-grid-heat"><section class="rs-card"><h2>${icon('fas fa-th')} Ocupação por dia e horário</h2>${heat}</section>
    <section class="rs-card"><h2>${icon('fas fa-moon')} Horários</h2>${bi.idle.length?slots(bi.idle,'Mais ociosos')+'<p class="rs-tip">Boas janelas para promoção, aula ou evento.</p>'+slots(bi.busiest,'Mais disputados'):empty('Sem horários abertos no período.')}</section></div>
   <section class="rs-card"><h2>${icon('fas fa-map-marker-alt')} Por quadra</h2>${view==='tabela'?table(['Quadra','Reservas','Horas','Valor'],bi.courts.map(c=>`<tr><td>${esc(c.name)}</td><td>${c.count}</td><td>${num(c.hours)}</td><td>${money(c.value)}</td></tr>`),'Nenhuma quadra ativa.'):bars(bi.courts.map(c=>({label:c.name,count:c.count,value:c.value,hours:c.hours})),bi.courts.reduce((n,c)=>n+c.value,0),'',g=>`${g.count} reserva(s) · ${num(g.hours??0)} h`)}</section>`;
 }
 function customersTab(bi,view='grafico'){
  return `<div class="rs-kpis">${kpi('Clientes que jogaram',bi.customers,'no período')}${kpi('Recorrentes',bi.recurring,'2 reservas ou mais')}${kpi('Clientes recorrentes',pct(bi.recurringShare),'dos clientes do período')}${kpi('Reservas de recorrentes',pct(bi.recurringBookings),'do total de reservas')}</div>
   <section class="rs-card"><h2>${icon('fas fa-users')} Clientes que mais jogaram</h2>${view==='tabela'&&bi.topCustomers.length?table(['Cliente','Reservas','Valor','Última'],bi.topCustomers.map(c=>`<tr><td><a href="#clientes" data-info="${esc(c.id)}">${esc(c.name)}</a>${c.count>=2?' <span class="rs-tag">recorrente</span>':''}</td><td>${c.count}</td><td>${money(c.value)}</td><td>${br(c.last)}</td></tr>`),''):bi.topCustomers.length?`<ol class="rs-rank">${bi.topCustomers.map(c=>`<li><a href="#clientes" data-info="${esc(c.id)}">${esc(c.name)}</a>${c.count>=2?'<span class="rs-tag">recorrente</span>':''}<small>${c.count} reserva(s) · última ${br(c.last)}</small><b>${money(c.value)}</b></li>`).join('')}</ol>`:empty('Nenhuma reserva no período.')}</section>`;
 }
 function entriesTab(f,page,print){
  const pages=Math.max(1,Math.ceil(f.entries.length/PER_PAGE)),p=Math.min(page,pages),list=print?f.entries:f.entries.slice((p-1)*PER_PAGE,p*PER_PAGE);
  return `<section class="rs-card"><div class="tablewrap"><table class="reference-table rs-table"><thead><tr><th>Data</th><th>Descrição</th><th>Categoria / origem</th><th>Valor</th></tr></thead><tbody>${list.map(r=>`<tr><td>${br(r.date)}</td><td>${esc(r.name)}</td><td>${esc(r.category)}</td><td class="${r.kind==='Despesa'?'neg':''}">${r.kind==='Despesa'?'− ':''}${money(r.value)}</td></tr>`).join('')||'<tr><td colspan="4" class="empty">Nenhum lançamento recebido no período.</td></tr>'}</tbody></table></div>
   ${print?'':pager(p,pages,f.entries.length,'lançamentos')}</section>`;
 }
 function page(){
  const {mode,anchor,tab,page:pg}=current(),view=viewPref(),range=periodRange(mode,anchor),{finance:f,bi}=resultsModel(state.records,range);
  const body={financeiro:()=>financeTab(f,mode,view,pg),quadras:()=>courtsTab(bi,view),clientes:()=>customersTab(bi,view),lancamentos:()=>entriesTab(f,pg)}[tab]();
  return pageHeader('resultados')+`<div class="results-page">
   <div class="rs-toolbar"><div class="rs-modes" role="tablist" aria-label="Período">${[['dia','Dia'],['semana','Semana'],['mes','Mês']].map(([k,l])=>`<button type="button" role="tab" aria-selected="${k===mode}" data-rs-mode="${k}">${l}</button>`).join('')}</div>
    <div class="rs-nav"><button type="button" data-rs-go="${range.prev}" aria-label="Período anterior">${icon('fas fa-chevron-left')}</button><strong>${esc(range.label)}</strong><button type="button" data-rs-go="${range.next}" aria-label="Próximo período">${icon('fas fa-chevron-right')}</button><button type="button" class="rs-today" data-rs-go="${today()}">Hoje</button></div>
    <div class="rs-export"><button type="button" class="legacy-button" id="rs-csv">${icon('fas fa-file-excel')} Planilha</button><button type="button" class="legacy-button" id="rs-pdf">${icon('fas fa-file-pdf')} PDF</button></div></div>
   <nav class="rs-tabs" role="tablist" aria-label="Assunto">${TABS.map(([k,l,ic])=>`<button type="button" role="tab" aria-selected="${k===tab}" data-rs-tab="${k}">${icon(ic)}<span>${l}</span></button>`).join('')}${tab==='lancamentos'?'':`<span class="rs-view" role="radiogroup" aria-label="Ver como"><small>Ver como</small>${[['grafico','Gráfico','fas fa-chart-bar'],['tabela','Tabela','fas fa-table']].map(([k,l,ic])=>`<button type="button" role="radio" aria-checked="${k===view}" data-rs-view="${k}">${icon(ic)}<span>${l}</span></button>`).join('')}</span>`}</nav>
   <div class="rs-body">${body}</div>
   <div class="rs-print" hidden><p class="rs-print-title">${esc(arenaName||'')} · Resultados · ${esc(range.label)}</p><h2>Financeiro</h2>${financeTab(f,mode,view,1,true)}<h2>Quadras</h2>${courtsTab(bi,view)}<h2>Clientes</h2>${customersTab(bi,view)}<h2>Lançamentos</h2>${entriesTab(f,1,true)}</div>
  </div>`;
 }
 function bind(rerender,openCustomer){
  const set=patch=>{save({...current(),...patch});rerender();};
  document.querySelectorAll('[data-rs-mode]').forEach(b=>b.onclick=()=>set({mode:b.dataset.rsMode,page:1}));
  document.querySelectorAll('[data-rs-go]').forEach(b=>b.onclick=()=>set({anchor:b.dataset.rsGo,page:1}));
  document.querySelectorAll('[data-rs-tab]').forEach(b=>b.onclick=()=>set({tab:b.dataset.rsTab,page:1}));
  document.querySelectorAll('[data-rs-view]').forEach(b=>b.onclick=()=>{try{localStorage.setItem('qr-results-view',b.dataset.rsView);}catch{}set({page:1});});
  document.querySelectorAll('[data-rs-page]').forEach(b=>b.onclick=()=>set({page:Number(b.dataset.rsPage)}));
  document.querySelectorAll('.rs-body [data-info]').forEach(a=>a.onclick=e=>{e.preventDefault();openCustomer?.(a.dataset.info);});
  document.querySelector('#rs-csv').onclick=()=>{const {mode,anchor}=current(),range=periodRange(mode,anchor),model=resultsModel(state.records,range);
   const blob=new Blob([financeCsv(model)],{type:'text/csv;charset=utf-8'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`resultados-${range.from}-a-${range.to}.csv`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
  // PDF: imprime todas as abas de uma vez (o navegador oferece "Salvar como PDF").
  document.querySelector('#rs-pdf').onclick=()=>{document.body.classList.add('printing-results');const done=()=>{document.body.classList.remove('printing-results');removeEventListener('afterprint',done);};addEventListener('afterprint',done);window.print();};
 }
 return {page,bind};
}
