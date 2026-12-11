// Caixa da arena e recebimentos no balcão.
// Um caixa aberto por vez na arena; cada movimento guarda quem fez. Valores em centavos.
// Tipos: abertura (+), recebimento (+), suprimento (+), sangria (−), devolucao (−).
// "Crédito do cliente" quita reservas com saldo já pago antes: não entra no caixa nem vira receita nova.
import {randomUUID} from 'node:crypto';

export const CASH_METHODS=['Dinheiro','Pix','Cartão de débito','Cartão de crédito'];
export const CREDIT_METHOD='Crédito do cliente';
const SIGN={abertura:1,recebimento:1,suprimento:1,sangria:-1,devolucao:-1};
const LABEL={abertura:'Abertura do caixa',suprimento:'Suprimento',sangria:'Sangria',recebimento:'Recebimento',devolucao:'Devolução'};
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
export const toCents=value=>{const n=Math.round(Number(String(value??'').replace(',','.'))*100);return Number.isFinite(n)?n:NaN;};
const brl=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});

export function createCash({db,get,rows,put,fail,enabled=()=>true}){
 db.exec(`CREATE TABLE IF NOT EXISTS cash_sessions(id TEXT PRIMARY KEY,opened_at TEXT NOT NULL,opened_by TEXT NOT NULL,opened_name TEXT NOT NULL,opening_cents INTEGER NOT NULL,closed_at TEXT,closed_by TEXT,closed_name TEXT,expected TEXT,counted TEXT,difference_cents INTEGER,keep_cents INTEGER,notes TEXT NOT NULL DEFAULT '');
 CREATE UNIQUE INDEX IF NOT EXISTS cash_one_open ON cash_sessions((closed_at IS NULL)) WHERE closed_at IS NULL;
 CREATE TABLE IF NOT EXISTS cash_movements(id TEXT PRIMARY KEY,session_id TEXT REFERENCES cash_sessions(id),created_at TEXT NOT NULL,user_id TEXT NOT NULL,user_name TEXT NOT NULL,kind TEXT NOT NULL,method TEXT NOT NULL,amount_cents INTEGER NOT NULL CHECK(amount_cents>0),source_module TEXT NOT NULL DEFAULT '',source_id TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',change_cents INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS cash_movements_session ON cash_movements(session_id);
 CREATE INDEX IF NOT EXISTS cash_movements_source ON cash_movements(source_module,source_id);`);
 const now=()=>new Date().toISOString();
 const current=()=>db.prepare('SELECT * FROM cash_sessions WHERE closed_at IS NULL').get()||null;
 const movement=row=>({id:row.id,sessionId:row.session_id,createdAt:row.created_at,userName:row.user_name,kind:row.kind,label:LABEL[row.kind]||row.kind,method:row.method,amountCents:row.amount_cents,signedCents:(SIGN[row.kind]||1)*row.amount_cents,changeCents:row.change_cents,sourceModule:row.source_module,sourceId:row.source_id,description:row.description});
 const movementsOf=sessionId=>db.prepare('SELECT * FROM cash_movements WHERE session_id=? ORDER BY created_at,rowid').all(sessionId).map(movement);
 // Totais de uma sessão: o que deve haver em cada forma, quanto entrou de quadras e de lanchonete.
 function totals(list){
  const byMethod=Object.fromEntries(CASH_METHODS.map(m=>[m,0])),received=Object.fromEntries(CASH_METHODS.map(m=>[m,0])),count=Object.fromEntries(CASH_METHODS.map(m=>[m,0]));
  let courts=0,bar=0,other=0,receivedTotal=0,refunded=0;
  for(const m of list){if(!(m.method in byMethod))continue;byMethod[m.method]+=m.signedCents;
   if(m.kind==='recebimento'){received[m.method]+=m.amountCents;count[m.method]++;receivedTotal+=m.amountCents;if(m.sourceModule==='agenda')courts+=m.amountCents;else if(m.sourceModule==='pedidos-lanchonete')bar+=m.amountCents;else other+=m.amountCents;}
   if(m.kind==='devolucao')refunded+=m.amountCents;}
  return {expected:byMethod,received,count,receivedTotal,refunded,courts,bar,other,cash:byMethod.Dinheiro};
 }
 const view=s=>{if(!s)return null;const list=movementsOf(s.id);return {id:s.id,openedAt:s.opened_at,openedBy:s.opened_name,openingCents:s.opening_cents,closedAt:s.closed_at,closedBy:s.closed_name,notes:s.notes,keepCents:s.keep_cents,differenceCents:s.difference_cents,counted:s.counted?JSON.parse(s.counted):null,closedExpected:s.expected?JSON.parse(s.expected):null,movements:list,totals:totals(list)};};
 const lastKeep=()=>db.prepare('SELECT keep_cents FROM cash_sessions WHERE closed_at IS NOT NULL ORDER BY closed_at DESC LIMIT 1').get()?.keep_cents||0;
 const insert=(session,user,kind,method,cents,extra={})=>{const id=randomUUID();db.prepare('INSERT INTO cash_movements(id,session_id,created_at,user_id,user_name,kind,method,amount_cents,source_module,source_id,description,change_cents) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(id,session?.id||null,now(),String(user?.id||'sistema'),String(user?.name||'Sistema').slice(0,100),kind,method,cents,extra.sourceModule||'',extra.sourceId||'',String(extra.description||'').slice(0,200),extra.changeCents||0);return id;};
 const cents=(value,label,{zero=false}={})=>{const c=toCents(value);if(!Number.isInteger(c)||c<(zero?0:1)||c>100000000)throw fail(`Informe ${label}.`);return c;};
 const requireOpen=()=>{const s=current();if(!s)throw fail('O caixa está fechado. Abra o caixa em Financeiro › Caixa para receber no balcão.',409);return s;};
 return {
  enabled,current,
  status(){return {enabled:enabled(),session:view(current()),suggestedOpening:lastKeep()};},
  open(user,input){
   if(current())throw fail('Já existe um caixa aberto.',409);
   const opening=cents(input.opening??0,'o troco inicial',{zero:true}),id=randomUUID();
   db.prepare('INSERT INTO cash_sessions(id,opened_at,opened_by,opened_name,opening_cents) VALUES(?,?,?,?,?)').run(id,now(),String(user.id),String(user.name||'').slice(0,100),opening);
   if(opening)insert({id},user,'abertura','Dinheiro',opening,{description:'Troco inicial'});
   return view(current());
  },
  move(user,input){
   const s=requireOpen(),kind=input.kind;if(!['sangria','suprimento'].includes(kind))throw fail('Movimento inválido.');
   const amount=cents(input.amount,'o valor'),description=String(input.description||'').trim().slice(0,200);
   if(kind==='sangria'){if(!description)throw fail('Diga o motivo da sangria (ex.: depósito no banco).');const cash=totals(movementsOf(s.id)).cash;if(amount>cash)throw fail(`Há só ${brl(Math.max(0,cash))} em dinheiro no caixa.`,409);}
   insert(s,user,kind,'Dinheiro',amount,{description});return view(current());
  },
  close(user,input){
   const s=requireOpen(),t=totals(movementsOf(s.id)),counted={};
   for(const m of CASH_METHODS){const raw=input.counted?.[m];if(raw===''||raw==null)continue;counted[m]=cents(raw,'o valor contado em '+m,{zero:true});}
   if(!('Dinheiro' in counted))throw fail('Informe quanto há em dinheiro no caixa.');
   const keep=input.keep===''||input.keep==null?0:cents(input.keep,'o troco para o próximo caixa',{zero:true});if(keep>counted.Dinheiro)throw fail('O troco deixado não pode ser maior que o dinheiro contado.');
   const difference=counted.Dinheiro-t.cash;
   const r=db.prepare('UPDATE cash_sessions SET closed_at=?,closed_by=?,closed_name=?,expected=?,counted=?,difference_cents=?,keep_cents=?,notes=? WHERE id=? AND closed_at IS NULL').run(now(),String(user.id),String(user.name||'').slice(0,100),JSON.stringify(t.expected),JSON.stringify(counted),difference,keep,String(input.notes||'').trim().slice(0,500),s.id);
   if(r.changes!==1)throw fail('O caixa já foi fechado.',409);
   return view(db.prepare('SELECT * FROM cash_sessions WHERE id=?').get(s.id));
  },
  history(limit=30){return db.prepare('SELECT * FROM cash_sessions WHERE closed_at IS NOT NULL ORDER BY closed_at DESC LIMIT ?').all(limit).map(s=>{const t=totals(movementsOf(s.id));return {id:s.id,openedAt:s.opened_at,openedBy:s.opened_name,closedAt:s.closed_at,closedBy:s.closed_name,receivedTotal:t.receivedTotal,refunded:t.refunded,differenceCents:s.difference_cents,notes:s.notes};});},
  session(id){const s=db.prepare('SELECT * FROM cash_sessions WHERE id=?').get(String(id));if(!s)throw fail('Caixa não encontrado.',404);return view(s);},
  // Recebimento ou devolução ligado a um registro (reserva, pedido). ledger=true lança a receita/despesa no financeiro.
  // Com o módulo Caixa ligado, dinheiro, Pix e cartão no balcão exigem caixa aberto.
  record(user,{kind,method,amountCents,sourceModule,sourceId,description,changeCents=0,ledger=true}){
   const credit=method===CREDIT_METHOD;if(!credit&&!CASH_METHODS.includes(method))throw fail('Escolha a forma de pagamento.');
   const session=credit?null:enabled()?requireOpen():current();
   if(kind==='devolucao'&&method==='Dinheiro'&&session){const cash=totals(movementsOf(session.id)).cash;if(amountCents>cash)throw fail(`Há só ${brl(Math.max(0,cash))} em dinheiro no caixa para devolver.`,409);}
   const id=insert(session,user,kind,method,amountCents,{sourceModule,sourceId,description,changeCents});
   if(ledger&&!credit)put('lancamentos','caixa-'+id,{name:`${description} · ${method}`.slice(0,200),kind:kind==='devolucao'?'Despesa':'Receita',value:amountCents/100,date:today(),status:'Recebido',sourceModule:'caixa',sourceId:id});
   return id;
  },
  forSource:(module,id)=>db.prepare('SELECT * FROM cash_movements WHERE source_module=? AND source_id=? ORDER BY created_at,rowid').all(module,id).map(movement),
 };
}
