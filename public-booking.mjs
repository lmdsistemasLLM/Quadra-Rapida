import {documentoValido,formatarDocumento,normalizarDocumento} from './document.mjs';
import {randomBytes,randomUUID} from 'node:crypto';
import {lightingCents,openingHours} from './modules.mjs';
import {fail} from './platform-security.mjs';
import {cancellationFor,lastMinuteFor} from './portal-policy.mjs';
const dayNames=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
const minutes=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
const clock=value=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
const dayValid=value=>{try{return /^\d{4}-\d{2}-\d{2}$/.test(value)&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}catch{return false;}};
const startMs=(date,start)=>Date.parse(`${date}T${start}:00-03:00`);
const brl=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const hhmm=ms=>new Date(ms).toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
const when=(date,start)=>`${date.slice(8,10)}/${date.slice(5,7)} às ${start}`;
const toCents=v=>Math.round(Number(v||0)*100);
export function createPublicBooking({store,engine,tenant,onlinePayments=true,mail=null,pageUrl='/reservar/'+tenant.slug}){
 const b=engine.business;
 // Aviso ao jogador: fica na central de notificações e, com o e-mail da plataforma configurado, vai também por e-mail (uma vez).
 function notifyPlayer(id,accountId,title,content){
  const r=store.db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run(id,tenant.id,accountId,title,content,store.now());
  if(r.changes&&mail&&!tenant.is_demo){const a=store.accountById?.(accountId);if(a?.email)try{mail(a.email,`${tenant.name}: ${title}`,`${content}\n\n${pageUrl}`);}catch{}}
 }
 const staffNote=(id,title,content)=>store.db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run(id,tenant.id,'',title,content,store.now());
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
   store.db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run('expired-'+booking.id,tenant.id,'','Reserva liberada sem pagamento',`${court} · ${when(booking.date,booking.start)}–${booking.end}`,store.now());
  }
  return released;
 }
 // Grade do dia por quadra: horários livres (slots) e ocupados que têm tarifa (taken, para a lista de espera).
 function grid(date){
  const config=store.portal(tenant);
  const hours=openingHours(b.rows('horarios'),date),weekday=dayNames[new Date(date+'T12:00:00Z').getUTCDay()];
  if(hours.closed)return [];
  const current=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
  const bookings=b.rows('agenda').filter(x=>x.date===date&&x.status!=='Cancelado'),blocks=b.rows('bloqueios-quadras');const stops=b.rows('bloqueios-agenda').filter(x=>date>=x.date&&date<=(x.until||x.date)),lessons=b.school.busyOn(date);
  return b.rows('quadras').filter(c=>c.status==='Ativo'&&c.online==='Sim').map(court=>{
   const linked=new Set([court.id]);for(const block of blocks){if(block.primaryCourtId===court.id)linked.add(block.secondaryCourtId);if(block.secondaryCourtId===court.id)linked.add(block.primaryCourtId);}
   const rates=b.rows('tarifas').filter(rate=>rate.status==='Ativo'&&rate.courtId===court.id&&rate.kind==='Avulsa'&&(!rate.modality||rate.modality==='Avulsa')&&(!rate.days?.length||rate.days.includes(weekday))&&(!rate.duration||rate.duration==='Todas'||{'30 minutos':30,'1 hora':60,'1h30':90,'2 horas':120}[rate.duration]===config.duration));
   const length=config.duration||60,step=length%60===0?60:30,first=step===60?Math.ceil(minutes(hours.start)/60)*60:minutes(hours.start);
   const slots=[],taken=[];for(let start=first;start+length<=minutes(hours.end);start+=step){const end=start+(config.duration||60);if(date===today()&&start<=minutes(current))continue;if(stops.some(x=>(!x.courtId||x.courtId===court.id)&&start<minutes(x.end)&&end>minutes(x.start))||lessons.some(x=>linked.has(x.courtId)&&start<minutes(x.end)&&end>minutes(x.start)))continue;const rate=rates.filter(row=>start>=minutes(row.start)&&end<=minutes(row.end)&&Number(row.value)>0).sort((a,b)=>a.id.localeCompare(b.id))[0];if(bookings.some(row=>linked.has(row.courtId)&&start<minutes(row.end)&&end>minutes(row.start))){if(rate)taken.push({start:clock(start),end:clock(end)});continue;}if(rate){const base=Math.round(rate.value*(end-start)/60*100),light=lightingCents(court,start,end),full=base+light,pct=lastMinuteFor(config,date,clock(start));slots.push({start:clock(start),end:clock(end),tariffId:rate.id,amountCents:pct?Math.round(base*(100-pct)/100)+light:full,...(light?{lightCents:light}:{}),...(pct?{promo:{percent:pct,fullCents:full}}:{})});}}
   return {id:court.id,photos:b.photos?.list('quadras',court.id)||[],name:court.name,sport:court.sport,covered:court.covered,capacity:Number(court.capacity)||null,lighting:court.lighting==='Sim',notes:court.notes||'',showNotes:court.showNotes==='Sim',notesTitle:court.notesTitle||'Observações',notesRequired:court.notesRequired==='Sim',linked:[...linked],slots,taken};
  });
 }
 const overlaps=(a,c)=>minutes(a.start)<minutes(c.end)&&minutes(c.start)<minutes(a.end);
 const activeOffers=date=>store.db.prepare("SELECT * FROM waitlist WHERE tenant_id=? AND date=? AND status='oferecido' AND expires_at>?").all(tenant.id,date,new Date().toISOString());
 // Horários livres para o jogador. Um horário avisado a alguém da lista de espera fica guardado para essa pessoa até o prazo.
 function availability(date,account=null){
  releaseExpired();sweep();const config=store.portal(tenant),limit=config.daysAhead||90;
  if(!dayValid(date)||date<today()||Date.parse(date+'T12:00:00Z')>Date.parse(today()+'T12:00:00Z')+limit*86400000)throw fail(`Escolha uma data entre hoje e os próximos ${limit} dias.`);
  const offers=activeOffers(date),mine=account?store.db.prepare("SELECT * FROM waitlist WHERE tenant_id=? AND account_id=? AND date=? AND status IN ('aguardando','oferecido')").all(tenant.id,account.id,date):[];
  return grid(date).map(c=>{
   const slots=[],taken=[...c.taken];
   for(const s of c.slots){const o=offers.find(x=>c.linked.includes(x.court_id)&&overlaps(x,s));
    if(!o)slots.push(s);else if(account&&o.account_id===account.id&&o.court_id===c.id&&o.start===s.start)slots.push({...s,offer:{expiresAt:o.expires_at}});else taken.push({start:s.start,end:s.end});}
   return {...c,slots,taken:config.waitlist.enabled?taken.sort((x,y)=>x.start.localeCompare(y.start)).map(x=>({...x,waiting:mine.some(m=>m.court_id===c.id&&m.start===x.start)})):[]};
  });
 }
 // Lista de espera: quando um horário vaga (cancelamento, prazo de pagamento, divisão não paga), avisa o primeiro da fila,
 // que tem o prazo da arena para reservar; se não reservar, passa para o próximo.
 function sweep(now=Date.now()){
  splitSweep(now);
  const iso=new Date(now).toISOString(),config=store.portal(tenant);
  store.db.prepare("UPDATE waitlist SET status='expirado' WHERE tenant_id=? AND status='oferecido' AND expires_at<=?").run(tenant.id,iso);
  for(const w of store.db.prepare("SELECT * FROM waitlist WHERE tenant_id=? AND status='aguardando' AND date<=?").all(tenant.id,today()))if(startMs(w.date,w.start)<=now)store.db.prepare("UPDATE waitlist SET status='expirado' WHERE id=?").run(w.id);
  if(!config.waitlist.enabled)return;
  for(const {date} of store.db.prepare("SELECT DISTINCT date FROM waitlist WHERE tenant_id=? AND status='aguardando' ORDER BY date").all(tenant.id)){
   const courts=grid(date),offers=activeOffers(date);
   for(const w of store.db.prepare("SELECT * FROM waitlist WHERE tenant_id=? AND status='aguardando' AND date=? ORDER BY created_at").all(tenant.id,date)){
    const c=courts.find(x=>x.id===w.court_id);if(!c||!c.slots.some(x=>x.start===w.start))continue;
    if(offers.some(o=>c.linked.includes(o.court_id)&&overlaps(o,w)))continue;
    const until=Math.min(now+config.waitlist.minutes*60000,startMs(date,w.start));if(until-now<5*60000)continue;
    const expires=new Date(until).toISOString();
    store.db.prepare("UPDATE waitlist SET status='oferecido',offered_at=?,expires_at=? WHERE id=? AND status='aguardando'").run(iso,expires,w.id);offers.push({...w,expires_at:expires});
    notifyPlayer('wl-'+w.id,w.account_id,'Vagou o horário que você esperava',`${c.name} · ${when(date,w.start)}. Ele fica guardado para você até ${hhmm(until)}. Entre na página da arena e reserve.`);
   }
  }
 }
 const waitRow=w=>{const court=b.get('quadras',w.court_id)?.name||'Quadra',position=w.status==='aguardando'?store.db.prepare("SELECT COUNT(*) AS n FROM waitlist WHERE tenant_id=? AND court_id=? AND date=? AND start=? AND status='aguardando' AND created_at<=?").get(tenant.id,w.court_id,w.date,w.start,w.created_at).n:0;
  return {id:w.id,courtId:w.court_id,court,date:w.date,start:w.start,end:w.end,status:w.status,position,expiresAt:w.status==='oferecido'?w.expires_at:null};};
 function waitlistOf(account){sweep();return store.db.prepare("SELECT * FROM waitlist WHERE tenant_id=? AND account_id=? AND status IN ('aguardando','oferecido') ORDER BY date,start").all(tenant.id,account.id).map(waitRow);}
 function waitlistJoin(account,input={}){
  if(!store.portal(tenant).waitlist.enabled)throw fail('A lista de espera não está ativa nesta arena.',409);
  const date=String(input.date||''),court=availability(date,account).find(c=>c.id===input.courtId);if(!court)throw fail('Quadra não encontrada.',404);
  if(court.slots.some(s=>s.start===input.start))throw fail('Este horário está livre: é só reservar.',409);
  const slot=court.taken.find(x=>x.start===input.start);if(!slot)throw fail('Horário inválido.');
  if(slot.waiting)throw fail('Você já está na lista de espera deste horário.',409);
  if(store.db.prepare("SELECT COUNT(*) AS n FROM waitlist WHERE tenant_id=? AND account_id=? AND status IN ('aguardando','oferecido')").get(tenant.id,account.id).n>=5)throw fail('Você pode esperar por até 5 horários ao mesmo tempo.',409);
  store.db.prepare("INSERT INTO waitlist(id,tenant_id,account_id,court_id,date,start,end,status,created_at) VALUES(?,?,?,?,?,?,?,'aguardando',?)").run(randomUUID(),tenant.id,account.id,court.id,date,slot.start,slot.end,new Date().toISOString());
  return waitlistOf(account);
 }
 function waitlistLeave(account,id){
  const r=store.db.prepare("UPDATE waitlist SET status='cancelado' WHERE id=? AND tenant_id=? AND account_id=? AND status IN ('aguardando','oferecido')").run(id,tenant.id,account.id);
  if(!r.changes)throw fail('Você não está mais nesta lista de espera.',404);sweep();return waitlistOf(account);
 }
 // ---- Dividir o valor -------------------------------------------------------------------------------------------
 // Quem reservou divide em partes iguais e manda o link aos amigos. Cada um paga a sua parte online (Mercado Pago ou PixPDV
 // da arena) até o prazo (horas antes do jogo). Depois do prazo, o responsável paga o que faltar até o prazo extra; se não pagar,
 // a reserva é cancelada, quem pagou recebe de volta (ou crédito, pela regra da arena) e o horário vai para a lista de espera.
 const splitOf=id=>store.db.prepare('SELECT * FROM booking_splits WHERE tenant_id=? AND booking_id=?').get(tenant.id,id);
 const splitByToken=token=>/^[a-f0-9]{32}$/.test(String(token||''))?store.db.prepare('SELECT * FROM booking_splits WHERE tenant_id=? AND token=?').get(tenant.id,token):null;
 const sharesOf=id=>b.rows('cotas-reserva').filter(x=>x.bookingId===id).sort((x,y)=>x.index-y.index||String(x.createdAt).localeCompare(String(y.createdAt)));
 const liveShares=id=>sharesOf(id).filter(x=>x.status!=='Cancelado');
 const shareInvoice=id=>b.payments.list().find(x=>x.sourceModule==='cotas-reserva'&&x.sourceId===id)||null;
 const courtName=booking=>b.get('quadras',booking.courtId)?.name||'Quadra';
 function splitView(booking,account){
  const sp=splitOf(booking.id);if(!sp)return null;const shares=liveShares(booking.id),owner=sp.account_id===account?.id,now=Date.now();
  const paid=shares.filter(x=>x.status==='Recebido').reduce((n,x)=>n+toCents(x.value),0),total=toCents(booking.value);
  return {status:sp.status,owner,shares:sp.shares,deadline:sp.deadline,finalDeadline:sp.final_deadline,afterDeadline:now>=Date.parse(sp.deadline),paidCents:paid,dueCents:Math.max(0,total-paid),
   link:owner?pageUrl+'?dividir='+sp.token:null,token:sp.token,
   list:shares.map(x=>{const inv=x.status==='Pendente'?shareInvoice(x.id):null;return {id:x.id,index:x.index,name:x.payerName||(x.accountId?'Jogador':'Vaga livre'),cents:toCents(x.value),status:x.status,mine:!!account&&x.accountId===account.id,
    paying:!!inv&&inv.status==='pending'&&Date.parse(inv.expiresAt)>now};})};
 }
 function splitStart(account,id,input={}){
  owned(account,id);const booking=b.get('agenda',id),config=store.portal(tenant),cfg=config.split;
  if(!cfg.enabled)throw fail('Esta arena não usa a divisão do valor.',409);
  if(!paymentReady()||config.payment.mode==='local')throw fail('Para dividir o valor, a arena precisa receber pagamentos online.',409);
  if(splitOf(id))throw fail('O valor desta reserva já foi dividido.',409);
  if(booking.status!=='Pendente')throw fail(booking.status==='Recebido'?'Esta reserva já está paga.':'Só reservas pendentes podem ser divididas.',409);
  if(invoiceOf(id)||b.pix?.forBooking(id)||Number(booking.counterPaid)>0)throw fail('Esta reserva já tem um pagamento iniciado. Fale com a arena para dividir.',409);
  const n=Number(input.shares);if(!Number.isInteger(n)||n<2||n>cfg.maxShares)throw fail(`Divida entre 2 e ${cfg.maxShares} pessoas.`);
  const start=startMs(booking.date,booking.start),deadline=start-cfg.hoursBefore*3600000,now=Date.now();
  if(deadline<=now+10*60000)throw fail(`Para dividir, a reserva precisa começar daqui a mais de ${cfg.hoursBefore} ${cfg.hoursBefore===1?'hora':'horas'}: é o prazo para todos pagarem.`,409);
  const finalDeadline=Math.max(deadline,Math.min(deadline+cfg.ownerMinutes*60000,start-15*60000));
  const total=toCents(booking.value);if(total<n*100)throw fail('Valor pequeno demais para dividir.');
  const base=Math.floor(total/n),link=store.db.prepare('SELECT local_id FROM customer_links WHERE tenant_id=? AND account_id=?').get(tenant.id,account.id)||linkCustomer(account);
  const label=`${courtName(booking)} ${when(booking.date,booking.start)}`;
  b.transaction(()=>{
   for(let i=1;i<=n;i++)b.put('cotas-reserva',`cota-${id}-${i}`,{bookingId:id,index:i,name:`Parte ${i}/${n} · ${label}`,value:(i===1?total-base*(n-1):base)/100,status:'Pendente',accountId:i===1?account.id:'',customerId:i===1?link.local_id:'',payerName:i===1?account.name:''});
   const {id:_,createdAt,...data}=b.get('agenda',id);b.put('agenda',id,{...data,split:{shares:n},notes:`${data.notes||''} · Valor dividido em ${n}`.slice(0,1000),createdAt});
  });
  store.transaction(()=>{
   store.db.prepare("INSERT INTO booking_splits(tenant_id,booking_id,account_id,token,shares,deadline,final_deadline,status,created_at) VALUES(?,?,?,?,?,?,?,'aberta',?)").run(tenant.id,id,account.id,randomBytes(16).toString('hex'),n,new Date(deadline).toISOString(),new Date(finalDeadline).toISOString(),store.now());
   store.db.prepare('INSERT OR REPLACE INTO split_shares VALUES(?,?,?,?,?)').run(tenant.id,`cota-${id}-1`,id,account.id,store.now());
   // O prazo de "pagar agora" deixa de valer: quem libera o horário agora é o prazo da divisão.
   store.db.prepare("INSERT INTO booking_holds(tenant_id,booking_id,mode,hold_until) VALUES(?,?,'dividido',?) ON CONFLICT(tenant_id,booking_id) DO UPDATE SET mode='dividido',hold_until=excluded.hold_until,released_at=NULL").run(tenant.id,id,new Date(finalDeadline).toISOString());
  });
  staffNote('split-'+id,'Reserva com valor dividido',`${label} · ${n} partes de ${brl(base)} · prazo ${hhmm(deadline)}`);
  return owned(account,id);
 }
 // Página do convite: resumo da reserva (sem dados pessoais) e a parte de quem abriu o link.
 function splitInvite(token,account=null){
  const sp=splitByToken(token);if(!sp)throw fail('Convite não encontrado. Peça um link novo a quem fez a reserva.',404);
  splitSweep();const booking=b.get('agenda',sp.booking_id),fresh=splitOf(sp.booking_id);
  const owner=store.accountById?.(sp.account_id)?.name?.split(' ')[0]||'Um amigo',view=splitView(booking,account);
  return {token,owner,court:courtName(booking),date:booking.date,start:booking.start,end:booking.end,status:['Cancelado','Estornado'].includes(booking.status)?'cancelada':fresh.status,
   shareCents:view.list.find(x=>x.index>1)?.cents||view.list[0]?.cents||0,shares:fresh.shares,paid:view.list.filter(x=>x.status==='Recebido').length,deadline:fresh.deadline,
   mine:account?view.list.find(x=>x.mine)||null:null,isOwner:!!account&&account.id===sp.account_id,free:view.list.filter(x=>x.status==='Pendente'&&!b.get('cotas-reserva',x.id).accountId).length};
 }
 function splitClaim(token,account){
  const sp=splitByToken(token);if(!sp)throw fail('Convite não encontrado.',404);splitSweep();
  const booking=b.get('agenda',sp.booking_id),fresh=splitOf(sp.booking_id);
  if(fresh.status!=='aberta'||['Cancelado','Estornado'].includes(booking.status))throw fail(fresh.status==='quitada'?'Esta reserva já foi paga por completo.':'Esta divisão foi encerrada.',409);
  if(Date.now()>=Date.parse(fresh.deadline))throw fail('O prazo para pagar as partes terminou. Fale com quem fez a reserva.',409);
  const shares=liveShares(booking.id),mine=shares.find(x=>x.accountId===account.id);if(mine)return splitInvite(token,account);
  const free=shares.find(x=>x.status==='Pendente'&&!x.accountId);if(!free)throw fail('Todas as partes já têm dono. Fale com quem fez a reserva.',409);
  const link=store.db.prepare('SELECT local_id FROM customer_links WHERE tenant_id=? AND account_id=?').get(tenant.id,account.id)||linkCustomer(account);
  const {id:sid,createdAt,...data}=free;b.put('cotas-reserva',sid,{...data,accountId:account.id,customerId:link.local_id,payerName:account.name,createdAt});
  store.db.prepare('INSERT OR REPLACE INTO split_shares VALUES(?,?,?,?,?)').run(tenant.id,sid,booking.id,account.id,store.now());
  notifyPlayer('split-join-'+sid,sp.account_id,'Entrou na divisão',`${account.name.split(' ')[0]} pegou uma parte de ${courtName(booking)} · ${when(booking.date,booking.start)}.`);
  return splitInvite(token,account);
 }
 // Pagar uma parte: a própria (até o prazo) ou, para o responsável, qualquer parte ainda não paga (até o prazo extra).
 async function splitPay(account,bookingId,shareId){
  splitSweep();const sp=splitOf(bookingId);if(!sp)throw fail('Divisão não encontrada.',404);
  const booking=b.get('agenda',bookingId),owner=sp.account_id===account.id,now=Date.now();
  if(sp.status!=='aberta'||['Cancelado','Estornado'].includes(booking.status))throw fail(sp.status==='quitada'?'Esta reserva já foi paga por completo.':'Esta divisão foi encerrada.',409);
  let share=b.get('cotas-reserva',String(shareId||''));if(!share||share.bookingId!==bookingId||share.status==='Cancelado')throw fail('Parte não encontrada.',404);
  if(share.status!=='Pendente')throw fail('Esta parte já foi paga.',409);
  if(share.accountId!==account.id&&!owner)throw fail('Esta parte é de outra pessoa.',403);
  const limit=Date.parse(owner?sp.final_deadline:sp.deadline);if(now>=limit)throw fail(owner?'O prazo para pagar terminou.':'O prazo para pagar as partes terminou. Fale com quem fez a reserva.',409);
  const inv=shareInvoice(share.id);
  if(inv&&!(inv.status==='pending'&&Date.parse(inv.expiresAt)>now)){
   if(['paid','review','partially_refunded','refunded'].includes(inv.status))throw fail('Esta parte tem um pagamento em análise. Fale com a arena.',409);
   // Cobrança anterior venceu sem pagamento: a parte ganha um novo código para uma nova cobrança (a antiga fica cancelada).
   const {id:old,createdAt,...data}=share,fresh=`${old.replace(/-r[a-z0-9]+$/,'')}-r${now.toString(36)}`;
   b.transaction(()=>{b.put('cotas-reserva',old,{...data,status:'Cancelado',createdAt});b.put('cotas-reserva',fresh,{...data});});share={...b.get('cotas-reserva',fresh)};
   const holder=store.db.prepare('SELECT account_id FROM split_shares WHERE tenant_id=? AND share_id=?').get(tenant.id,old);if(holder)store.db.prepare('INSERT OR REPLACE INTO split_shares VALUES(?,?,?,?,?)').run(tenant.id,fresh,bookingId,holder.account_id,store.now());
  }
  if(share.accountId!==account.id){const link=store.db.prepare('SELECT local_id FROM customer_links WHERE tenant_id=? AND account_id=?').get(tenant.id,account.id)||linkCustomer(account);const {id:sid,createdAt,...data}=share;b.put('cotas-reserva',sid,{...data,accountId:account.id,customerId:link.local_id,payerName:account.name,createdAt});share=b.get('cotas-reserva',sid);}
  store.db.prepare('INSERT OR REPLACE INTO split_shares VALUES(?,?,?,?,?)').run(tenant.id,share.id,bookingId,account.id,store.now());
  const expiresAt=new Date(Math.min(now+30*60000,limit)).toISOString();
  const charge=provider()==='pixpdv'?await b.pix.createCharge(share.id,account.id,{module:'cotas-reserva',expiresAt}):await b.payments.createCheckout('cotas-reserva',share.id,account.id,{expiresAt});
  return {...charge,shareId:share.id};
 }
 async function splitPixStatus(account,bookingId,shareId){
  const share=b.get('cotas-reserva',String(shareId||''));if(!share||share.bookingId!==bookingId||share.accountId!==account.id)throw fail('Parte não encontrada.',404);
  const charge=b.pix.forBooking(share.id);if(!charge)throw fail('Esta parte não tem Pix gerado.',409);if(charge.status==='pending')await b.pix.reconcile(charge.id,account.id);
  return {share:{id:share.id,status:b.get('cotas-reserva',share.id).status},pix:b.pix.forBooking(share.id)};
 }
 // Prazos da divisão: lembrete 1 hora antes do prazo, aviso ao responsável no prazo e cancelamento no fim do prazo extra.
 function splitSweep(now=Date.now()){
  for(const sp of store.db.prepare("SELECT * FROM booking_splits WHERE tenant_id=? AND status='aberta'").all(tenant.id)){
   const booking=b.get('agenda',sp.booking_id),set=(cols,...args)=>store.db.prepare(`UPDATE booking_splits SET ${cols} WHERE tenant_id=? AND booking_id=?`).run(...args,tenant.id,sp.booking_id);
   if(!booking||['Cancelado','Estornado'].includes(booking.status)){set("status='cancelada'");continue;}
   const shares=liveShares(booking.id),due=shares.filter(x=>x.status==='Pendente'),label=`${courtName(booking)} · ${when(booking.date,booking.start)}`;
   if(!due.length||booking.status==='Recebido'){for(const x of due){const {id:sid,createdAt,...data}=x;b.put('cotas-reserva',sid,{...data,status:'Cancelado',createdAt});}set("status='quitada'");notifyPlayer('split-paid-'+booking.id,sp.account_id,'Reserva paga por completo',`${label}: todas as partes foram pagas. Bom jogo!`);continue;}
   const dueCents=due.reduce((n,x)=>n+toCents(x.value),0),deadline=Date.parse(sp.deadline),final=Date.parse(sp.final_deadline);
   if(!sp.reminded_at&&now>=deadline-3600000&&now<deadline){set('reminded_at=?',new Date(now).toISOString());
    for(const acc of new Set(due.map(x=>x.accountId).filter(Boolean)))notifyPlayer('split-remind-'+booking.id+'-'+acc,acc,'Falta pagar a sua parte',`${label}: pague a sua parte até ${hhmm(deadline)}.`);}
   if(!sp.owner_notified_at&&now>=deadline&&now<final){set('owner_notified_at=?',new Date(now).toISOString());
    notifyPlayer('split-owner-'+booking.id,sp.account_id,'Falta pagar parte da reserva',`${label}: faltam ${brl(dueCents)} (${due.length} ${due.length===1?'parte':'partes'}). Pague até ${hhmm(final)} na página da arena, senão a reserva é cancelada.`);}
   if(now<final)continue;
   // Pagamento em andamento segura o cancelamento por alguns minutos.
   if(now<final+GRACE&&due.some(x=>{const inv=shareInvoice(x.id);return inv?.status==='pending'&&Date.parse(inv.expiresAt)>final;}))continue;
   const cfg=store.portal(tenant).split,paid=shares.filter(x=>x.status==='Recebido'),stamp=new Date(now).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
   let refundCents=0,creditCents=0;
   b.transaction(()=>{
    for(const x of due){const {id:sid,createdAt,...data}=x;b.put('cotas-reserva',sid,{...data,status:'Cancelado',createdAt});}
    if(cfg.onCancel==='credito')for(const x of paid)if(x.customerId){b.put('creditos','cancelamento-'+x.id,{customerId:x.customerId,date:today(),value:x.value,kind:'Entrada',notes:`Crédito da parte paga em ${label} (divisão não completada)`});creditCents+=toCents(x.value);}
    const {id:_,createdAt,...data}=b.get('agenda',booking.id);
    b.put('agenda',booking.id,{...data,status:'Cancelado',cancel:{action:cfg.onCancel==='credito'?'credito':'devolver',percent:100,at:new Date(now).toISOString(),by:'Sistema',reason:'Divisão não completada no prazo',refundCents:0,creditCents,onlineRefundCents:cfg.onCancel==='credito'?0:paid.reduce((n,x)=>n+toCents(x.value),0)},notes:`${data.notes||''} · Cancelada em ${stamp}: divisão não completada no prazo`.slice(0,1000),createdAt});
    b.audit?.('sistema','split_expired','agenda',booking.id);
   });
   if(cfg.onCancel!=='credito')for(const x of paid)if(x.accountId&&!store.refunds.forBooking(x.id)){store.refunds.create({tenantId:tenant.id,bookingId:x.id,accountId:x.accountId,amountCents:toCents(x.value),paidCents:toCents(x.value),percent:100,reason:'Divisão não completada no prazo'});refundCents+=toCents(x.value);}
   set("status='cancelada'");
   store.db.prepare('UPDATE booking_holds SET released_at=? WHERE tenant_id=? AND booking_id=?').run(new Date(now).toISOString(),tenant.id,booking.id);
   const back=cfg.onCancel==='credito'?'O valor pago virou crédito na arena.':'O valor pago será devolvido pela arena.';
   for(const acc of new Set([sp.account_id,...paid.map(x=>x.accountId).filter(Boolean)]))notifyPlayer('split-cancel-'+booking.id+'-'+acc,acc,'Reserva cancelada: a divisão não foi paga',`${label}: faltaram ${brl(dueCents)} no prazo. ${paid.length?back:''}`.trim());
   staffNote('split-cancel-'+booking.id,'Reserva cancelada: divisão não paga',`${label} · faltaram ${brl(dueCents)}${refundCents?` · devolver ${brl(refundCents)} (Reserva Online › Reembolsos a fazer)`:''}${creditCents?` · ${brl(creditCents)} em crédito para quem pagou`:''}`);
  }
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
 function linkCustomer(account,ref=''){
  let localId='portal-'+account.id;
  if(!b.get('clientes',localId)){
   const found=existingCustomer(account);
   if(found){localId=found.id;const fields=customerFields(account),missing=Object.fromEntries(Object.entries(fields).filter(([k,v])=>k!=='kind'&&v&&!String(found[k]??'').trim()));if(Object.keys(missing).length)b.saveRecord('clientes',{...found,...missing},found.id);}
   else{
    // Indicação: só conta para cliente novo nesta arena, indicado pelo código de outro cliente.
    const code=String(ref||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,12),by=code?b.rows('clientes').find(c=>c.refCode===code):null;
    b.saveRecord('clientes',{...customerFields(account),status:'Ativo',...(by?{referredBy:by.id}:{})},localId);
   }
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
 // Reservas do jogador e, marcadas como convidado, as reservas em que ele pegou uma parte da divisão.
 const ownBookings=(account,{guests=true}={})=>{releaseExpired();sweep();const policy=store.portal(tenant).cancel,own=store.db.prepare('SELECT booking_id FROM public_bookings WHERE tenant_id=? AND account_id=? ORDER BY created_at DESC').all(tenant.id,account.id),ids=new Set(own.map(x=>x.booking_id));
  const guest=guests?store.db.prepare('SELECT DISTINCT booking_id FROM split_shares WHERE tenant_id=? AND account_id=? ORDER BY claimed_at DESC').all(tenant.id,account.id).filter(x=>!ids.has(x.booking_id)).map(x=>({...x,guest:true})):[];
  return [...own,...guest].map(row=>{
  const booking=b.get('agenda',row.booking_id);if(!booking)return null;const invoice=invoiceOf(booking.id),hold=holdOf(booking.id),refund=store.refunds.forBooking(booking.id),cancelled=booking.status==='Cancelado';
  return {id:booking.id,materials:(booking.materials||[]).map(x=>({name:x.name,quantity:x.quantity})),court:b.get('quadras',booking.courtId)?.name,date:booking.date,start:booking.start,end:booking.end,value:booking.value,status:booking.status,payment:hold?{mode:hold.mode,released:!!hold.released_at&&booking.status==='Cancelado',payUntil:hold.mode==='online'&&!hold.released_at&&booking.status==='Pendente'?hold.hold_until:null}:null,
   guest:!!row.guest,split:splitView(booking,account),
   cancellation:row.guest?{allowed:false,reason:'Só quem fez a reserva pode cancelar.'}:cancellationFor(policy,booking),refund:refund?{status:refund.status,amountCents:refund.amount_cents,percent:refund.percent}:null,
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
   if(!byDate.has(item.date))byDate.set(item.date,availability(item.date,account));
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
  if(!link)link=linkCustomer(account,input.ref);
  const coupon=typeof input.coupon==='string'?input.coupon.toUpperCase().replace(/\s+/g,'').slice(0,30):'';
  b.transaction(()=>{for(const x of chosen)if(!b.get('agenda',idOf(x.i)))b.saveRecord('agenda',{courtId:x.court.id,customerId:link.local_id,date:x.date,start:x.slot.start,end:x.slot.end,tariffId:x.slot.tariffId,kind:'Avulsa',status:'Pendente',materials:x.i===0?materials:[],...(x.slot.promo?{promo:{percent:x.slot.promo.percent}}:{}),...(coupon?{coupon:{code:coupon,order:idOf(0)}}:{}),notes:(notes?'Reserva online · '+notes:'Reserva online')+(x.slot.promo?` · Disponível agora −${x.slot.promo.percent}%`:'')+payNote+(many?` · ${x.i+1}/${chosen.length}`:'')},idOf(x.i));});
  for(const x of chosen)store.db.prepare('INSERT OR IGNORE INTO booking_holds(tenant_id,booking_id,mode,hold_until) VALUES(?,?,?,?)').run(tenant.id,idOf(x.i),mode,holdUntil);
  for(const x of chosen)store.db.prepare("UPDATE waitlist SET status='reservado',booking_id=? WHERE tenant_id=? AND account_id=? AND court_id=? AND date=? AND start=? AND status IN ('aguardando','oferecido')").run(idOf(x.i),tenant.id,account.id,x.court.id,x.date,x.slot.start);
  for(const x of chosen){store.db.prepare('INSERT OR IGNORE INTO public_bookings VALUES(?,?,?,?,?)').run(tenant.id,account.id,idOf(x.i),keyOf(x.i),store.now());store.db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run('booking-'+idOf(x.i),tenant.id,'','Nova reserva online',x.court.name+' · '+x.date.split('-').reverse().join('/')+' · '+x.slot.start+'–'+x.slot.end,store.now());}
  return answer();
 }
 function owned(account,id){const booking=ownBookings(account,{guests:false}).find(x=>x.id===id);if(!booking)throw fail('Reserva não encontrada.',404);return booking;}
 // Cancela pela política da arena. Valor pago a devolver vira solicitação de reembolso para o dono resolver.
 function cancel(account,id,input={}){
  owned(account,id);const booking=b.get('agenda',id),policy=store.portal(tenant).cancel,rule=cancellationFor(policy,booking);
  if(!rule.allowed)throw fail(rule.reason,409);
  const reason=typeof input.reason==='string'?input.reason.trim().slice(0,300):'',stamp=new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
  const updated={...booking,status:'Cancelado',notes:`${booking.notes||''} · Cancelada pelo cliente em ${stamp}${reason?' · '+reason:''}`.slice(0,1000)};delete updated.id;delete updated.createdAt;
  // Reserva recebida ou com cobrança online: a receita continua registrada; só a situação muda (o reembolso é tratado à parte).
  b.transaction(()=>{if(booking.status==='Recebido'||b.payments.protectedRecord('agenda',id))b.put('agenda',id,updated);else b.saveRecord('agenda',updated,id);b.audit?.(account.id,'customer_cancel','agenda',id);});
  const sp=splitOf(id);
  if(sp){
   // Valor dividido: cada parte paga volta para quem pagou, no percentual da regra de cancelamento; partes em aberto são canceladas.
   const percent=cancellationFor(policy,{...booking,status:'Recebido'}).percent||0;let total=0;
   for(const x of liveShares(id)){if(x.status==='Pendente'){const {id:sid,createdAt,...data}=x;b.put('cotas-reserva',sid,{...data,status:'Cancelado',createdAt});continue;}
    const v=Math.round(toCents(x.value)*percent/100);if(x.status==='Recebido'&&v>0&&x.accountId&&!store.refunds.forBooking(x.id)){store.refunds.create({tenantId:tenant.id,bookingId:x.id,accountId:x.accountId,amountCents:v,paidCents:toCents(x.value),percent,reason:reason||'Reserva cancelada pelo responsável'});total+=v;}
    if(x.accountId&&x.accountId!==account.id)notifyPlayer('split-cancel-'+id+'-'+x.accountId,x.accountId,'Reserva cancelada pelo responsável',`${courtName(booking)} · ${when(booking.date,booking.start)}${v>0?`: ${brl(v)} serão devolvidos pela arena.`:'.'}`);}
   store.db.prepare("UPDATE booking_splits SET status='cancelada' WHERE tenant_id=? AND booking_id=?").run(tenant.id,id);
   staffNote('cancel-'+id,'Reserva cancelada pelo cliente',`${courtName(booking)} · ${booking.date} · ${booking.start}–${booking.end}${total?` · devolver ${brl(total)} às partes pagas`:''}`);
   return owned(account,id);
  }
  if(rule.paid&&rule.refundCents>0&&!store.refunds.forBooking(id))store.refunds.create({tenantId:tenant.id,bookingId:id,accountId:account.id,amountCents:rule.refundCents,paidCents:rule.paidCents,percent:rule.percent,reason});
  const court=b.get('quadras',booking.courtId)?.name||'Quadra',refundText=rule.paid?(rule.refundCents?` · reembolso de ${(rule.refundCents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})} a fazer`:' · sem reembolso pela política'):'';
  store.db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run('cancel-'+id,tenant.id,'','Reserva cancelada pelo cliente',`${court} · ${booking.date} · ${booking.start}–${booking.end}${refundText}`,store.now());
  return owned(account,id);
 }
 async function checkout(account,id){const booking=owned(account,id);if(booking.split)throw fail('O valor desta reserva foi dividido: pague a sua parte no quadro da divisão.',409);if(booking.status==='Cancelado')throw fail(booking.payment?.released?'O prazo para pagar esta reserva terminou e o horário foi liberado. Escolha o horário novamente.':'A reserva está cancelada.',409);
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
 // Prévia do cupom no carrinho: mesma regra do servidor; o valor final é recalculado ao reservar.
 function couponQuote(account,input={}){
  const code=String(input.code||'').toUpperCase().replace(/\s+/g,'').slice(0,30);if(!code)throw fail('Digite o código do cupom.');
  const items=Array.isArray(input.items)?input.items.slice(0,20):[];if(!items.length)throw fail('Escolha um horário antes de aplicar o cupom.');
  const c=b.rows('cupons').find(x=>x.code===code),link=account?store.db.prepare('SELECT local_id FROM customer_links WHERE tenant_id=? AND account_id=?').get(tenant.id,account.id):null;
  const byDate=new Map();let discount=0,total=0;
  for(const item of items){if(!byDate.has(item?.date))byDate.set(item?.date,availability(item?.date,account));const court=byDate.get(item.date).find(x=>x.id===item.courtId),slot=court?.slots.find(x=>x.start===item.start&&x.tariffId===item.tariffId);if(!slot)throw fail('Horário indisponível. Atualize a agenda.',409);
   const err=b.couponProblem(c,{customerId:link?.local_id,courtId:court.id,order:'',value:slot.amountCents/100});if(err)throw fail(err,409);
   const off=Math.min(slot.amountCents,c.kind==='Percentual'?Math.round(slot.amountCents*Number(c.amount)/100):Math.round(Number(c.amount)*100));discount+=off;total+=slot.amountCents;}
  return {code,label:c.kind==='Percentual'?`${Number(c.amount)}% de desconto`:`${brl(Math.round(Number(c.amount)*100))} de desconto por horário`,discountCents:discount,totalCents:total-discount};
 }
 // Pontos e indicação do jogador nesta arena.
 const localOf=account=>store.db.prepare('SELECT local_id FROM customer_links WHERE tenant_id=? AND account_id=?').get(tenant.id,account.id)?.local_id;
 function loyaltyView(account){
  const id=localOf(account),data=id&&b.get('clientes',id)?b.loyalty(id):{config:b.loyalty('').config,earned:0,referral:0,spent:0,balance:0,referred:[],canRedeem:false};
  return {...data,code:id&&b.get('clientes',id)&&data.config.enabled?b.referralCode(id):''};
 }
 function loyaltyRedeem(account){const id=localOf(account);if(!id||!b.get('clientes',id))throw fail('Você ainda não tem pontos nesta arena.',409);b.redeemPoints(id,{id:account.id,name:account.name});return loyaltyView(account);}
 // Já jogou nesta arena? Reserva própria (ou parte paga de uma divisão) não cancelada e com o horário já encerrado.
 function played(account){
  const local=localOf(account),ended=x=>x&&!['Cancelado','Estornado'].includes(x.status)&&Date.parse(`${x.date}T${x.end}:00-03:00`)<=Date.now();
  if(local&&b.rows('agenda').some(x=>x.customerId===local&&ended(x)))return true;
  return b.rows('cotas-reserva').some(x=>x.accountId===account.id&&x.status==='Recebido'&&ended(b.get('agenda',x.bookingId)));
 }
 return {played,loyaltyView,loyaltyRedeem,couponQuote,provider,paymentReady,pixStatus,photo,releaseExpired,sweep,waitlistOf,waitlistJoin,waitlistLeave,splitStart,splitInvite,splitClaim,splitPay,splitPixStatus,availability,rentals,profile,saveProfile,ownBookings,reserve,cancel,checkout,reconcile};
}
