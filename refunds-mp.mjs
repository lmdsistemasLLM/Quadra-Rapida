// Devolução pelo Mercado Pago com um clique da arena.
// Regras: a arena confirma; cada solicitação tem uma chave única reaproveitada em toda nova tentativa (o Mercado Pago não duplica);
// a devolução só é dada como feita depois de consultada na API; se a comunicação cair, a consulta a cada minuto termina o trabalho.
import {fail} from './platform-security.mjs';

const RETRY_WINDOW_MS=24*3600000,MAX_ATTEMPTS=5,GIVE_UP_MS=3*24*3600000;

export function createMpRefunds({store,engine,expense,now=()=>Date.now()}){
 const busy=new Set();
 const money=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const notify=(row,title,content)=>store.db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run(`${title.slice(0,12)}-${row.id}`,row.tenant_id,'',title,content,store.now());
 // Devolução nossa no Mercado Pago: mesmo valor, criada depois que a arena clicou e não recusada.
 const ours=(row,info)=>info.refunds.filter(r=>r.amountCents===row.amount_cents&&!['rejected','cancelled'].includes(r.status)&&(!r.createdAt||Date.parse(r.createdAt)>=Date.parse(row.processing_since)-120000));
 function done(e,row,info,refundId){
  const mine=ours(row,info),id=refundId||mine.find(r=>r.status==='approved')?.id||mine[0]?.id||'';
  const note=`Devolvido pelo Mercado Pago${id?' (devolução nº '+id+')':''} para ${info.method}`;
  const finished=store.refunds.mpDone(row.id,{providerRefundId:id,method:info.method,note});
  if(finished){expense(e,finished);store.audit(finished.requested_by||'mercadopago','refund_mp_done',finished.tenant_id);}
  return finished||store.refunds.get(row.tenant_id,row.id);
 }
 // Um passo da devolução: consulta, e só envia (com a mesma chave) se ainda não houver devolução nossa no Mercado Pago.
 async function settle(e,row,{first=false}={}){
  const pay=e.business.payments,target=row.base_refunded_cents+row.amount_cents;
  const check=async()=>{try{return await pay.refundCheck(row.payment_id);}catch{return null;}};
  let info=first?null:await check();
  if(info&&info.refundedCents>=target)return done(e,row,info);
  if(info&&ours(row,info).length){// Já existe e ainda está sendo processada: só espera, nunca envia outra.
   if(now()-Date.parse(row.processing_since)>GIVE_UP_MS)return giveUp(row);
   return store.refunds.mpWait(row.id,'Devolução registrada no Mercado Pago, aguardando confirmação.',{count:false});}
  if(!first&&!info)return wait(row,'Não foi possível consultar o Mercado Pago.');
  if(now()-Date.parse(row.processing_since)>RETRY_WINDOW_MS)return giveUp(row);
  const sent=await pay.requestRefund(row.payment_id,row.amount_cents,row.refund_key);
  if(sent.outcome==='sent'){info=await check();if(info&&info.refundedCents>=target)return done(e,row,info,sent.refundId);return store.refunds.mpWait(row.id,'Devolução enviada, aguardando confirmação do Mercado Pago.',{count:!info});}
  if(sent.outcome==='rejected'){info=await check();if(info&&info.refundedCents>=target)return done(e,row,info);const back=store.refunds.mpRejected(row.id,sent.message);store.audit(row.requested_by||'mercadopago','refund_mp_rejected',row.tenant_id);return back;}
  // Sem resposta: consulta na hora, porque a devolução pode ter chegado ao Mercado Pago mesmo assim.
  info=await check();if(info&&info.refundedCents>=target)return done(e,row,info);
  return wait(row,sent.message);
 }
 function wait(row,message){const next=store.refunds.mpWait(row.id,message,{max:MAX_ATTEMPTS});if(next?.status==='verificar')warn(next);return next;}
 function giveUp(row){const next=store.refunds.mpCheck(row.id);warn(next);return next;}
 function warn(row){const account=store.accountById(row.account_id);notify(row,'Confira uma devolução no Mercado Pago',`Não conseguimos confirmar a devolução de ${money(row.amount_cents)} para ${account?.name||'o cliente'}. Veja no painel do Mercado Pago e, se já saiu, marque em Reserva Online > Reembolsos. Tentar de novo não duplica a devolução.`);}
 async function guarded(id,fn){if(busy.has(id))throw fail('A devolução já está sendo processada. Aguarde alguns segundos.',409);busy.add(id);try{return await fn();}finally{busy.delete(id);}}
 // Clique da arena.
 async function start(t,e,id,account){
  const row=store.refunds.get(t.id,id);if(!row)throw fail('Solicitação não encontrada.',404);
  if(!['pendente','verificar'].includes(row.status))throw fail(row.status==='processando'?'A devolução já está em andamento.':'Esta solicitação já foi resolvida.',409);
  const pay=e.business.payments,target=pay.refundTarget(row.booking_id);
  if(!target)throw fail('Esta reserva não foi paga pelo Mercado Pago. Devolva por Pix ou dinheiro e marque como reembolsado.',409);
  if(!pay.refundReady())throw fail('Ative as credenciais do Mercado Pago da arena para devolver por aqui.',409);
  return guarded(id,async()=>{
   let base=row.base_refunded_cents,method=row.method;
   const resume=row.status==='verificar'&&row.refund_key;
   if(!resume){let info;try{info=await pay.refundCheck(target.paymentId);}catch{throw fail('Não foi possível consultar o Mercado Pago agora. Nada foi devolvido. Tente de novo em instantes.',502);}
    if(info.refundedCents+row.amount_cents>info.paymentCents)throw fail(`Este pagamento já tem ${money(info.refundedCents)} devolvidos no Mercado Pago e não comporta mais ${money(row.amount_cents)}. Confira no painel do Mercado Pago.`,409);
    base=info.refundedCents;method=info.method;}
   const locked=store.refunds.startMp(t.id,id,account.id,{paymentId:target.paymentId,baseRefundedCents:base,method});
   store.audit(account.id,'refund_mp_start',t.id);
   return settle(e,locked,{first:!resume});
  });
 }
 // A cada minuto: termina as devoluções que ficaram sem resposta.
 async function poll(){
  for(const row of store.refunds.processing()){
   if(busy.has(row.id))continue;
   try{const t=store.tenant(row.tenant_id);if(!t)continue;const e=await engine(t);busy.add(row.id);try{await settle(e,row);}finally{busy.delete(row.id);}}
   catch(error){console.error('Devolução Mercado Pago:',error.message);}
  }
 }
 return {start,poll};
}
