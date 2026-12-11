import {documentoValido,formatarDocumento,normalizarDocumento} from './document.mjs';
import {randomUUID} from 'node:crypto';
import {openingHours} from './modules.mjs';
import {fail} from './platform-security.mjs';
import {cancellationFor} from './portal-policy.mjs';
const dayNames=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
const minutes=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
const clock=value=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
const dayValid=value=>{try{return /^\d{4}-\d{2}-\d{2}$/.test(value)&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}catch{return false;}};
export function createPublicBooking({store,engine,tenant,onlinePayments=true}){
 const b=engine.business;
 // Recebedor escolhido pela arena: Mercado Pago (Pix e cartão) ou PixPDV (Pix).
 const provider=()=>store.portal(tenant).payment.provider==='pixpdv'?'pixpdv':'mercadopago';
 const paymentReady=()=>!onlinePayments?false:provider()==='pixpdv'?!!b.pix?.status().ready:b.payments.status().ready;
 const GRACE=2*60*1000,holdOf=id=>store.db.prepare('SELECT * FROM booking_holds WHERE tenant_id=? AND booking_id=?').get(tenant.id,id);
 const invoiceOf=id=>b.payments.list().find(x=>x.sourceModule==='agenda'&&x.sourceId===id);
 // "Pagar agora": reserva sem pagamento dentro do prazo volta a ficar livre. Pagamento em andamento segura o horário.
 function releaseExpired(now=Date.now()){
  const due=store.db.prepare("SELECT * FROM booking_holds WHERE tenant_id=? AND mode='online' AND released_at IS NULL AND hold_until<?").all(tenant.id,new Date(now-GRACE).toISOString());
  const done=id=>store.db.prepare('UPDATE booking_holds SET released_at=? WHERE tenant_id=? AND booking_id=?').run(new Date(now).toISOString(),tenant.id,id);
  let released=0;
  for(const hold of due){
   const booking=b.get('agenda',hold.booking_id);if(!booking||booking.status!=='Pendente'){done(hold.booking_id);continue;}
   const invoice=invoiceOf(booking.id);if(invoice?.payments.length)continue;
   if(invoice&&Date.parse(invoice.expiresAt)+GRACE>now&&invoice.status!=='review')continue;
   const updated={...booking,status:'Cancelado',notes:`${booking.notes||''} · Liberada automaticamente: pagamento não feito no prazo`.slice(0,1000)};delete updated.id;delete updated.createdAt;
   b.transaction(()=>{if(b.payments.protectedRecord('agenda',booking.id))b.put('agenda',booking.id,updated);else b.saveRecord('agenda',updated,booking.id);b.audit?.('sistema','hold_expired','agenda',booking.id);});
   done(booking.id);released++;
   const court=b.get('quadras',booking.courtId)?.name||'Quadra';
   store.db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run('expired-'+booking.id,tenant.id,'','Reserva liberada sem pagamento',`${court} · ${booking.date} · ${booking.start}–${booking.end}`,store.now());
  }
  return released;
 }
 function availability(date){
  releaseExpired();const config=store.portal(tenant),limit=config.daysAhead||90;
  if(!dayValid(date)||date<today()||Date.parse(date+'T12:00:00Z')>Date.parse(today()+'T12:00:00Z')+limit*86400000)throw fail(`Escolha uma data entre hoje e os próximos ${limit} dias.`);
  const hours=openingHours(b.rows('horarios'),date),weekday=dayNames[new Date(date+'T12:00:00Z').getUTCDay()];
  if(hours.closed)return [];
  const current=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
  const bookings=b.rows('agenda').filter(x=>x.date===date&&x.status!=='Cancelado'),blocks=b.rows('bloqueios-quadras');
  return b.rows('quadras').filter(c=>c.status==='Ativo'&&c.online==='Sim').map(court=>{
   const linked=new Set([court.id]);for(const block of blocks){if(block.primaryCourtId===court.id)linked.add(block.secondaryCourtId);if(block.secondaryCourtId===court.id)linked.add(block.primaryCourtId);}
   const rates=b.rows('tarifas').filter(rate=>rate.status==='Ativo'&&rate.courtId===court.id&&rate.kind==='Avulsa'&&(!rate.modality||rate.modality==='Avulsa')&&(!rate.days?.length||rate.days.includes(weekday))&&(!rate.duration||rate.duration==='Todas'||{'30 minutos':30,'1 hora':60,'1h30':90,'2 horas':120}[rate.duration]===config.duration));
   const length=config.duration||60,step=length%60===0?60:30,first=step===60?Math.ceil(minutes(hours.start)/60)*60:minutes(hours.start);
   const slots=[];for(let start=first;start+length<=minutes(hours.end);start+=step){const end=start+(config.duration||60);if(date===today()&&start<=minutes(current))continue;if(bookings.some(row=>linked.has(row.courtId)&&start<minutes(row.end)&&end>minutes(row.start)))continue;const rate=rates.filter(row=>start>=minutes(row.start)&&end<=minutes(row.end)&&Number(row.value)>0).sort((a,b)=>a.id.localeCompare(b.id))[0];if(rate)slots.push({start:clock(start),end:clock(end),tariffId:rate.id,amountCents:Math.round(rate.value*(end-start)/60*100)});}
   return {id:court.id,photos:b.photos?.list('quadras',court.id)||[],name:court.name,sport:court.sport,covered:court.covered,notes:court.notes||'',showNotes:court.showNotes==='Sim',notesTitle:court.notesTitle||'Observações',notesRequired:court.notesRequired==='Sim',linked:[...linked],slots};
  });
 }
 // Cliente da arena vinculado à conta do jogador; criado com os dados de contato informados no cadastro.
 const customerFields=account=>{const p=store.customerProfile(tenant.id,account.id);return {name:account.name,email:account.email,kind:p.document?.length===14?'Pessoa jurídica':'Pessoa física',...(documentoValido(p.document)?{document:formatarDocumento(p.document)}:{}),phone:p.phone||'',birth:p.birth||'',zip:p.zip||'',address:[p.address,p.complement].filter(Boolean).join(' · '),number:p.number||'',district:p.district||'',city:p.city||'',state:p.state||''};};
 // Primeira reserva: procura o cliente que a arena já tem (cadastrado à mão ou importado) pelo CPF/CNPJ e depois pelo e-mail,
 // para não duplicar. Só usa um cadastro que ainda não esteja ligado a outro jogador; completa apenas campos vazios.
 function existingCustomer(account){
  const fields=customerFields(account),doc=fields.document?normalizarDocumento(fields.document):'',mail=String(account.email||'').toLowerCase();
  const taken=new Set(store.db.prepare('SELECT local_id FROM customer_links WHERE tenant_id=?').all(tenant.id).map(x=>x.local_id));
  const free=b.rows('clientes').filter(c=>!taken.has(c.id)&&!String(c.id).startsWith('portal-'));
  return (doc&&free.find(c=>c.document&&normalizarDocumento(c.document)===doc))||(mail&&free.find(c=>String(c.email||'').toLowerCase()===mail))||null;
 }
 function linkCustomer(account){
  let localId='portal-'+account.id;
  if(!b.get('clientes',localId)){
   const found=existingCustomer(account);
   if(found){localId=found.id;const fields=customerFields(account),missing=Object.fromEntries(Object.entries(fields).filter(([k,v])=>k!=='kind'&&v&&!String(found[k]??'').trim()));if(Object.keys(missing).length)b.saveRecord('clientes',{...found,...missing},found.id);}
   else b.saveRecord('clientes',{...customerFields(account),status:'Ativo'},localId);
  }
  store.db.prepare('INSERT OR IGNORE INTO customer_links VALUES(?,?,?)').run(tenant.id,account.id,localId);return {local_id:localId};
 }
 const profile=account=>({name:account.name,email:account.email,...store.customerProfile(tenant.id,account.id)});
 function saveProfile(account,input){
  store.saveCustomerProfile(tenant.id,account.id,input);
  const link=store.db.prepare('SELECT local_id FROM customer_links WHERE tenant_id=? AND account_id=?').get(tenant.id,account.id);
  if(link&&b.get('clientes',link.local_id)){const {name,email,...fields}=customerFields(account);b.saveRecord('clientes',fields,link.local_id);}else linkCustomer(account);
  return profile(account);
 }
 // Materiais que a arena aluga pela página (ativos, com valor e marcados para a reserva online).
 const rentals=()=>b.rows('materiais').filter(x=>x.status!=='Inativo'&&x.online!=='Não'&&Number(x.value)>0).map(x=>({id:x.id,photos:b.photos?.list('materiais',x.id)||[],name:x.name,valueCents:Math.round(Number(x.value)*100),stock:Number(x.quantity)||0})).sort((a,c)=>a.name.localeCompare(c.name));
 const ownBookings=account=>{releaseExpired();const policy=store.portal(tenant).cancel;return store.db.prepare('SELECT booking_id FROM public_bookings WHERE tenant_id=? AND account_id=? ORDER BY created_at DESC').all(tenant.id,account.id).map(row=>{
  const booking=b.get('agenda',row.booking_id);if(!booking)return null;const invoice=invoiceOf(booking.id),hold=holdOf(booking.id),refund=store.refunds.forBooking(booking.id),cancelled=booking.status==='Cancelado';
  return {id:booking.id,materials:(booking.materials||[]).map(x=>({name:x.name,quantity:x.quantity})),court:b.get('quadras',booking.courtId)?.name,date:booking.date,start:booking.start,end:booking.end,value:booking.value,status:booking.status,payment:hold?{mode:hold.mode,released:!!hold.released_at&&booking.status==='Cancelado',payUntil:hold.mode==='online'&&!hold.released_at&&booking.status==='Pendente'?hold.hold_until:null}:null,
   cancellation:cancellationFor(policy,booking),refund:refund?{status:refund.status,amountCents:refund.amount_cents,percent:refund.percent}:null,
   invoice:invoice?{id:invoice.id,provider:invoice.provider,status:invoice.status,checkoutUrl:invoice.provider==='mercadopago'&&!cancelled&&invoice.status==='pending'&&Date.parse(invoice.expiresAt)>Date.now()?invoice.checkoutUrl:null,payments:invoice.payments.map(p=>({id:p.id,status:p.status,method:p.method}))}:null};
 }).filter(Boolean);};
 // Aceita um horário (date/courtId/start/tariffId) ou vários em "items". Todos são gravados juntos ou nenhum é.
 function reserve(account,input){
  const key=input.idempotencyKey||'';if(!/^[a-f0-9-]{16,80}$/.test(key))throw fail('Atualize a página e tente novamente.');
  // CPF/CNPJ identifica o jogador na arena (encontra o cadastro que a arena já tinha e evita duplicar).
  if(!documentoValido(store.customerProfile(tenant.id,account.id).document))throw fail('Informe seu CPF ou CNPJ em "Meu cadastro" para reservar. É com ele que a arena encontra o seu cadastro.',400);
  const many=Array.isArray(input.items),items=many?input.items:[{date:input.date,courtId:input.courtId,start:input.start,tariffId:input.tariffId}],config=store.portal(tenant);
  if(!items.length||items.length>(config.maxSlots||1))throw fail(`Selecione de 1 a ${config.maxSlots||1} horários por reserva.`);
  const keyOf=i=>many?key+'#'+i:key,idOf=i=>'portal-'+account.id+'-'+key+(many?'-'+i:'');
  const answer=()=>{const own=ownBookings(account),list=items.map((_,i)=>own.find(x=>x.id===idOf(i))).filter(Boolean);return many?list:list[0];};
  if(store.db.prepare('SELECT 1 FROM public_bookings WHERE tenant_id=? AND account_id=? AND idempotency_key=?').get(tenant.id,account.id,keyOf(0)))return answer();
  if(b.get('agenda',idOf(0))){items.forEach((_,i)=>{if(b.get('agenda',idOf(i)))store.db.prepare('INSERT OR IGNORE INTO public_bookings VALUES(?,?,?,?,?)').run(tenant.id,account.id,idOf(i),keyOf(i),store.now());});return answer();}
  const byDate=new Map(),chosen=items.map((item,i)=>{
   if(!item||typeof item!=='object')throw fail('Horário inválido.');
   if(!byDate.has(item.date))byDate.set(item.date,availability(item.date));
   const court=byDate.get(item.date).find(x=>x.id===item.courtId),slot=court?.slots.find(x=>x.start===item.start&&x.tariffId===item.tariffId);
   if(!slot)throw fail(`O horário ${item.start||''} não está mais disponível. Atualize a agenda.`,409);
   return {i,date:item.date,court,slot};
  });
  for(const a of chosen)for(const c of chosen)if(a.i<c.i&&a.date===c.date&&a.court.linked.includes(c.court.id)&&minutes(a.slot.start)<minutes(c.slot.end)&&minutes(c.slot.start)<minutes(a.slot.end))throw fail('Dois horários escolhidos se sobrepõem na mesma quadra.',409);
  const notes=typeof input.notes==='string'?input.notes.trim().slice(0,1000):'';if(chosen.some(x=>x.court.showNotes&&x.court.notesRequired)&&!notes)throw fail('Preencha as observações exigidas pela quadra.');
  const offered=new Set(rentals().map(x=>x.id)),materials=Array.isArray(input.materials)?input.materials.filter(x=>Number(x?.quantity)>0):[];
  if(materials.length>20||materials.some(x=>!offered.has(x?.materialId)))throw fail('Material indisponível para aluguel online.');
  // Link and reservation are durable in the business database; a recovery lookup prevents an orphan on an interrupted master write.
  // Forma de pagamento: definida pela arena ou escolhida pelo jogador. Sem Mercado Pago pronto, vira pagamento na arena.
  const ready=paymentReady(),pay=config.payment;let mode=pay.mode==='escolha'?(input.payment==='local'?'local':'online'):pay.mode;if(mode==='online'&&!ready)mode='local';
  const holdUntil=mode==='online'?new Date(Date.now()+pay.holdMinutes*60000).toISOString():null;
  const payNote=mode==='online'?' · Pagamento online pendente':' · Pagamento na arena';
  let link=store.db.prepare('SELECT local_id FROM customer_links WHERE tenant_id=? AND account_id=?').get(tenant.id,account.id);
  if(!link)link=linkCustomer(account);
  b.transaction(()=>{for(const x of chosen)if(!b.get('agenda',idOf(x.i)))b.saveRecord('agenda',{courtId:x.court.id,customerId:link.local_id,date:x.date,start:x.slot.start,end:x.slot.end,tariffId:x.slot.tariffId,kind:'Avulsa',status:'Pendente',materials:x.i===0?materials:[],notes:(notes?'Reserva online · '+notes:'Reserva online')+payNote+(many?` · ${x.i+1}/${chosen.length}`:'')},idOf(x.i));});
  for(const x of chosen)store.db.prepare('INSERT OR IGNORE INTO booking_holds(tenant_id,booking_id,mode,hold_until) VALUES(?,?,?,?)').run(tenant.id,idOf(x.i),mode,holdUntil);
  for(const x of chosen){store.db.prepare('INSERT OR IGNORE INTO public_bookings VALUES(?,?,?,?,?)').run(tenant.id,account.id,idOf(x.i),keyOf(x.i),store.now());store.db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run('booking-'+idOf(x.i),tenant.id,'','Nova reserva online',x.court.name+' · '+x.date+' · '+x.slot.start+'–'+x.slot.end,store.now());}
  return answer();
 }
 function owned(account,id){const booking=ownBookings(account).find(x=>x.id===id);if(!booking)throw fail('Reserva não encontrada.',404);return booking;}
 // Cancela pela política da arena. Valor pago a devolver vira solicitação de reembolso para o dono resolver.
 function cancel(account,id,input={}){
  owned(account,id);const booking=b.get('agenda',id),policy=store.portal(tenant).cancel,rule=cancellationFor(policy,booking);
  if(!rule.allowed)throw fail(rule.reason,409);
  const reason=typeof input.reason==='string'?input.reason.trim().slice(0,300):'',stamp=new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
  const updated={...booking,status:'Cancelado',notes:`${booking.notes||''} · Cancelada pelo cliente em ${stamp}${reason?' · '+reason:''}`.slice(0,1000)};delete updated.id;delete updated.createdAt;
  // Reserva recebida ou com cobrança online: a receita continua registrada; só a situação muda (o reembolso é tratado à parte).
  b.transaction(()=>{if(booking.status==='Recebido'||b.payments.protectedRecord('agenda',id))b.put('agenda',id,updated);else b.saveRecord('agenda',updated,id);b.audit?.(account.id,'customer_cancel','agenda',id);});
  if(rule.paid&&rule.refundCents>0&&!store.refunds.forBooking(id))store.refunds.create({tenantId:tenant.id,bookingId:id,accountId:account.id,amountCents:rule.refundCents,paidCents:rule.paidCents,percent:rule.percent,reason});
  const court=b.get('quadras',booking.courtId)?.name||'Quadra',refundText=rule.paid?(rule.refundCents?` · reembolso de ${(rule.refundCents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})} a fazer`:' · sem reembolso pela política'):'';
  store.db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run('cancel-'+id,tenant.id,'','Reserva cancelada pelo cliente',`${court} · ${booking.date} · ${booking.start}–${booking.end}${refundText}`,store.now());
  return owned(account,id);
 }
 async function checkout(account,id){const booking=owned(account,id);if(booking.status==='Cancelado')throw fail(booking.payment?.released?'O prazo para pagar esta reserva terminou e o horário foi liberado. Escolha o horário novamente.':'A reserva está cancelada.',409);
  const hold=holdOf(id),online=hold?.mode==='online'&&!hold.released_at;
  if(online&&Date.parse(hold.hold_until)<=Date.now())throw fail('O prazo para pagar esta reserva terminou. Escolha o horário novamente.',409);
  if(provider()==='pixpdv')return b.pix.createCharge(id,account.id,online?{expiresAt:hold.hold_until}:{});
  return b.payments.createCheckout('agenda',id,account.id,online?{expiresAt:hold.hold_until}:{});}
 // Consulta o Pix desta reserva na PixPDV (botão "Já paguei" e atualização automática da tela).
 async function pixStatus(account,id){owned(account,id);const charge=b.pix.forBooking(id);if(!charge)throw fail('Esta reserva não tem Pix gerado.',409);if(charge.status==='pending')await b.pix.reconcile(charge.id,account.id);return {booking:ownBookings(account).find(x=>x.id===id),pix:b.pix.forBooking(id)};}
 async function reconcile(account,id,paymentId){const booking=owned(account,id);if(!/^\d{1,30}$/.test(String(paymentId||'')))throw fail('Pagamento inválido.');const invoice=b.payments.list().find(x=>x.sourceModule==='agenda'&&x.sourceId===id);if(!invoice)throw fail('A reserva não possui cobrança online.',409);
  // Do not let a public customer query arbitrary payments. Stored IDs or a payment whose external reference matches this invoice are required.
  if(!invoice.payments.some(x=>x.id===String(paymentId)))throw fail('Aguarde a notificação do Mercado Pago. A consulta estará disponível após o primeiro retorno confirmado.',409);
  await b.payments.reconcile(String(paymentId),account.id);return ownBookings(account).find(x=>x.id===booking.id);
 }
 // Só fotos de quadras e materiais que aparecem na página de reservas.
 function photo(id){const row=b.photos?.file(id);if(!row||!['quadras','materiais'].includes(row.module))return null;const r=b.get(row.module,row.record_id);if(!r)return null;if(row.module==='quadras'&&(r.status!=='Ativo'||r.online!=='Sim'))return null;if(row.module==='materiais'&&(r.status==='Inativo'||r.online==='Não'))return null;return row;}
 return {provider,paymentReady,pixStatus,photo,releaseExpired,availability,rentals,profile,saveProfile,ownBookings,reserve,cancel,checkout,reconcile};
}
