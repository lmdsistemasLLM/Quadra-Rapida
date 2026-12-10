// Devolução online com um clique da arena: Mercado Pago (valor parcial ou integral) ou PixPDV (só integral).
// Regras: a arena confirma; cada solicitação tem uma chave única reaproveitada em toda nova tentativa (o Mercado Pago não duplica);
// a devolução só é dada como feita depois de consultada na API; se a comunicação cair, a consulta a cada minuto termina o trabalho.
// PixPDV não tem chave de idempotência: a devolução nunca é reenviada sozinha, só consultada no /qrstatus.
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
 // PixPDV: devolução integral do Pix para a conta de origem.
 function donePix(e,id,refundId){
  const row=store.refunds.get(e.tenantId,id)||{};const ref=refundId||row.provider_refund_id||'';
  const finished=store.refunds.mpDone(id,{providerRefundId:ref,method:'Pix',note:`Devolvido pela PixPDV${ref?' (devolução nº '+ref+')':''} para o Pix de origem`});
  if(finished){expense(e,finished);store.audit(finished.requested_by||'pixpdv','refund_pix_done',finished.tenant_id);const target=e.business.pix.refundTarget(finished.booking_id);if(target)void e.business.pix.reconcile(target.invoiceId,'pixpdv-devolucao').catch(()=>{});}
  return finished||store.refunds.get(row.tenant_id,id);
 }
 async function settlePix(e,row,{send=false}={}){
  const pix=e.business.pix,check=async()=>{try{return await pix.refundCheck(row.payment_id);}catch{return null;}};
  if(!send){// Verificação de cada minuto: só consulta, nunca reenvia.
   const info=await check();if(info?.refunded)return donePix(e,row.id);
   if(now()-Date.parse(row.processing_since)>GIVE_UP_MS)return giveUp(row);
   return wait(row,info?'Aguardando a PixPDV confirmar a devolução.':'Não foi possível consultar a PixPDV.');
  }
  const sent=await pix.requestRefund(row.payment_id);
  if(sent.outcome==='sent'){store.refunds.mpSent(row.id,sent.refundId);const info=await check();if(info?.refunded)return donePix(e,row.id,sent.refundId);return store.refunds.mpWait(row.id,'Devolução enviada, aguardando a PixPDV confirmar.',{count:false});}
  const info=await check();if(info?.refunded)return donePix(e,row.id);
  if(sent.outcome==='rejected'){const back=store.refunds.mpRejected(row.id,sent.message);store.audit(row.requested_by||'pixpdv','refund_pix_rejected',row.tenant_id);return back;}
  return wait(row,sent.message);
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
 // Por onde a arena pode devolver com um clique (para mostrar o botão certo).
 function option(t,e,row){
  if(t.is_demo)return null;const pay=e.business.payments,pix=e.business.pix;
  if(pay.refundTarget(row.booking_id))return pay.refundReady()?{channel:'mercadopago',label:'Mercado Pago'}:null;
  const target=pix.refundTarget(row.booking_id);
  return target&&pix.refundReady()&&row.amount_cents===target.amountCents?{channel:'pixpdv',label:'PixPDV'}:null;
 }
 // Clique da arena.
 async function start(t,e,id,account){
  const row=store.refunds.get(t.id,id);if(!row)throw fail('Solicitação não encontrada.',404);
  if(!['pendente','verificar'].includes(row.status))throw fail(row.status==='processando'?'A devolução já está em andamento.':'Esta solicitação já foi resolvida.',409);
  const pay=e.business.payments,target=pay.refundTarget(row.booking_id);
  if(!target)return startPix(t,e,row,account);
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
 async function startPix(t,e,row,account){
  const pix=e.business.pix,target=pix.refundTarget(row.booking_id);
  if(!target)throw fail('Esta reserva não foi paga online. Devolva por Pix ou dinheiro e marque como reembolsado.',409);
  if(row.amount_cents!==target.amountCents)throw fail('A PixPDV só devolve o valor integral do Pix. Para reembolso parcial, devolva por Pix e marque como feito.',409);
  if(!pix.refundReady())throw fail('Ative as credenciais da PixPDV da arena para devolver por aqui.',409);
  return guarded(row.id,async()=>{
   let info;try{info=await pix.refundCheck(target.paymentId);}catch{throw fail('Não foi possível consultar a PixPDV agora. Nada foi devolvido. Tente de novo em instantes.',502);}
   if(!info.refunded&&!info.approved)throw fail(`Na PixPDV este Pix está com a situação ${info.state||'desconhecida'}; não dá para devolver por aqui.`,409);
   const locked=store.refunds.startMp(t.id,row.id,account.id,{paymentId:target.paymentId,baseRefundedCents:0,method:'Pix',channel:'pixpdv'});
   store.audit(account.id,'refund_pix_start',t.id);
   if(info.refunded)return donePix({...e,tenantId:t.id},locked.id);// Já devolvido (ex.: pelo painel da PixPDV).
   return settlePix({...e,tenantId:t.id},locked,{send:true});
  });
 }
 // A cada minuto: termina as devoluções que ficaram sem resposta.
 async function poll(){
  for(const row of store.refunds.processing()){
   if(busy.has(row.id))continue;
   try{const t=store.tenant(row.tenant_id);if(!t)continue;const e=await engine(t);busy.add(row.id);try{if(row.channel==='pixpdv')await settlePix({...e,tenantId:t.id},row);else await settle(e,row);}finally{busy.delete(row.id);}}
   catch(error){console.error('Devolução Mercado Pago:',error.message);}
  }
 }
 return {start,poll,option};
}
