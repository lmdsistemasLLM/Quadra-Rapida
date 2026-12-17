// Personalização da página de reservas, política de cancelamento/reembolso e solicitações de reembolso.
// Reembolso de reserva paga NÃO é estornado automaticamente: vira solicitação para o dono devolver
// (painel do Mercado Pago, Pix ou dinheiro) e marcar como concluída.
import {randomUUID} from 'node:crypto';
import {fail,textField} from './platform-security.mjs';

export const themes=['escuro','claro','cor'];
export const refundModes=['integral','parcial','sem'];
// Modelos da página de reservas, fundo da página e forma de pagamento escolhida pela arena.
export const templates=['classico','vitrine','agenda'];
export const pageModes=['claro','cor'];
export const paymentModes=['escolha','online','local'];
export const holdOptions=[10,15,20,30,45,60];
export const portalDefaults={theme:'escuro',accent:'#4fb3ff',welcome:'',rules:'',instagram:'',whatsapp:'',showAddress:true,showPhone:true,daysAhead:90,maxSlots:4,logo:'',cover:'',template:'classico',page:'claro',
 payment:{mode:'escolha',holdMinutes:20,provider:'mercadopago'},
 cancel:{allowed:true,untilHours:24,refund:'integral',refundPercent:50,refundUntilHours:24,text:''},
 // Recursos do jogador: previsão do tempo e "Disponível agora" (desconto em horário vago que começa em breve, no mesmo dia).
 // Lista de espera: minutos para o avisado confirmar. Dividir o valor: prazo das partes (horas antes do jogo), prazo extra do responsável
 // e o que acontece com o que já foi pago se a reserva cair (reembolso ou crédito na arena).
 weather:true,lastMinute:{enabled:false,percent:20,hoursBefore:3},waitlist:{enabled:true,minutes:30},split:{enabled:true,hoursBefore:2,ownerMinutes:60,maxShares:10,onCancel:'reembolso'}};
const hex=v=>/^#[a-f0-9]{6}$/i.test(String(v||''));
const int=(v,min,max,fallback)=>{const n=Number(v);return Number.isInteger(n)&&n>=min&&n<=max?n:fallback;};
const bool=(v,fallback)=>v===undefined?fallback:v===true||v==='true'||v==='on';

// Completa as configurações gravadas com os valores padrão (páginas antigas não têm os campos novos).
export function withPortalDefaults(data={}){return {...portalDefaults,...data,payment:{...portalDefaults.payment,...(data.payment||{})},cancel:{...portalDefaults.cancel,...(data.cancel||{})},lastMinute:{...portalDefaults.lastMinute,...(data.lastMinute||{})},waitlist:{...portalDefaults.waitlist,...(data.waitlist||{})},split:{...portalDefaults.split,...(data.split||{})}};}

export function normalizePortalExtras(input,previous={}){
 const old=withPortalDefaults(previous),src=input||{},cancelIn=src.cancel&&typeof src.cancel==='object'?src.cancel:{};
 const theme=src.theme===undefined?old.theme:String(src.theme);if(!themes.includes(theme))throw fail('Estilo de página inválido.');
 const accent=src.accent===undefined?old.accent:String(src.accent);if(!hex(accent))throw fail('Cor de destaque inválida.');
 const instagram=src.instagram===undefined?old.instagram:String(src.instagram).trim().replace(/^@/,'').replace(/^https?:\/\/(www\.)?instagram\.com\//i,'').replace(/\/.*$/,'');
 if(instagram&&!/^[a-z0-9._]{1,30}$/i.test(instagram))throw fail('Informe só o @ do Instagram, sem espaços.');
 const whatsapp=src.whatsapp===undefined?old.whatsapp:String(src.whatsapp).replace(/\D/g,'');if(whatsapp&&!/^\d{10,13}$/.test(whatsapp))throw fail('Informe o WhatsApp com DDD (ex.: 32985715842).');
 const refund=cancelIn.refund===undefined?old.cancel.refund:String(cancelIn.refund);if(!refundModes.includes(refund))throw fail('Tipo de reembolso inválido.');
 const cancel={allowed:bool(cancelIn.allowed,old.cancel.allowed),untilHours:int(cancelIn.untilHours??old.cancel.untilHours,0,720,null),refund,refundPercent:int(cancelIn.refundPercent??old.cancel.refundPercent,1,99,null),refundUntilHours:int(cancelIn.refundUntilHours??old.cancel.refundUntilHours,0,720,null),text:textField(cancelIn.text??old.cancel.text,600,false)};
 if(cancel.untilHours===null||cancel.refundUntilHours===null)throw fail('Use prazos de 0 a 720 horas.');
 if(cancel.refundPercent===null)throw fail('O reembolso parcial deve ficar entre 1% e 99%.');
 if(cancel.refundUntilHours<cancel.untilHours)throw fail('O prazo do reembolso não pode ser menor que o prazo para cancelar.');
 const template=src.template===undefined?old.template:String(src.template);if(!templates.includes(template))throw fail('Modelo de página inválido.');
 const page=src.page===undefined?old.page:String(src.page);if(!pageModes.includes(page))throw fail('Fundo da página inválido.');
 const payIn=src.payment&&typeof src.payment==='object'?src.payment:{},mode=payIn.mode===undefined?old.payment.mode:String(payIn.mode);if(!paymentModes.includes(mode))throw fail('Forma de pagamento inválida.');
 const holdMinutes=Number(payIn.holdMinutes??old.payment.holdMinutes);if(!holdOptions.includes(holdMinutes))throw fail('Prazo para pagar inválido.');
 const provider=payIn.provider===undefined?old.payment.provider:String(payIn.provider);if(!['mercadopago','pixpdv'].includes(provider))throw fail('Recebedor inválido.');
 const daysAhead=int(src.daysAhead??old.daysAhead,1,90,null);if(daysAhead===null)throw fail('Antecedência máxima entre 1 e 90 dias.');
 const maxSlots=int(src.maxSlots??old.maxSlots,1,8,null);if(maxSlots===null)throw fail('Horários por reserva entre 1 e 8.');
 const lmIn=src.lastMinute&&typeof src.lastMinute==='object'?src.lastMinute:{};
 const lastMinute={enabled:bool(lmIn.enabled,old.lastMinute.enabled),percent:int(lmIn.percent??old.lastMinute.percent,5,70,null),hoursBefore:int(lmIn.hoursBefore??old.lastMinute.hoursBefore,1,12,null)};
 if(lastMinute.percent===null)throw fail('O desconto do "Disponível agora" deve ficar entre 5% e 70%.');
 if(lastMinute.hoursBefore===null)throw fail('O "Disponível agora" vale para horários que começam em 1 a 12 horas.');
 const wlIn=src.waitlist&&typeof src.waitlist==='object'?src.waitlist:{};
 const waitlist={enabled:bool(wlIn.enabled,old.waitlist.enabled),minutes:int(wlIn.minutes??old.waitlist.minutes,10,120,null)};if(waitlist.minutes===null)throw fail('O prazo da lista de espera deve ficar entre 10 e 120 minutos.');
 const spIn=src.split&&typeof src.split==='object'?src.split:{};
 const split={enabled:bool(spIn.enabled,old.split.enabled),hoursBefore:int(spIn.hoursBefore??old.split.hoursBefore,1,48,null),ownerMinutes:int(spIn.ownerMinutes??old.split.ownerMinutes,15,240,null),maxShares:int(spIn.maxShares??old.split.maxShares,2,20,null),onCancel:spIn.onCancel===undefined?old.split.onCancel:String(spIn.onCancel)};
 if(split.hoursBefore===null)throw fail('O prazo para pagar as partes deve ficar entre 1 e 48 horas antes do jogo.');
 if(split.ownerMinutes===null)throw fail('O prazo extra do responsável deve ficar entre 15 e 240 minutos.');
 if(split.maxShares===null)throw fail('Divisão entre 2 e 20 pessoas.');
 if(!['reembolso','credito'].includes(split.onCancel))throw fail('Escolha reembolso ou crédito para a divisão não paga.');
 return {weather:bool(src.weather,old.weather),lastMinute,waitlist,split,theme,accent,template,page,payment:{mode,holdMinutes,provider},instagram,whatsapp,daysAhead,maxSlots,cancel,welcome:textField(src.welcome??old.welcome,400,false),rules:textField(src.rules??old.rules,2000,false),showAddress:bool(src.showAddress,old.showAddress),showPhone:bool(src.showPhone,old.showPhone),logo:old.logo,cover:old.cover};
}

// Imagens pequenas guardadas como data URL (a CSP só permite imagens da própria origem ou data:).
export function normalizeImage(kind,value){
 if(!['logo','cover'].includes(kind))throw fail('Imagem inválida.');
 if(value==='')return '';
 const text=String(value||''),match=text.match(/^data:image\/(png|jpeg|webp);base64,([a-z0-9+/=]+)$/i);
 if(!match)throw fail('Envie uma imagem PNG, JPG ou WEBP.');
 if(text.length>(kind==='logo'?90000:120000))throw fail(kind==='logo'?'Logo muito grande. Use até 60 KB.':'Imagem de capa muito grande. Ela é reduzida automaticamente; tente outra.');
 return text;
}

// Regra aplicada a uma reserva da agenda (horário de Brasília).
export function cancellationFor(policy,booking,now=Date.now()){
 const p=withPortalDefaults({cancel:policy}).cancel,start=Date.parse(`${booking.date}T${booking.start}:00-03:00`),hoursBefore=(start-now)/3600000;
 if(['Cancelado','Estornado'].includes(booking.status))return {allowed:false,reason:'Reserva já cancelada.'};
 if(!(hoursBefore>0))return {allowed:false,reason:'O horário já começou ou passou.'};
 if(!p.allowed)return {allowed:false,reason:'Esta arena não aceita cancelamento pela página. Fale com a arena.'};
 if(hoursBefore<p.untilHours)return {allowed:false,reason:`Cancelamento pela página só até ${p.untilHours}h antes do horário. Fale com a arena.`};
 const paid=booking.status==='Recebido',paidCents=paid?Math.round(Number(booking.value)*100):0;
 const percent=paid&&p.refund!=='sem'&&hoursBefore>=p.refundUntilHours?(p.refund==='integral'?100:p.refundPercent):0;
 return {allowed:true,paid,paidCents,percent,refundCents:Math.round(paidCents*percent/100),hoursBefore:Math.floor(hoursBefore)};
}

export function describePolicy(policy){
 const p=withPortalDefaults({cancel:policy}).cancel;if(!p.allowed)return 'Cancelamento somente com a arena.';
 const until=p.untilHours?`até ${p.untilHours}h antes do horário`:'até o início do horário';
 const refund=p.refund==='sem'?'sem reembolso de valores pagos':`com reembolso ${p.refund==='integral'?'integral':`de ${p.refundPercent}%`} do valor pago se cancelado com ${p.refundUntilHours}h ou mais de antecedência`;
 return `Cancelamento pela página ${until}, ${refund}.`;
}

export function createRefunds(db){
 db.exec(`CREATE TABLE IF NOT EXISTS refund_requests(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,booking_id TEXT NOT NULL UNIQUE,account_id TEXT NOT NULL,amount_cents INTEGER NOT NULL,paid_cents INTEGER NOT NULL,percent INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pendente',reason TEXT NOT NULL DEFAULT '',note TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,resolved_at TEXT,resolved_by TEXT)`);
 // Devolução pelo Mercado Pago: chave única por devolução (reaproveitada nas novas tentativas) e valor já devolvido antes dela.
 const columns=new Set(db.prepare('PRAGMA table_info(refund_requests)').all().map(c=>c.name));
 for(const [name,definition] of [['channel',"TEXT NOT NULL DEFAULT ''"],['payment_id',"TEXT NOT NULL DEFAULT ''"],['refund_key',"TEXT NOT NULL DEFAULT ''"],['base_refunded_cents','INTEGER NOT NULL DEFAULT 0'],['provider_refund_id',"TEXT NOT NULL DEFAULT ''"],['method',"TEXT NOT NULL DEFAULT ''"],['requested_by',"TEXT NOT NULL DEFAULT ''"],['processing_since','TEXT'],['attempts','INTEGER NOT NULL DEFAULT 0'],['last_error',"TEXT NOT NULL DEFAULT ''"]])if(!columns.has(name))db.exec(`ALTER TABLE refund_requests ADD COLUMN ${name} ${definition}`);
 const one=id=>db.prepare('SELECT * FROM refund_requests WHERE id=?').get(id),stamp=()=>new Date().toISOString();
 return {
  // Trava a solicitação para a devolução online. Só uma pessoa consegue iniciar; quem já está em andamento não recomeça.
  startMp:(tenantId,id,actorId,{paymentId,baseRefundedCents,method,channel='mercadopago'})=>{const r=db.prepare("UPDATE refund_requests SET status='processando',channel=?,payment_id=?,base_refunded_cents=CASE WHEN refund_key='' THEN ? ELSE base_refunded_cents END,refund_key=CASE WHEN refund_key='' THEN ? ELSE refund_key END,method=?,requested_by=?,processing_since=?,attempts=0,last_error='' WHERE id=? AND tenant_id=? AND status IN ('pendente','verificar')").run(channel,String(paymentId),baseRefundedCents,randomUUID(),method||'',actorId,stamp(),id,tenantId);if(r.changes!==1)throw fail('Esta solicitação já está em andamento ou foi resolvida. Atualize a página.',409);return one(id);},
  mpDone:(id,{providerRefundId,method,note})=>{const r=db.prepare("UPDATE refund_requests SET status='reembolsado',provider_refund_id=?,method=?,note=?,last_error='',resolved_at=?,resolved_by=requested_by WHERE id=? AND status='processando'").run(String(providerRefundId||''),method||'',String(note||'').slice(0,300),stamp(),id);return r.changes===1?one(id):null;},
  mpSent:(id,providerRefundId)=>db.prepare("UPDATE refund_requests SET provider_refund_id=? WHERE id=? AND status='processando'").run(String(providerRefundId||'').slice(0,120),id),
  mpRejected:(id,message)=>{db.prepare("UPDATE refund_requests SET status='pendente',refund_key='',processing_since=NULL,last_error=? WHERE id=? AND status='processando'").run(String(message).slice(0,300),id);return one(id);},
  mpWait:(id,message,{count=true,max=5}={})=>{db.prepare("UPDATE refund_requests SET attempts=attempts+?,last_error=? WHERE id=? AND status='processando'").run(count?1:0,String(message||'').slice(0,300),id);const row=one(id);if(row?.status==='processando'&&row.attempts>=max){db.prepare("UPDATE refund_requests SET status='verificar' WHERE id=? AND status='processando'").run(id);return one(id);}return row;},
  mpCheck:id=>{db.prepare("UPDATE refund_requests SET status='verificar' WHERE id=? AND status='processando'").run(id);return one(id);},
  processing:()=>db.prepare("SELECT * FROM refund_requests WHERE status='processando'").all(),
  create:({tenantId,bookingId,accountId,amountCents,paidCents,percent,reason})=>{const id=randomUUID();db.prepare('INSERT INTO refund_requests(id,tenant_id,booking_id,account_id,amount_cents,paid_cents,percent,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,tenantId,bookingId,accountId,amountCents,paidCents,percent,reason||'',new Date().toISOString());return id;},
  forBooking:bookingId=>db.prepare('SELECT * FROM refund_requests WHERE booking_id=?').get(bookingId),
  list:tenantId=>db.prepare('SELECT r.*,a.name AS customer_name,a.email AS customer_email FROM refund_requests r JOIN accounts a ON a.id=r.account_id WHERE r.tenant_id=? ORDER BY r.created_at DESC').all(tenantId),
  get:(tenantId,id)=>db.prepare('SELECT * FROM refund_requests WHERE id=? AND tenant_id=?').get(id,tenantId),
  resolve:(tenantId,id,status,actorId,note)=>{if(!['reembolsado','recusado'].includes(status))throw fail('Situação inválida.');const row=db.prepare('SELECT * FROM refund_requests WHERE id=? AND tenant_id=?').get(id,tenantId);if(!row)throw fail('Solicitação não encontrada.',404);if(row.status==='processando')throw fail('A devolução pelo Mercado Pago está em andamento. Aguarde a confirmação.',409);if(!['pendente','verificar'].includes(row.status))throw fail('Esta solicitação já foi resolvida.',409);db.prepare('UPDATE refund_requests SET status=?,note=?,resolved_at=?,resolved_by=? WHERE id=?').run(status,String(note||'').trim().slice(0,300),new Date().toISOString(),actorId,id);return db.prepare('SELECT * FROM refund_requests WHERE id=?').get(id);},
 };
}

// "Disponível agora": percentual de desconto de um horário vago de hoje que começa dentro da janela da arena (0 = sem desconto).
export function lastMinuteFor(config,date,start,now=Date.now()){
 const lm=withPortalDefaults(config).lastMinute;if(!lm.enabled)return 0;
 const today=new Date(now).toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});if(date!==today)return 0;
 const hours=(Date.parse(`${date}T${start}:00-03:00`)-now)/3600000;return hours>0&&hours<=lm.hoursBefore?lm.percent:0;
}
