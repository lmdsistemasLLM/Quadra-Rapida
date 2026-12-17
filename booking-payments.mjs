// Pagamento e cancelamento de reservas pela gestão da arena.
// Uma reserva pode ser paga online (Mercado Pago/PixPDV, sempre integral) ou no balcão (dinheiro, Pix, cartão ou crédito do cliente,
// em uma ou mais partes). counterPaid na reserva guarda o total recebido no balcão; a situação fica "Recebido" quando quita.
// Cancelar: só esta data ou também as próximas semanas, e o valor pago é devolvido, vira crédito do cliente ou fica com a arena.
import {withPortalDefaults} from './portal-policy.mjs';
import {CREDIT_METHOD,CASH_METHODS,toCents} from './cash.mjs';

const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
const brl=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const cents=v=>Math.round(Number(v||0)*100);
const CLOSED=['Cancelado','Estornado'];

// Percentual sugerido pela regra de cancelamento da página de reservas (a arena pode escolher outro).
export function suggestedRefund(policy,booking,now=Date.now()){
 const p=withPortalDefaults({cancel:policy||{}}).cancel,hours=(Date.parse(`${booking.date}T${booking.start}:00-03:00`)-now)/3600000;
 if(p.refund==='sem')return {percent:0,text:'Sua regra: sem reembolso'};
 if(hours<p.refundUntilHours)return {percent:0,text:hours>0?`Faltam menos de ${p.refundUntilHours} h para o horário: sua regra não devolve`:'O horário já passou: sua regra não devolve'};
 const percent=p.refund==='integral'?100:p.refundPercent;
 return {percent,text:`Cancelado com ${p.refundUntilHours} h ou mais de antecedência: sua regra devolve ${percent}%`};
}

export function createBookingPayments({db,get,rows,put,cash,fail,transaction,audit,policy=()=>null,onlineRefund=null,onCancelled=null,onPaid=null}){
 const customerName=b=>get('clientes',b.customerId)?.name||'Cliente';
 const describe=b=>`Reserva · ${customerName(b)} · ${get('quadras',b.courtId)?.name||'Quadra'} ${b.date.split('-').reverse().join('/')} ${b.start}`;
 const invoiceOf=id=>db.prepare("SELECT * FROM invoices WHERE source_module='agenda' AND source_id=? ORDER BY created_at DESC LIMIT 1").get(id);
 function online(id){
  const inv=invoiceOf(id);if(!inv)return {cents:0,pending:null,provider:''};
  if(inv.status==='pending')return {cents:0,pending:Date.parse(inv.expires_at)>Date.now()?inv.expires_at:null,provider:inv.provider||'mercadopago'};
  if(!['paid','partially_refunded'].includes(inv.status))return {cents:0,pending:null,provider:inv.provider||'mercadopago'};
  const refunded=db.prepare('SELECT COALESCE(SUM(refunded_cents),0) AS n FROM provider_payments WHERE invoice_id=?').get(inv.id).n;
  return {cents:Math.max(0,inv.amount_cents-refunded),pending:null,provider:inv.provider||'mercadopago',paidAt:db.prepare("SELECT approved_at FROM provider_payments WHERE invoice_id=? AND status IN ('approved','refunded') ORDER BY approved_at LIMIT 1").get(inv.id)?.approved_at||null};
 }
 const creditBalance=customerId=>customerId?rows('creditos').filter(x=>x.customerId===customerId).reduce((n,x)=>n+(x.kind==='Uso'?-1:1)*cents(x.value),0):0;
 function summary(id){
  const b=get('agenda',id);if(!b)throw fail('Reserva não encontrada.',404);
  const movements=cash.forSource('agenda',id),on=online(id);
  const counter=movements.reduce((n,m)=>n+m.signedCents,0),received=movements.filter(m=>m.kind==='recebimento').reduce((n,m)=>n+m.amountCents,0);
  // Valor dividido entre os jogadores: partes pagas online (cotas-reserva) contam como pago.
  const shares=rows('cotas-reserva').filter(x=>x.bookingId===id),splitPaid=shares.filter(x=>['Recebido','Estornado'].includes(x.status)).reduce((n,x)=>n+cents(x.value),0);
  const value=cents(b.value),legacy=b.status==='Recebido'&&!received&&!on.cents&&!splitPaid?value:0;
  const paid=(CLOSED.includes(b.status)?Math.max(0,counter)+on.cents+legacy:received+on.cents+legacy)+splitPaid;
  const splitPending=shares.map(x=>db.prepare("SELECT expires_at FROM invoices WHERE source_module='cotas-reserva' AND source_id=? AND status='pending'").get(x.id)?.expires_at).filter(t=>t&&Date.parse(t)>Date.now()).sort()[0]||null;
  return {bookingId:id,status:b.status,valueCents:value,paidCents:paid,dueCents:CLOSED.includes(b.status)?0:Math.max(0,value-paid),onlineCents:on.cents,onlineProvider:on.provider,onlinePaidAt:on.paidAt||null,pendingOnlineUntil:on.pending,counterCents:Math.max(0,counter),legacyCents:legacy,
   movements,creditCents:creditBalance(b.customerId),cancel:b.cancel||null,suggestion:suggestedRefund(policy(),b),cashOpen:!!cash.current(),cashRequired:cash.enabled(),split:shares.length?{shares:shares.length,paidCents:splitPaid,paid:shares.filter(x=>x.status==='Recebido').map(x=>({id:x.id,name:x.payerName||x.name,cents:cents(x.value),customerId:x.customerId||'',accountId:x.accountId||''}))}:null,pendingSplitUntil:splitPending};
 }
 function receive(id,input,user){
  return transaction(()=>{
   const b=get('agenda',id),s=summary(id);
   if(CLOSED.includes(b.status))throw fail('A reserva está cancelada.',409);
   if(s.pendingOnlineUntil)throw fail(`Esta reserva tem um link de pagamento online aberto até ${new Date(s.pendingOnlineUntil).toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'})}. Espere ele vencer antes de receber no balcão, para o cliente não pagar duas vezes.`,409);
   if(s.pendingSplitUntil)throw fail('Um jogador está pagando a parte dele online agora. Espere alguns minutos antes de receber no balcão.',409);
   if(!s.dueCents)throw fail('Esta reserva já está paga.',409);
   const method=String(input.method||''),amount=toCents(input.amount);
   if(!Number.isInteger(amount)||amount<1)throw fail('Informe o valor a receber.');
   if(amount>s.dueCents)throw fail(`Falta receber só ${brl(s.dueCents)}.`);
   let change=0;
   if(method==='Dinheiro'&&input.given!==''&&input.given!=null){const given=toCents(input.given);if(!Number.isInteger(given)||given<amount)throw fail('O valor entregue é menor que o valor a receber.');change=given-amount;}
   if(method===CREDIT_METHOD){if(amount>s.creditCents)throw fail(`O cliente tem só ${brl(s.creditCents)} de crédito.`,409);put('creditos','uso-'+id+'-'+Date.now(),{customerId:b.customerId,date:today(),value:amount/100,kind:'Uso',notes:'Usado em '+describe(b)});}
   else if(!CASH_METHODS.includes(method))throw fail('Escolha a forma de pagamento.');
   cash.record(user,{kind:'recebimento',method,amountCents:amount,sourceModule:'agenda',sourceId:id,description:describe(b),changeCents:change});
   const counterPaid=Math.round((cents(b.counterPaid)+amount))/100,paidNow=s.paidCents+amount;
   const {id:_,createdAt,...data}=b;put('agenda',id,{...data,counterPaid,status:paidNow>=s.valueCents?'Recebido':'Pendente',createdAt});if(paidNow>=s.valueCents&&b.status!=='Recebido')try{onPaid?.({...data,id,status:'Recebido'});}catch{}
   audit(user.id,'receive','agenda',id);
   return {...summary(id),changeCents:change};
  });
 }
 // Próximas semanas: mesmo cliente, quadra, horário e dia da semana, ainda não canceladas.
 const nextOf=b=>{const day=new Date(b.date+'T12:00:00Z').getUTCDay();return rows('agenda').filter(x=>x.id!==b.id&&x.date>b.date&&!CLOSED.includes(x.status)&&x.customerId===b.customerId&&x.courtId===b.courtId&&x.start===b.start&&x.end===b.end&&(x.kind||'')===(b.kind||'')&&new Date(x.date+'T12:00:00Z').getUTCDay()===day).sort((a,c)=>a.date.localeCompare(c.date));};
 function preview(id){const b=get('agenda',id);if(!b)throw fail('Reserva não encontrada.',404);const next=nextOf(b);return {...summary(id),next:next.map(x=>({id:x.id,date:x.date,paidCents:summary(x.id).paidCents}))};}
 function cancel(id,input,user){
  const action=String(input.action||'devolver'),scope=input.scope==='next'?'next':'one',reason=String(input.reason||'').trim().slice(0,300);
  if(!['devolver','credito','reter'].includes(action))throw fail('Escolha o que fazer com o valor pago.');
  const percent=input.percent===undefined||input.percent===''?100:Number(input.percent);if(!Number.isInteger(percent)||percent<0||percent>100)throw fail('Percentual de devolução inválido.');
  const refundMethod=CASH_METHODS.includes(input.refundMethod)?input.refundMethod:'Dinheiro';
  const online=[];
  const result=transaction(()=>{
   const b=get('agenda',id);if(!b)throw fail('Reserva não encontrada.',404);if(CLOSED.includes(b.status))throw fail('A reserva já está cancelada.',409);
   const targets=[b,...(scope==='next'?nextOf(b):[])],stamp=new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
   let refunded=0,credited=0,kept=0;
   for(const t of targets){
    const s=summary(t.id),creditUsed=s.movements.reduce((n,m)=>n+(m.method===CREDIT_METHOD?m.signedCents:0),0),money=s.counterCents-creditUsed+s.legacyCents;
    const back=c=>Math.round(c*percent/100);
    let info={action,percent,at:new Date().toISOString(),by:user.name||'',reason,refundCents:0,creditCents:0,onlineRefundCents:0};
    // Crédito usado na reserva sempre volta como crédito.
    if(creditUsed>0){put('creditos','estorno-'+t.id,{customerId:t.customerId,date:today(),value:creditUsed/100,kind:'Entrada',notes:'Crédito devolvido: '+describe(t)+' cancelada'});info.creditCents+=creditUsed;}
    if(action==='devolver'){
     const cashBack=back(money);if(cashBack>0){cash.record(user,{kind:'devolucao',method:refundMethod,amountCents:cashBack,sourceModule:'agenda',sourceId:t.id,description:'Devolução · '+describe(t)});info.refundCents+=cashBack;refunded+=cashBack;}
     const onBack=back(s.onlineCents);if(onBack>0){info.onlineRefundCents=onBack;online.push({bookingId:t.id,amountCents:onBack,paidCents:s.onlineCents,percent,reason:reason||'Reserva cancelada pela arena'});}
     kept+=money-cashBack+s.onlineCents-onBack;
    }else if(action==='credito'){
     const value=back(money+s.onlineCents);if(value>0){put('creditos','cancelamento-'+t.id,{customerId:t.customerId,date:today(),value:value/100,kind:'Entrada',notes:'Crédito de '+describe(t)+' cancelada'+(reason?' · '+reason:'')});info.creditCents+=value;credited+=value;}
     kept+=money+s.onlineCents-value;
    }else kept+=money+s.onlineCents;
    // Partes pagas pelos jogadores (divisão): cada pagador recebe a devolução online ou o crédito na própria ficha.
    for(const share of s.split?.paid||[]){
     if(action==='devolver'){const v=back(share.cents);if(v>0){info.onlineRefundCents+=v;online.push({bookingId:share.id,accountId:share.accountId,amountCents:v,paidCents:share.cents,percent,reason:reason||'Reserva cancelada pela arena'});}kept+=share.cents-v;}
     else if(action==='credito'&&share.customerId){const v=back(share.cents);if(v>0){put('creditos','cancelamento-'+share.id,{customerId:share.customerId,date:today(),value:v/100,kind:'Entrada',notes:'Crédito da parte paga em '+describe(t)+' cancelada'+(reason?' · '+reason:'')});info.creditCents+=v;credited+=v;}kept+=share.cents-v;}
     else kept+=share.cents;
    }
    for(const share of rows('cotas-reserva').filter(x=>x.bookingId===t.id&&x.status==='Pendente')){const {id:sid,createdAt:sc,...rest}=share;put('cotas-reserva',sid,{...rest,status:'Cancelado',createdAt:sc});}
    const {id:_,createdAt,...data}=t;
    put('agenda',t.id,{...data,status:'Cancelado',cancel:info,notes:`${t.notes||''}${t.notes?' · ':''}Cancelada por ${user.name||'arena'} em ${stamp}${reason?' · '+reason:''}`.slice(0,1000),createdAt});
    audit(user.id,'cancel','agenda',t.id);
   }
   return {cancelled:targets.length,ids:targets.map(x=>x.id),refundCents:refunded,creditCents:credited,keptCents:kept};
  });
  // Parte online: vira pedido de devolução (Reserva Online › Devoluções), concluída com um clique pelo Mercado Pago/PixPDV.
  const messages=[];
  for(const item of online){let done=null;try{done=onlineRefund?onlineRefund(item):null;}catch(error){done={message:error.message};}
   messages.push(done?.message||`Devolva ${brl(item.amountCents)} pago online em Financeiro › Pagamentos Online.`);}
  for(const t of result.ids||[])try{onCancelled?.(get('agenda',t),reason);}catch{}
  return {...result,onlineRefundCents:online.reduce((n,x)=>n+x.amountCents,0),messages};
 }
 return {summary,preview,receive,cancel,creditBalance};
}
