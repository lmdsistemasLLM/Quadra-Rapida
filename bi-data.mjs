// Resultados da arena: financeiro por dia/semana/mês e indicadores de negócio (BI).
// Puro e compartilhado com o navegador (/bi-data.mjs) para a tela e os testes usarem a mesma conta.
import {openingHours} from './modules.mjs';
import {revenueSeries} from './dashboard-data.mjs';

const ISO=/^\d{4}-\d{2}-\d{2}$/;
const round=v=>Math.round(v*100)/100;
const sum=list=>round(list.reduce((n,x)=>n+Number(x.value||0),0));
const minutes=t=>Number(String(t).slice(0,2))*60+Number(String(t).slice(3,5));
export const addDays=(day,n)=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const weekday=day=>new Date(day+'T12:00:00Z').getUTCDay();
export const WEEKDAYS=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const MONTHS=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const br=day=>day.slice(8,10)+'/'+day.slice(5,7)+'/'+day.slice(0,4);

/** Período do relatório: dia, semana (segunda a domingo) ou mês que contém a data. */
export function periodRange(mode,anchor){
 if(!ISO.test(anchor||''))throw new Error('Data inválida.');
 if(mode==='dia')return {mode,from:anchor,to:anchor,label:br(anchor),prev:addDays(anchor,-1),next:addDays(anchor,1)};
 if(mode==='semana'){const from=addDays(anchor,-((weekday(anchor)+6)%7)),to=addDays(from,6);return {mode,from,to,label:`${br(from).slice(0,5)} a ${br(to)}`,prev:addDays(from,-7),next:addDays(from,7)};}
 if(mode==='mes'){const from=anchor.slice(0,8)+'01',next=new Date(Date.UTC(+anchor.slice(0,4),+anchor.slice(5,7),1)).toISOString().slice(0,10),to=addDays(next,-1);return {mode,from,to,label:`${MONTHS[+anchor.slice(5,7)-1].replace(/^./,c=>c.toUpperCase())} de ${anchor.slice(0,4)}`,prev:addDays(from,-1).slice(0,8)+'01',next};}
 throw new Error('Período inválido.');
}

export function resultsModel(records,{from,to}){
 if(!ISO.test(from||'')||!ISO.test(to||'')||from>to)throw new Error('Período inválido.');
 if((Date.parse(to)-Date.parse(from))/86400000>366)throw new Error('Selecione até 366 dias.');
 const all=key=>records[key]||[],byId=(key,id)=>all(key).find(r=>r.id===id);
 const within=r=>r.date>=from&&r.date<=to;
 const origin=r=>{
  if(['agenda','cobrancas-agenda','cotas-reserva'].includes(r.sourceModule))return 'bookings';
  if(r.sourceModule==='caixa')return 'manual';
  return ({'pedidos-lanchonete':'snack','mensalidades-aulas':'school','cobrancas-aulas':'school','cobrancas-socios':'members','cobrancas-avulso':'charges',creditos:'credits'})[r.sourceModule]||'manual';
 };
 // ---- Financeiro: só lançamentos recebidos/pagos no período.
 const entries=all('lancamentos').filter(r=>within(r)&&r.status==='Recebido');
 const income=entries.filter(r=>r.kind==='Receita'),expenses=entries.filter(r=>r.kind==='Despesa');
 const categoryName=id=>byId('categorias-financeiro',id)?.name||'Sem categoria';
 const group=(list,keyOf)=>{const map=new Map();for(const r of list){const k=keyOf(r);const g=map.get(k)||{label:k,count:0,value:0};g.count++;g.value=round(g.value+Number(r.value||0));map.set(k,g);}return [...map.values()].sort((a,b)=>b.value-a.value);};
 const labels=Object.fromEntries(revenueSeries.map(s=>[s.key,s.label]));
 const days=[];for(let d=from;d<=to;d=addDays(d,1)){const i=income.filter(r=>r.date===d),e=expenses.filter(r=>r.date===d);days.push({date:d,income:sum(i),expenses:sum(e),balance:round(sum(i)-sum(e))});}
 const finance={income:sum(income),expenses:sum(expenses),balance:round(sum(income)-sum(expenses)),
  byOrigin:group(income,r=>labels[origin(r)]||'Lançamentos'),byCategory:group(expenses,r=>categoryName(r.categoryId)),
  pending:sum(all('lancamentos').filter(r=>within(r)&&r.status==='Pendente'&&r.kind==='Receita')),
  days,entries:[...entries].sort((a,b)=>a.date.localeCompare(b.date)||String(a.name).localeCompare(String(b.name))).map(r=>({date:r.date,name:r.name||'',kind:r.kind,value:Number(r.value||0),category:r.kind==='Despesa'?categoryName(r.categoryId):labels[origin(r)]||'Lançamentos',account:byId('contas-bancarias',r.accountId)?.name||''}))};

 // ---- BI: reservas válidas no período (canceladas contam só na taxa de cancelamento).
 const inPeriod=all('agenda').filter(within),cancelled=inPeriod.filter(r=>['Cancelado','Estornado'].includes(r.status));
 const bookings=inPeriod.filter(r=>!['Cancelado','Estornado'].includes(r.status)&&r.kind!=='Aula');
 const courts=all('quadras').filter(r=>r.status==='Ativo');
 // Grade de ocupação por dia da semana × hora cheia: horas reservadas ÷ horas abertas.
 const open=Array.from({length:7},()=>new Map()),used=Array.from({length:7},()=>new Map());let capacity=0;
 for(let d=from;d<=to;d=addDays(d,1)){const h=openingHours(all('horarios'),d);if(h.closed)continue;const w=weekday(d);
  for(let m=minutes(h.start);m<minutes(h.end);m+=60){const hour=Math.floor(m/60),slot=Math.min(60,minutes(h.end)-m)/60*courts.length;open[w].set(hour,(open[w].get(hour)||0)+slot);capacity+=slot;}}
 let hours=0;const perCourt=new Map(courts.map(c=>[c.id,{name:c.name,hours:0,value:0,count:0}]));
 for(const b of bookings){const s=minutes(b.start),e=minutes(b.end),w=weekday(b.date);hours+=(e-s)/60;
  for(let m=s;m<e;m=Math.floor(m/60)*60+60){const hour=Math.floor(m/60),part=(Math.min(e,hour*60+60)-m)/60;used[w].set(hour,(used[w].get(hour)||0)+part);}
  const c=perCourt.get(b.courtId);if(c){c.hours+=(e-s)/60;c.value=round(c.value+Number(b.value||0));c.count++;}}
 const hoursList=[...new Set(open.flatMap(m=>[...m.keys()]))].sort((a,b)=>a-b);
 const heat=hoursList.map(hour=>({hour,cells:open.map((m,w)=>{const cap=m.get(hour)||0;return cap?Math.min(100,round((used[w].get(hour)||0)/cap*100)):null;})}));
 const slots=heat.flatMap(row=>row.cells.map((pct,w)=>pct===null?null:{weekday:w,hour:row.hour,pct})).filter(Boolean);
 const idle=[...slots].sort((a,b)=>a.pct-b.pct||a.weekday-b.weekday||a.hour-b.hour).slice(0,5);
 const busiest=[...slots].sort((a,b)=>b.pct-a.pct).slice(0,3).filter(s=>s.pct>0);
 // Clientes recorrentes: dois ou mais horários no período.
 const perCustomer=new Map();for(const b of bookings){if(!b.customerId)continue;const g=perCustomer.get(b.customerId)||{id:b.customerId,name:byId('clientes',b.customerId)?.name||'Cliente',count:0,value:0,last:''};g.count++;g.value=round(g.value+Number(b.value||0));if(b.date>g.last)g.last=b.date;perCustomer.set(b.customerId,g);}
 const customers=[...perCustomer.values()],recurring=customers.filter(c=>c.count>=2);
 const value=sum(bookings);
 const bi={bookings:bookings.length,hours:round(hours),capacity:round(capacity),occupancy:capacity?round(hours/capacity*100):0,
  ticket:bookings.length?round(value/bookings.length):0,bookingValue:value,cancelled:cancelled.length,
  cancelRate:inPeriod.length?round(cancelled.length/inPeriod.length*100):0,
  customers:customers.length,recurring:recurring.length,recurringShare:customers.length?round(recurring.length/customers.length*100):0,
  recurringBookings:bookings.length?round(recurring.reduce((n,c)=>n+c.count,0)/bookings.length*100):0,
  topCustomers:[...customers].sort((a,b)=>b.count-a.count||b.value-a.value).slice(0,10),
  courts:[...perCourt.values()].map(c=>({...c,hours:round(c.hours)})).sort((a,b)=>b.value-a.value),
  heat,idle,busiest,online:bookings.filter(b=>b.origin==='online'||b.publicBookingId).length};
 return {from,to,finance,bi};
}

/** CSV para Excel (separador ";" e BOM, padrão brasileiro). */
export function financeCsv(model){
 const cell=v=>{if(typeof v==='number')return v.toFixed(2).replace('.',',');let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return /[;"\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
 const lines=[['Data','Descrição','Tipo','Categoria / Origem','Conta','Valor (R$)'],...model.finance.entries.map(r=>[br(r.date),r.name,r.kind,r.category,r.account,r.kind==='Despesa'?-r.value:r.value]),[],['','Receitas','','','',model.finance.income],['','Despesas','','','',-model.finance.expenses],['','Saldo','','','',model.finance.balance]];
 return '\ufeff'+lines.map(l=>l.map(cell).join(';')).join('\r\n')+'\r\n';
}
