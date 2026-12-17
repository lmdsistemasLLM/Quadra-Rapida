// PixPDV (Pix dinâmico) para as reservas online de cada arena.
// Segurança: valor sempre calculado no servidor; o webhook é só um aviso e a confirmação vem da
// consulta /qrstatus com as credenciais da arena; cobrança e pagamento ficam no mesmo banco da arena
// (tabela invoices, provider='pixpdv'), com trava contra pagamento duplicado e pagamento de reserva cancelada.
import {createHmac,randomUUID,createHash} from 'node:crypto';

const failure=(message,status=400)=>Object.assign(new Error(message),{status});
const cents=value=>Math.round(Number(value)*100);
export const PIXPDV_URL={sandbox:'https://pixnopdv.com.br/api-h/v1',production:'https://pixnopdv.com.br/api/v1'};
const qrIdPattern=/^[A-Za-z0-9_-]{1,120}$/;

export function migratePix(db){
 const columns=new Set(db.prepare('PRAGMA table_info(invoices)').all().map(c=>c.name));
 if(!columns.has('provider'))db.exec("ALTER TABLE invoices ADD COLUMN provider TEXT NOT NULL DEFAULT 'mercadopago'");
 db.exec('CREATE TABLE IF NOT EXISTS pix_charges(invoice_id TEXT PRIMARY KEY REFERENCES invoices(id),qrcode_id TEXT NOT NULL UNIQUE,emv TEXT NOT NULL,image TEXT NOT NULL,created_at TEXT NOT NULL)');
}

// Assinatura exigida pela PixPDV: HMAC-SHA256 do corpo JSON (exatamente o texto enviado) com a SecretKey, em hexadecimal.
export const jsonHash=(secret,body)=>createHmac('sha256',secret).update(body).digest('hex');

export function createPixService({db,get,put,syncLedger,transaction,audit,config,fetchImpl=fetch,now=()=>Date.now(),onLatePayment=()=>{}}){
 migratePix(db);
 const cfg=()=>(typeof config==='function'?config():config)||{};
 const timestamp=()=>new Date(now()).toISOString();
 const businessDay=value=>new Date(value).toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
 const settings=()=>JSON.parse(db.prepare("SELECT data FROM settings WHERE key='financeiro'").get()?.data||'{}');
 const demo=()=>JSON.parse(db.prepare("SELECT data FROM settings WHERE key='demo'").get()?.data||'false')===true;
 const event=(invoiceId,paymentId,type,detail,id=randomUUID(),snapshot={})=>db.prepare('INSERT OR IGNORE INTO payment_events(id,invoice_id,payment_id,event_type,detail,created_at,snapshot) VALUES(?,?,?,?,?,?,?)').run(id,invoiceId,paymentId,type,detail,timestamp(),JSON.stringify(snapshot));
 const publicUrl=()=>{try{const url=new URL(cfg().publicUrl);return url.protocol==='https:'&&url.pathname==='/'&&!url.search?url.origin:null;}catch{return null;}};
 function status(){
  const c=cfg(),reasons=[];
  if(!c.cnpj&&!c.token){reasons.push('Cadastre as credenciais da PixPDV em Configurações de Pagamento.');}else if(!c.enabled)reasons.push('Ative a integração PixPDV.');
  if(c.cnpj!==undefined&&!/^[0-9A-Z]{14}$/.test(c.cnpj||''))reasons.push('Informe o CNPJ cadastrado na PixPDV.');
  if(c.cnpj&&!c.token)reasons.push('Informe o token da PixPDV.');
  if(c.cnpj&&!c.secretKey)reasons.push('Informe a SecretKey da PixPDV.');
  if(c.environment&&!PIXPDV_URL[c.environment])reasons.push('Ambiente PixPDV inválido.');
  if(!publicUrl())reasons.push('Configure o domínio público HTTPS da plataforma.');
  if(demo())reasons.push('Cobranças externas ficam bloqueadas no banco de demonstração.');
  const account=get('contas-bancarias',settings().accountId);if(!account||account.status!=='Ativo')reasons.push('Selecione a conta financeira em Configurações de Pagamento.');
  return {ready:reasons.length===0,reasons,environment:c.environment||'sandbox'};
 }
 async function api(path,{method='GET',body}={}){
  const c=cfg(),text=body===undefined?undefined:JSON.stringify(body);
  const headers={Authorization:'Basic '+Buffer.from(`${c.cnpj}:${c.token}`).toString('base64'),Accept:'application/json'};
  if(text!==undefined){headers['Content-Type']='application/json';headers['Json-Hash']=jsonHash(c.secretKey,text);}
  let response;try{response=await fetchImpl(PIXPDV_URL[c.environment||'sandbox']+path,{method,headers,body:text,redirect:'error',signal:AbortSignal.timeout(20000)});}
  catch{throw failure('Não foi possível falar com a PixPDV agora. Tente novamente em instantes.',502);}
  let data=null;try{data=await response.json();}catch{}
  if(!response.ok)throw Object.assign(failure(response.status===401||response.status===403?`A PixPDV recusou as credenciais (HTTP ${response.status}). Confira CNPJ, token e SecretKey.`:`A PixPDV recusou a solicitação (HTTP ${response.status}).`,502),{providerStatus:response.status});
  return data?.data??data??{};
 }
 const invoiceRow=(module,id)=>db.prepare('SELECT * FROM invoices WHERE source_module=? AND source_id=?').get(module,id);
 const chargeOf=invoiceId=>db.prepare('SELECT * FROM pix_charges WHERE invoice_id=?').get(invoiceId);
 const view=row=>{const charge=chargeOf(row.id);return {id:row.id,provider:'pixpdv',status:row.status,amountCents:row.amount_cents,expiresAt:row.expires_at,emv:charge?.emv||'',image:charge?.image||'',url:row.checkout_url||''};};
 const active=new Map();
 // Gera (ou devolve o já gerado) Pix de uma reserva. Uma cobrança por reserva.
 async function createCharge(bookingId,actor,{expiresAt,module='agenda'}={}){
  if(!['agenda','cotas-reserva'].includes(module))throw failure('Cobrança Pix inválida.');const lock=module+':'+bookingId;
  const ready=status();if(!ready.ready)throw failure(ready.reasons.join(' '),409);
  if(active.has(lock))return active.get(lock);
  const task=(async()=>{
   const existing=invoiceRow(module,bookingId);
   if(existing){
    if(existing.provider!=='pixpdv')throw failure('Esta reserva já tem cobrança em outro meio de pagamento.',409);
    if(existing.status==='pending'&&Date.parse(existing.expires_at)>now())return view(existing);
    throw failure(existing.status==='paid'?'Esta reserva já está paga.':'O Pix desta reserva expirou. Fale com a arena.',409);
   }
   const booking=get(module,bookingId);if(!booking||booking.status!=='Pendente')throw failure('Somente reservas pendentes podem gerar Pix.',409);
   if(module==='agenda'&&booking.split)throw failure('O valor desta reserva foi dividido: cada jogador paga a sua parte.',409);
   if(module==='cotas-reserva'&&['Cancelado','Estornado'].includes(get('agenda',booking.bookingId)?.status))throw failure('A reserva foi cancelada.',409);
   const amount=cents(booking.value);if(!Number.isSafeInteger(amount)||amount<=0||amount>100000000)throw failure('Valor da reserva inválido.');
   const wanted=Date.parse(expiresAt||''),limit=Number.isFinite(wanted)?Math.min(Math.max(wanted,now()+5*60000),now()+24*3600000):now()+30*60000;
   const minutes=Math.max(5,Math.ceil((limit-now())/60000)),due=new Date(now()+minutes*60000).toISOString();
   const c=cfg(),invoiceId=randomUUID(),createdAt=timestamp(),description=(module==='cotas-reserva'?booking.name||'Parte da reserva':'Reserva de quadra · '+(booking.date||'')).slice(0,180);
   transaction(()=>{db.prepare('INSERT INTO invoices(id,source_module,source_id,billing_module,billing_id,description,amount_cents,currency,account_id,environment,merchant_id,status,preference_id,checkout_url,idempotency_key,created_at,updated_at,expires_at,created_by,provider) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(invoiceId,module,bookingId,module,bookingId,description,amount,'BRL',settings().accountId,c.environment==='production'?'production':'test',c.cnpj,'creating',null,null,randomUUID(),createdAt,createdAt,due,actor,'pixpdv');});
   try{
    const data=await api('/qrdinamico',{method:'POST',body:{valor:Number((amount/100).toFixed(2)),minutos:minutes,mensagem:description.slice(0,200),imagem:true}});
    const qrId=String(data.qrcodeId??data.qrcodeid??'');if(!qrIdPattern.test(qrId)||typeof data.qrcode!=='string'||!data.qrcode.startsWith('000201'))throw failure('Resposta inválida da PixPDV.',502);
    const image=typeof data.qrcodeBase64==='string'&&/^[A-Za-z0-9+/=\s]+$/.test(data.qrcodeBase64.replace(/^data:image\/png;base64,/,''))?'data:image/png;base64,'+data.qrcodeBase64.replace(/^data:image\/png;base64,/,'').replace(/\s/g,''):'';
    let url=null;try{const u=new URL(data.url);if(u.protocol==='https:'&&/(^|\.)pixnopdv\.com\.br$/.test(u.hostname))url=u.href;}catch{}
    transaction(()=>{db.prepare("UPDATE invoices SET status='pending',preference_id=?,checkout_url=?,updated_at=? WHERE id=?").run(qrId,url,timestamp(),invoiceId);db.prepare('INSERT INTO pix_charges VALUES(?,?,?,?,?)').run(invoiceId,qrId,data.qrcode.slice(0,1000),image.slice(0,200000),timestamp());event(invoiceId,null,'pix_created','Pix gerado na PixPDV; pagamento ainda não confirmado.');audit(actor,'pix','invoices',invoiceId);});
   }catch(error){db.prepare("UPDATE invoices SET status='review',updated_at=? WHERE id=?").run(timestamp(),invoiceId);event(invoiceId,null,'pix_uncertain','Falha ou resposta inválida ao gerar o Pix; revisar antes de nova cobrança.');throw error;}
   return view(db.prepare('SELECT * FROM invoices WHERE id=?').get(invoiceId));
  })();active.set(lock,task);try{return await task;}finally{active.delete(lock);}
 }
 // Confirma pela API (/qrstatus). Nunca confia no conteúdo do webhook.
 async function reconcile(invoiceId,actor='pixpdv'){
  let invoice=db.prepare("SELECT * FROM invoices WHERE id=? AND provider='pixpdv'").get(invoiceId);if(!invoice)throw failure('Cobrança Pix não encontrada.',404);
  if(!invoice.preference_id)return view(invoice);
  const data=await api('/qrstatus?qrcodeid='+encodeURIComponent(invoice.preference_id));
    // Valor conferido pelo que o pagador pagou (sender.valor); sem ele, pelo valor da cobrança.
  const state=String(data.status||'').toUpperCase(),paidCents=cents(data.sender?.valor??data.valor),e2e=String(data.endToEndId||data.e2eId||data.endtoendid||'').slice(0,64);
  return transaction(()=>{
   invoice=db.prepare('SELECT * FROM invoices WHERE id=?').get(invoice.id);
   if(state==='APPROVED'){
    if(['paid','review'].includes(invoice.status))return view(invoice);
    if(paidCents!==invoice.amount_cents){db.prepare("UPDATE invoices SET status='review',updated_at=? WHERE id=?").run(timestamp(),invoice.id);event(invoice.id,e2e,'pix_amount_mismatch','Valor pago diferente da cobrança. Revisão manual necessária.',undefined,{paidCents,amountCents:invoice.amount_cents});return view(db.prepare('SELECT * FROM invoices WHERE id=?').get(invoice.id));}
    const paymentId='pix:'+invoice.preference_id,booking=get(invoice.source_module,invoice.source_id),approvedAt=timestamp(),parentCancelled=invoice.source_module==='cotas-reserva'&&['Cancelado','Estornado'].includes(get('agenda',booking?.bookingId)?.status);
    db.prepare('INSERT INTO provider_payments VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at').run(paymentId,invoice.id,'approved',invoice.amount_cents,0,null,'pix',approvedAt,approvedAt,approvedAt);
    if(!booking||booking.status==='Cancelado'||parentCancelled){
     db.prepare("UPDATE invoices SET status='review',updated_at=? WHERE id=?").run(timestamp(),invoice.id);event(invoice.id,paymentId,'cancelled_origin_payment','Pix pago depois que a reserva foi cancelada ou liberada. O valor deve ser devolvido.');
     onLatePayment({bookingId:invoice.source_id,amountCents:invoice.amount_cents,provider:'pixpdv'});return view(db.prepare('SELECT * FROM invoices WHERE id=?').get(invoice.id));
    }
    const received={...booking,status:'Recebido'};put(invoice.source_module,booking.id,received);syncLedger(invoice.source_module,booking.id,received);
    const ledger=get('lancamentos','recebimento-'+booking.id);if(ledger)put('lancamentos',ledger.id,{...ledger,accountId:invoice.account_id,paymentId:e2e||paymentId,paymentProvider:'pixpdv',date:businessDay(approvedAt)});
    db.prepare("UPDATE invoices SET status='paid',updated_at=? WHERE id=?").run(timestamp(),invoice.id);
    event(invoice.id,paymentId,'payment_approved','Pix confirmado pela consulta à PixPDV.',createHash('sha256').update('pix-approved:'+invoice.id).digest('hex'),{amountCents:invoice.amount_cents,endToEndId:e2e});audit(actor,'reconcile','invoices',invoice.id);
   }else if(['EXPIRED','TIMEOUT','CANCELED','CANCELLED'].includes(state)&&invoice.status==='pending'){db.prepare("UPDATE invoices SET status='expired',updated_at=? WHERE id=?").run(timestamp(),invoice.id);event(invoice.id,null,'pix_expired','Pix expirou sem pagamento.');}
   else if(state==='REFUNDED'&&['paid','review'].includes(invoice.status)){db.prepare("UPDATE invoices SET status='refunded',updated_at=? WHERE id=?").run(timestamp(),invoice.id);event(invoice.id,null,'pix_refunded','Pix devolvido na PixPDV.');}
   return view(db.prepare('SELECT * FROM invoices WHERE id=?').get(invoice.id));
  });
 }
 // Aviso da PixPDV: só identifica a cobrança; o estado vem do reconcile.
 // O formato do aviso não é documentado (a spec diz "mesmo formato do /qrstatus", que não traz o qrcodeId):
 // se o identificador bater com uma cobrança, consulta só ela; senão consulta as cobranças abertas da arena.
 async function webhook(input){
  const body=input?.data&&typeof input.data==='object'?input.data:input||{};
  const ids=[body.qrcodeId,body.qrcodeid,body.identificadorId,body.txId].map(v=>String(v??'')).filter(v=>qrIdPattern.test(v));
  const found=ids.map(id=>db.prepare("SELECT id FROM invoices WHERE provider='pixpdv' AND preference_id=?").get(id)).find(Boolean);
  const targets=found?[found.id]:pending().slice(0,20);
  const work=Promise.allSettled(targets.map(id=>reconcile(id,'pixpdv-webhook')));
  // Responde rápido: o que não terminar em 5 s continua em segundo plano (e a consulta de cada minuto cobre o resto).
  await Promise.race([work,new Promise(resolve=>setTimeout(resolve,5000).unref?.())]);return {ok:true};
 }
 const forBooking=bookingId=>{const row=invoiceRow('agenda',bookingId)||invoiceRow('cotas-reserva',bookingId);return row&&row.provider==='pixpdv'?view(row):null;};
 // Cobranças abertas para consultar periodicamente (caso o aviso não chegue).
 const pending=()=>db.prepare("SELECT id FROM invoices WHERE provider='pixpdv' AND status='pending' AND created_at>?").all(new Date(now()-26*3600000).toISOString()).map(r=>r.id);
 // 409 = endereço já cadastrado na PixPDV: nada a fazer.
 async function registerWebhook(url){try{await api('/webhook/recebimento',{method:'POST',body:{url}});}catch(error){if(error.providerStatus===409)return {ok:true,already:true};throw error;}return {ok:true};}
 // Valida as credenciais com uma consulta simples e sem parâmetros (/saldo). Não devolve o saldo para a tela.
 async function verify(){await api('/saldo');return {ok:true};}
 // Devolução (/qrrefund): só valor integral. Nunca é reenviada sozinha; em dúvida, consulta o /qrstatus.
 const refundReady=()=>{const c=cfg();return !!c.enabled&&!!c.cnpj&&!!c.token&&!!c.secretKey&&!!PIXPDV_URL[c.environment||'sandbox']&&!demo();};
 const refundTarget=bookingId=>{
  const invoice=invoiceRow('agenda',String(bookingId))||invoiceRow('cotas-reserva',String(bookingId));if(!invoice||invoice.provider!=='pixpdv'||!invoice.preference_id)return null;
  const paid=db.prepare("SELECT * FROM provider_payments WHERE invoice_id=? AND status='approved'").get(invoice.id);
  return paid?{invoiceId:invoice.id,paymentId:invoice.preference_id,amountCents:invoice.amount_cents}:null;
 };
 async function refundCheck(qrId){
  if(!qrIdPattern.test(String(qrId)))throw failure('Identificador do Pix inválido.');
  if(!refundReady())throw failure('A integração PixPDV da arena não está ativa.',409);
  const data=await api('/qrstatus?qrcodeid='+encodeURIComponent(qrId));
  const state=String(data.status||'').toUpperCase();
  return {state,refunded:state==='REFUNDED',approved:state==='APPROVED'};
 }
 async function requestRefund(qrId){
  if(!qrIdPattern.test(String(qrId)))throw failure('Identificador do Pix inválido.');
  if(!refundReady())throw failure('A integração PixPDV da arena não está ativa.',409);
  try{const data=await api('/qrrefund',{method:'POST',body:{qrcodeId:String(qrId)}});return {outcome:'sent',refundId:String(data.refundId??data.refundid??'').slice(0,120)};}
  catch(error){
   if(error.providerStatus&&error.providerStatus<500&&error.providerStatus!==429)return {outcome:'rejected',message:`A PixPDV não aceitou a devolução (HTTP ${error.providerStatus}). Confira o saldo da conta PixPDV ou devolva por Pix e marque como feito.`};
   return {outcome:'unknown',message:'Sem resposta da PixPDV.'};
  }
 }
 return {status,createCharge,reconcile,webhook,forBooking,pending,registerWebhook,verify,refundReady,refundTarget,refundCheck,requestRefund};
}
