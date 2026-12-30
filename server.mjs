import {normalizarDocumento,documentoValido,formatarDocumento} from './document.mjs';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,randomUUID,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
import {readFile,mkdir} from 'node:fs/promises';
import path,{dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createSchool} from './school.mjs';
import {modules,moduleMap,settings,openingHours,summarizeReport,lightingCents,classTeacher} from './modules.mjs';
import {findCity} from './geo.mjs';
import {loyaltyConfig,loyaltyOf,normalizeLoyalty} from './loyalty.mjs';
import {migratePayments,createPaymentService} from './payments.mjs';
import {createPixService} from './pixpdv.mjs';
import {importCustomers} from './customer-import.mjs';
import {createCash,CASH_METHODS,toCents} from './cash.mjs';
import {createBookingPayments} from './booking-payments.mjs';
import {importProducts,productSheet} from './product-import.mjs';
import {importStock,stockSheet} from './stock-sheet.mjs';
import {makeXlsx} from './xlsx-write.mjs';
import {normalizeGroup,normalizeProduct,priceLine,orderSubtotal,normalizePdvConfig,ORDER_TYPES,planTables} from './catalog.mjs';
const dayInBrazil=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
const root=dirname(fileURLToPath(import.meta.url));
export function isWithinDirectory(directory,filename,paths=path){
 const relative=paths.relative(paths.resolve(directory),paths.resolve(filename));
 return relative!==''&&relative!=='..'&&!relative.startsWith('..'+paths.sep)&&!paths.isAbsolute(relative);
}
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const money=x=>Math.round(Number(x)*100)/100;
const dayValid=x=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T12:00:00Z'))&&new Date(x+'T12:00:00Z').toISOString().slice(0,10)===x;
const minutes=x=>{if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(x||''))throw fail('Horário inválido.');return Number(x.slice(0,2))*60+Number(x.slice(3));};
const hashPassword=(password,salt=randomBytes(16).toString('hex'))=>salt+':'+scryptSync(password,salt,64).toString('hex');
const verifyPassword=(password,hash)=>{const[salt,expected]=hash.split(':');const bytes=scryptSync(password,salt,64);return timingSafeEqual(bytes,Buffer.from(expected,'hex'));};
// CPF/CNPJ digitado: guarda formatado (000.000.000-00 ou XX.XXX.XXX/XXXX-00). Documento já gravado e não alterado fica como está.
function checkedDocument(value,previous){
 const text=String(value??'').trim();if(!text)return '';
 if(previous!=null&&normalizarDocumento(text)===normalizarDocumento(previous))return String(previous);
 if(!documentoValido(text))throw fail('Informe um CPF ou CNPJ válido.');
 return formatarDocumento(text);
}
// Dados do estabelecimento: formatos de documento, telefone e CEP; cidade conferida na lista oficial do IBGE para a UF.
// O documento aceita CPF, CNPJ numérico e CNPJ alfanumérico; os dígitos só são conferidos quando o documento mudou.
function normalizeCompany(data,old={}){
 const digits=v=>String(v||'').replace(/\D/g,'');
 if(!data.name)throw fail('Informe o nome do centro esportivo.');
 data.document=checkedDocument(data.document,old.document);
 const phone=digits(data.phone);if(data.phone&&(phone.length<10||phone.length>11))throw fail('Informe o telefone com DDD.');if(phone)data.phone='('+phone.slice(0,2)+') '+phone.slice(2,-4)+'-'+phone.slice(-4);
 const zip=digits(data.zip);if(data.zip&&zip.length!==8)throw fail('CEP deve ter 8 dígitos.');if(zip)data.zip=zip.slice(0,5)+'-'+zip.slice(5);
 if(data.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))throw fail('E-mail inválido.');
 if(data.city){if(!data.state)throw fail('Escolha a UF da cidade.');const city=findCity(data.state,data.city);if(!city)throw fail(`Cidade não encontrada em ${data.state}. Confira o nome do município.`);data.city=city.name;}
 return data;
}
export async function createApp({databasePath=join(root,'data','quadrafacil.sqlite'),secureCookies=process.env.NODE_ENV==='production',operationalMode=process.env.QF_MODE==='operational',paymentOptions={},managedAuth=null,managedUsers=null,features=()=>({}),cancelPolicy=()=>null,onlineRefund=null,onReschedule=null,onBookingEvent=null,onOrderItems=null}={}){
 if(databasePath!==':memory:')await mkdir(dirname(databasePath),{recursive:true});
 const db=new DatabaseSync(databasePath);db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
 db.exec(`CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,module TEXT NOT NULL,data TEXT NOT NULL,created_at TEXT NOT NULL,deleted_at TEXT);CREATE INDEX IF NOT EXISTS records_module ON records(module,deleted_at);CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,role TEXT NOT NULL);CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,data TEXT NOT NULL);CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,time TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,module TEXT NOT NULL,record_id TEXT NOT NULL);`);
 db.exec('CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY,name TEXT NOT NULL,module TEXT NOT NULL,content BLOB NOT NULL,created_at TEXT NOT NULL,record_count INTEGER NOT NULL)');
 migratePayments(db);
 operationalMode=operationalMode||db.prepare("SELECT data FROM settings WHERE key='deployment'").get()?.data==='"operational"';
 if(operationalMode&&db.prepare("SELECT data FROM settings WHERE key='demo'").get()?.data==='true'){db.close();throw fail('O banco de demonstração não pode iniciar em modo operacional. Use npm run db:operational.');}
 if(operationalMode)db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('deployment','"operational"');
 // Versões antigas guardavam os dados do estabelecimento em Preferências; agora ficam em Meus Dados.
 {const legacy=JSON.parse(db.prepare("SELECT data FROM settings WHERE key='preferencias'").get()?.data||'null');if(legacy?.name&&!db.prepare("SELECT 1 FROM settings WHERE key='meus-dados'").get()){const {defaultDuration,...company}=legacy;db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('meus-dados',JSON.stringify(company));db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('preferencias',JSON.stringify({defaultDuration:defaultDuration||'60'}));}}
 const userColumns=new Set(db.prepare('PRAGMA table_info(users)').all().map(x=>x.name));
 for(const column of ['created_at','last_login'])if(!userColumns.has(column))db.exec('ALTER TABLE users ADD COLUMN '+column+' TEXT');
 const sessionHash=token=>createHash('sha256').update(token||'').digest('hex');
 const sessions={get:token=>{const row=db.prepare('SELECT user_id AS userId,csrf,expires_at AS expires FROM sessions WHERE token_hash=?').get(sessionHash(token));return row;},set:(token,row)=>db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(sessionHash(token),row.userId,row.csrf,row.expires),delete:token=>db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sessionHash(token))};
 db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
 const attempts=new Map();
 // Fotos de quadras e materiais (mostradas na página de reservas). Guardadas à parte para não pesar as listas.
 db.exec('CREATE TABLE IF NOT EXISTS record_photos(id TEXT PRIMARY KEY,module TEXT NOT NULL,record_id TEXT NOT NULL,position INTEGER NOT NULL,mime TEXT NOT NULL,data BLOB NOT NULL,created_at TEXT NOT NULL);CREATE INDEX IF NOT EXISTS record_photos_record ON record_photos(module,record_id,position)');
 const PHOTO_LIMIT={quadras:4,materiais:2,'produtos-lanchonete':2};
 const photos={
  covers:module=>{const out={};for(const x of db.prepare('SELECT id,record_id FROM record_photos WHERE module=? ORDER BY position,created_at').all(module))out[x.record_id]??=x.id;return out;},
  list:(module,id)=>db.prepare('SELECT id FROM record_photos WHERE module=? AND record_id=? ORDER BY position,created_at').all(module,id).map(x=>x.id),
  file:id=>db.prepare('SELECT module,record_id,mime,data FROM record_photos WHERE id=?').get(String(id)),
  add(module,id,dataUrl){
   if(!PHOTO_LIMIT[module])throw fail('Este cadastro não aceita fotos.');if(!get(module,id))throw fail('Salve o cadastro antes de adicionar fotos.',409);
   const match=String(dataUrl||'').match(/^data:image\/(png|jpeg|webp);base64,([a-z0-9+/=]+)$/i);if(!match)throw fail('Envie uma imagem PNG, JPG ou WEBP.');
   const bytes=Buffer.from(match[2],'base64');if(bytes.length>150000)throw fail('Foto muito grande. Ela é reduzida automaticamente; tente outra.');
   const count=photos.list(module,id).length;if(count>=PHOTO_LIMIT[module])throw fail(`Use até ${PHOTO_LIMIT[module]} fotos por cadastro.`,409);
   const photoId=randomUUID();db.prepare('INSERT INTO record_photos VALUES(?,?,?,?,?,?,?)').run(photoId,module,id,count,'image/'+match[1].toLowerCase(),bytes,new Date().toISOString());return photos.list(module,id);
  },
  remove(module,id,photoId){db.prepare('DELETE FROM record_photos WHERE id=? AND module=? AND record_id=?').run(String(photoId),module,id);return photos.list(module,id);},
 };
 const rows=key=>db.prepare('SELECT * FROM records WHERE module=? AND deleted_at IS NULL ORDER BY created_at DESC').all(key).map(r=>({id:r.id,...JSON.parse(r.data),createdAt:r.created_at}));
 const publicUsers=()=>managedUsers?managedUsers():db.prepare('SELECT id,name,email,role,created_at AS createdAt,last_login AS lastLogin FROM users ORDER BY name').all();
 const get=(key,id)=>rows(key).find(r=>r.id===id);
 const put=(key,id,data)=>{const{createdAt,...clean}=data;db.prepare('INSERT INTO records(id,module,data,created_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,deleted_at=NULL').run(id,key,JSON.stringify(clean),createdAt||new Date().toISOString());};
 const audit=(actor,action,key,id)=>db.prepare('INSERT INTO audit(time,actor,action,module,record_id) VALUES(?,?,?,?,?)').run(new Date().toISOString(),actor,action,key,id);
 let depth=0;// Transações aninhadas viram SAVEPOINT: o bloco externo continua "tudo ou nada".
const transaction=fn=>{if(depth){const point='sp'+depth;db.exec('SAVEPOINT '+point);depth++;try{const v=fn();db.exec('RELEASE '+point);return v;}catch(e){db.exec('ROLLBACK TO '+point);db.exec('RELEASE '+point);throw e;}finally{depth--;}}
 depth++;db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}finally{depth--;}};
 // Caixa e recebimentos no balcão (cash.mjs). O módulo Caixa desligado no /admin dispensa o caixa aberto.
 const cash=createCash({db,get,rows,put,fail,enabled:()=>features().caixa!==false});
 // Pedido (sale=true): produto sem controle de estoque não mexe no saldo; "vender sem estoque" do PDV permite ficar negativo.
 const adjustStock=(id,amount,sale=false)=>{const p=get('produtos-lanchonete',id);if(!p)throw fail('Produto não encontrado.');if(sale&&p.stockControl==='Não')return;const stock=Number(p.stock||0)+amount;if(stock<0&&!(sale&&amount<0&&pdvConfig().allowNegativeStock))throw fail('Estoque insuficiente para '+p.name+'.',409);put('produtos-lanchonete',id,{...p,stock});};
 const syncLedger=(key,id,data)=>{
  // Pacote de crédito: recebido = crédito liberado ao cliente; cancelado/estornado depois = crédito retirado.
  if(key==='cobrancas-avulso'&&Number(data.packageCredit)>0&&data.customerId){const cid='pacote-'+id,rid='pacote-estorno-'+id,day=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
   if(data.status==='Recebido'){if(!get('creditos',cid))put('creditos',cid,{customerId:data.customerId,date:day,value:money(data.packageCredit),kind:'Entrada',notes:('Pacote: '+(data.name||'')).slice(0,1000)});}
   else if(get('creditos',cid)&&!get('creditos',rid))put('creditos',rid,{customerId:data.customerId,date:day,value:money(data.packageCredit),kind:'Uso',notes:('Pacote cancelado: '+(data.name||'')).slice(0,1000)});}
  if(!['agenda','pedidos-lanchonete','cobrancas-avulso','cobrancas-socios','cobrancas-agenda','mensalidades-aulas','cobrancas-aulas','cotas-reserva'].includes(key))return;
  const ledgerId='recebimento-'+id;
  if(data.status==='Recebido'){
   if(key==='agenda'||key==='cotas-reserva')try{onBookingEvent?.('paid',{...data,id},{module:key});}catch{}
   // Booking charges and the booking itself must not generate duplicate receipts.
   if(key==='agenda'&&data.receivedChargeId)return;
   // Recebida no balcão: cada parte recebida já virou lançamento próprio (caixa-...).
   if(key==='agenda'&&data.counterPaid>0)return;
   // Valor dividido entre os jogadores: cada parte paga já é um lançamento próprio (recebimento-cota-...).
   if(key==='agenda'&&data.splitPaid>0)return;
   if(key==='cotas-reserva'){
    const booking=get('agenda',data.bookingId);
    if(booking&&!['Cancelado','Estornado'].includes(booking.status)){
     const paid=rows('cotas-reserva').filter(x=>x.bookingId===booking.id&&(x.id===id||x.status==='Recebido')).reduce((n,x)=>n+Math.round(Number(x.value)*100),0)+Math.round(Number(booking.counterPaid||0)*100);
     put('agenda',booking.id,{...booking,splitPaid:paid/100,status:paid>=Math.round(Number(booking.value)*100)?'Recebido':booking.status});
    }
   }
   if(key==='cobrancas-agenda'){
    const booking=get('agenda',data.bookingId);
    if(booking.status==='Cancelado')throw fail('A reserva está cancelada.',409);
    if(booking.status==='Recebido'&&booking.receivedChargeId!==id)throw fail('Esta reserva já foi recebida. Não duplique o recebimento.',409);
    if(rows('cobrancas-agenda').some(x=>x.id!==id&&x.bookingId===data.bookingId&&x.status==='Recebido'))throw fail('Esta reserva já possui uma cobrança recebida.',409);
    if(booking.counterPaid>0||booking.splitPaid>0)throw fail('Esta reserva já tem uma parte recebida. Receba o restante pela Agenda.',409);
    if(money(data.value)!==money(booking.value))throw fail('Esta versão aceita apenas o recebimento integral da reserva.');
    put('agenda',booking.id,{...booking,status:'Recebido',receivedChargeId:id});
   }
   if(key==='agenda'&&rows('cobrancas-agenda').some(x=>x.bookingId===id&&x.status==='Recebido'))throw fail('Esta reserva já possui uma cobrança recebida.',409);
   put('lancamentos',ledgerId,{name:data.name||`${moduleMap[key].title} · ${data.date||data.dueDate||''}`,value:data.value,date:data.date||new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}),kind:'Receita',status:'Recebido',sourceModule:key,sourceId:id});
  }else{const old=get('lancamentos',ledgerId);if(old)put('lancamentos',ledgerId,{...old,status:'Cancelado'});
   if(key==='cobrancas-agenda'){const booking=get('agenda',data.bookingId);if(booking?.receivedChargeId===id){const{receivedChargeId,...rest}=booking;put('agenda',booking.id,{...rest,status:'Pendente'});}}
  }
 };
 // Fidelidade: saldo de pontos do cliente e troca por crédito (atômica, saldo conferido dentro da transação).
 const loyaltySettings=()=>loyaltyConfig(JSON.parse(db.prepare("SELECT data FROM settings WHERE key='fidelidade'").get()?.data||'{}'));
 const loyaltyData=()=>({agenda:rows('agenda'),clientes:rows('clientes'),creditos:rows('creditos')});
 const loyalty=customerId=>{const cfg=loyaltySettings();return {config:cfg,...loyaltyOf(loyaltyData(),cfg,customerId)};};
 const redeemPoints=(customerId,user)=>transaction(()=>{
  const c=get('clientes',customerId);if(!c)throw fail('Cliente não encontrado.',404);
  const l=loyalty(customerId);if(!l.config.enabled)throw fail('O programa de pontos está desligado.',409);
  if(l.balance<l.config.redeemPoints)throw fail(`São precisos ${l.config.redeemPoints} pontos; o saldo é ${l.balance}.`,409);
  const id='resgate-'+randomUUID();put('creditos',id,{customerId,date:new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}),value:money(l.config.redeemValue),kind:'Entrada',points:l.config.redeemPoints,notes:`Troca de ${l.config.redeemPoints} pontos (${user?.name||'cliente'})`});
  audit(user?.id||'sistema','loyalty_redeem','creditos',id);return loyalty(customerId);
 });
 // Código curto de indicação do cliente (gerado uma vez).
 const referralCode=customerId=>{const c=get('clientes',customerId);if(!c)throw fail('Cliente não encontrado.',404);if(typeof c.refCode==='string'&&c.refCode)return c.refCode;
  const taken=new Set(rows('clientes').map(x=>x.refCode).filter(x=>typeof x==='string')),abc='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let code;do{code=Array.from(randomBytes(6),x=>abc[x%abc.length]).join('');}while(taken.has(code));
  const {id,createdAt,...data}=c;put('clientes',customerId,{...data,refCode:code,createdAt});return code;};
 // Cupom pode ser usado agora? Devolve o motivo em texto ou '' se pode. Usos = pedidos distintos não cancelados.
 const couponProblem=(c,{customerId,courtId,order,value,ignore})=>{
  if(!c||c.status!=='Ativo')return 'Cupom inválido ou encerrado.';
  const day=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
  if(c.validFrom&&day<c.validFrom)return 'Este cupom ainda não está valendo.';
  if(c.validUntil&&day>c.validUntil)return 'Este cupom venceu.';
  if(c.courtId&&courtId&&c.courtId!==courtId)return 'Este cupom não vale para esta quadra.';
  if(Number(c.minValue)>0&&value!=null&&Number(value)<Number(c.minValue))return `Cupom válido para reservas a partir de R$ ${Number(c.minValue).toFixed(2).replace('.',',')}.`;
  const used=rows('agenda').filter(x=>x.id!==ignore&&x.coupon?.code===c.code&&!['Cancelado','Estornado'].includes(x.status)&&(!order||(x.coupon.order||x.id)!==order));
  if(Number(c.maxUses)>0&&new Set(used.map(x=>x.coupon.order||x.id)).size>=Number(c.maxUses))return 'Este cupom já atingiu o limite de usos.';
  if(c.perPlayer!=='Sem limite'&&customerId&&used.some(x=>x.customerId===customerId))return 'Você já usou este cupom.';
  return '';
 };
 // Bloqueio de horário (manutenção/evento) que cobre a quadra nessa data e faixa de horário; null se livre.
 const blockAt=(courtId,date,start,end)=>rows('bloqueios-agenda').find(x=>(!x.courtId||x.courtId===courtId)&&date>=x.date&&date<=(x.until||x.date)&&minutes(start)<minutes(x.end)&&minutes(end)>minutes(x.start))||null;
 // Remarcar: muda data, quadra e horário mantendo valor, pagamentos e divisão. Mesmas regras de conflito da agenda.
 function reschedule(id,input,user){
  return transaction(()=>{
   const b=get('agenda',id);if(!b)throw fail('Reserva não encontrada.',404);if(['Cancelado','Estornado'].includes(b.status))throw fail('A reserva está cancelada.',409);
   const date=String(input.date||''),courtId=String(input.courtId||b.courtId),start=String(input.start||'');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw fail('Escolha a nova data.');
   const length=minutes(b.end)-minutes(b.start),endMin=minutes(start)+length;if(endMin>24*60)throw fail('O horário passa da meia-noite.');
   const end=String(Math.floor(endMin/60)).padStart(2,'0')+':'+String(endMin%60).padStart(2,'0');
   if(date===b.date&&courtId===b.courtId&&start===b.start)throw fail('Escolha uma data, quadra ou horário diferente.');
   const hours=openingHours(rows('horarios'),date);if(hours.closed)throw fail('O centro está fechado neste dia.');
   if(minutes(start)%30||minutes(start)<minutes(hours.start)||endMin>minutes(hours.end))throw fail('O novo horário deve respeitar o funcionamento e os intervalos de 30 minutos.');
   const court=get('quadras',courtId);if(!court||court.status!=='Ativo')throw fail('A quadra está inativa.');
   const linked=new Set([courtId]);for(const x of rows('bloqueios-quadras')){if(x.primaryCourtId===courtId)linked.add(x.secondaryCourtId);if(x.secondaryCourtId===courtId)linked.add(x.primaryCourtId);}
   if(rows('agenda').some(x=>x.id!==id&&!['Cancelado','Estornado'].includes(x.status)&&linked.has(x.courtId)&&x.date===date&&minutes(start)<minutes(x.end)&&endMin>minutes(x.start)))throw fail('Já existe uma reserva para esta quadra nesse horário.',409);
   school.assertFree(linked,date,start,end);
   const blocked=blockAt(courtId,date,start,end);if(blocked)throw fail(`Horário bloqueado: ${blocked.kind} · ${blocked.name}.`,409);
   const from=`${b.date.split('-').reverse().join('/')} ${b.start} (${get('quadras',b.courtId)?.name||'Quadra'})`,stamp=new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
   const {id:_,createdAt,...data}=b,tariff=courtId===b.courtId?data.tariffId:'';
   put('agenda',id,{...data,courtId,date,start,end,tariffId:tariff,rescheduled:[...(b.rescheduled||[]),{from:{date:b.date,start:b.start,courtId:b.courtId},at:new Date().toISOString(),by:user.name||''}].slice(-10),notes:`${b.notes||''}${b.notes?' · ':''}Remarcada de ${from} por ${user.name||'arena'} em ${stamp}`.slice(0,1000),createdAt});
   audit(user.id,'reschedule','agenda',id);
   const moved=get('agenda',id);try{onReschedule?.({booking:moved,from:{date:b.date,start:b.start,courtId:b.courtId,court:get('quadras',b.courtId)?.name||''},court:court.name});}catch{}
   return moved;
  });
 }
 const pdvConfig=()=>normalizePdvConfig(JSON.parse(db.prepare("SELECT data FROM settings WHERE key='pdv-config'").get()?.data||'{}'));
 const validate=(key,input,old,ctx={})=>{
  const def=moduleMap[key];if(!def)throw fail('Módulo não encontrado.',404);
  const d={};
  for(const f of def.fields){
   let value=input[f.key]??old?.[f.key]??(f.type==='select'?(f.emptyLabel?'':f.options[0]):f.type==='number'?0:'');
   if(f.type==='json'){d[f.key]=value===''||value==null?(old?.[f.key]??[]):value;continue;}
   if(f.type==='multi'){
    if(value==='')value=[];
    if(!Array.isArray(value)||value.some(x=>!f.options.includes(x)))throw fail('Seleção inválida para '+f.label+'.');
    d[f.key]=[...new Set(value)];continue;
   }
   if(f.type==='checkbox'){d[f.key]=value===true||value==='on'||value==='true';continue;}
   if(f.type==='items'){
    if(!Array.isArray(value)||!value.length||value.length>100)throw fail('Adicione entre 1 e 100 itens ao pedido.');
    // Cada linha pode dizer de quem é (comanda com várias pessoas).
    const who=v=>String(v||'').replace(/\s+/g,' ').trim().slice(0,40);
    // Preço sempre do cadastro. Linha já gravada (mesmo id e produto) mantém o preço da época; só a quantidade pode mudar.
    const used=new Set();
    d.items=value.map(item=>{
     if(!item||typeof item!=='object')throw fail('Item inválido.');
     const prev=item.id&&old?.items?.find(x=>x.id===item.id&&x.productId===item.productId);
     if(prev){const quantity=Number(item.quantity);if(!Number.isInteger(quantity)||quantity<=0||quantity>10000)throw fail('Quantidade de produto inválida.');used.add(prev.id);return{...prev,quantity,person:item.person===undefined?prev.person||'':who(item.person)};}
     // Parte paga separada de outro pedido: mantém preço e escolhas da linha original.
     const split=item.id&&ctx.splitFrom?.items?.find(x=>x.id===item.id&&x.productId===item.productId);
     if(split){const quantity=Number(item.quantity);if(!Number.isInteger(quantity)||quantity<=0||quantity>split.quantity)throw fail('Quantidade de produto inválida.');const id=randomUUID();used.add(id);return{...split,id,quantity,person:split.person||''};}
     const product=get('produtos-lanchonete',item.productId);if(!product)throw fail('Produto inválido.');
     let line;try{line=priceLine(product,item,gid=>{const g=get('grupos-complementos',gid);return g&&g.status!=='Inativo'?g:null;});}catch(e){throw fail(e.message,e.status||400);}
     const legacy=!item.id&&old?.items?.find(x=>!x.id&&x.productId===product.id&&!x.options?.length);if(legacy)line.unitPrice=legacy.unitPrice;
     let id=/^[a-zA-Z0-9-]{8,64}$/.test(String(item.id||''))&&!used.has(item.id)&&!old?.items?.some(x=>x.id===item.id)?String(item.id):randomUUID();used.add(id);
     return{id,...line,person:who(item.person)};
    });continue;
   }
   if(f.type==='rentals'){
    if(value==='')value=[];
    if(!Array.isArray(value)||value.length>20)throw fail('Materiais inválidos.');
    const merged=new Map(),previous=new Map((old?.[f.key]||[]).map(x=>[x.materialId,x]));
    for(const item of value){const material=get('materiais',item?.materialId),quantity=Number(item?.quantity);if(!material||!Number.isInteger(quantity)||quantity<1||quantity>100)throw fail('Material inválido.');if(!previous.has(material.id)&&material.status==='Inativo')throw fail(material.name+' está inativo.');merged.set(material.id,(merged.get(material.id)||0)+quantity);}
    d[f.key]=[...merged].map(([id,quantity])=>{const material=get('materiais',id),kept=previous.get(id);return {materialId:id,name:material.name,quantity,unitValue:kept?kept.unitValue:money(material.value||0)};});continue;
   }
   if(typeof value==='object')throw fail('Formato inválido para '+f.label+'.');
   if(f.type==='money'||f.type==='number'){
    if(value==='')value=0;value=Number(value);
    if(!Number.isFinite(value)||value<0||value>1e9)throw fail('Valor inválido para '+f.label+'.');
    if(f.type==='money')value=money(value);
   }else value=String(value).trim();
   if(f.required&&(value===''||value==null))throw fail(f.label+' é obrigatório.');
   if(typeof value==='string'&&value.length>(f.max||5000))throw fail('Texto muito longo para '+f.label+'.');
   if(f.type==='date'&&value&&!dayValid(value))throw fail('Data inválida para '+f.label+'.');
   if(f.type==='time'&&value)minutes(value);
   if(f.type==='email'&&value&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))throw fail('E-mail inválido.');
   if(f.key==='document')value=checkedDocument(value,old?.document);
   if(f.type==='select'&&!(value===''&&f.emptyLabel)&&!f.options.includes(value))throw fail('Opção inválida para '+f.label+'.');
   if(f.type==='ref'&&value&&!get(f.ref,value))throw fail('Referência inválida: '+f.label+'.');
   d[f.key]=value;
  }
  if(d.status==='Estornado'&&old?.status!=='Estornado')throw fail('Estornos online são confirmados exclusivamente pela API do provedor.');
  if(d.start&&d.end&&minutes(d.start)>=minutes(d.end))throw fail('O horário final deve ser posterior ao inicial.');
  if(key==='bloqueios-quadras'){
   if(d.primaryCourtId===d.secondaryCourtId)throw fail('Selecione duas quadras diferentes.');
   if(rows(key).some(x=>x.id!==old?.id&&((x.primaryCourtId===d.primaryCourtId&&x.secondaryCourtId===d.secondaryCourtId)||(x.primaryCourtId===d.secondaryCourtId&&x.secondaryCourtId===d.primaryCourtId))))throw fail('Este bloqueio já está cadastrado.',409);
   const bookings=rows('agenda').filter(x=>x.status!=='Cancelado');
   if(bookings.some(a=>a.courtId===d.primaryCourtId&&bookings.some(b=>b.courtId===d.secondaryCourtId&&a.date===b.date&&minutes(a.start)<minutes(b.end)&&minutes(a.end)>minutes(b.start))))throw fail('Existem reservas conflitantes entre essas quadras.',409);
  }
  if(key==='tarifas'&&d.status!=='Inativo'){
   const durationOf=x=>!x.duration||x.duration==='Todas'?'':x.duration,modalityOf=x=>x.modality||x.kind||'Avulsa',daysOf=x=>x.days?.length?x.days:null;
   const clash=rows('tarifas').find(x=>x.id!==old?.id&&x.status!=='Inativo'&&x.courtId===d.courtId&&(x.kind||'Avulsa')===(d.kind||'Avulsa')&&modalityOf(x)===modalityOf(d)&&(!durationOf(x)||!durationOf(d)||durationOf(x)===durationOf(d))&&(!daysOf(x)||!daysOf(d)||daysOf(x).some(day=>daysOf(d).includes(day)))&&minutes(d.start)<minutes(x.end)&&minutes(d.end)>minutes(x.start));
   if(clash)throw fail(`Já existe a tarifa "${clash.name}" para esta quadra em dia e horário que se sobrepõem (${clash.start}–${clash.end}). Ajuste os dias ou o horário.`,409);
  }
  if(key==='agenda'){
   const hours=openingHours(rows('horarios'),d.date);
   if(hours.closed)throw fail('O centro está fechado neste dia.');
   if(minutes(d.start)%30||minutes(d.end)%30||minutes(d.start)<minutes(hours.start)||minutes(d.end)>minutes(hours.end))throw fail('A reserva deve respeitar o horário de funcionamento e os intervalos de 30 minutos.');
   const court=get('quadras',d.courtId);if(court.status!=='Ativo')throw fail('A quadra está inativa.');
   if(d.tariffId){const rate=get('tarifas',d.tariffId);if(rate.courtId!==d.courtId)throw fail('A tarifa não pertence à quadra selecionada.');if(rate.status!=='Ativo'||minutes(d.start)<minutes(rate.start)||minutes(d.end)>minutes(rate.end))throw fail('A tarifa não está disponível neste horário.');const pct=Number.isInteger(d.promo?.percent)&&d.promo.percent>0&&d.promo.percent<=70?d.promo.percent:0;d.value=money(rate.value*(minutes(d.end)-minutes(d.start))/60*(100-pct)/100+lightingCents(court,minutes(d.start),minutes(d.end))/100+(d.materials||[]).reduce((n,x)=>n+x.unitValue*x.quantity,0));}
   // Cupom: só em reservas com tarifa (valor calculado pelo sistema). Regras checadas quando o cupom entra na reserva.
   if(d.coupon&&typeof d.coupon==='object'&&!Array.isArray(d.coupon)&&d.coupon.code&&d.status!=='Cancelado'){
    if(!d.tariffId)throw fail('Cupom vale só para reservas com tarifa.');
    const code=String(d.coupon.code).toUpperCase().trim(),fresh=old?.coupon?.code!==code,c=rows('cupons').find(x=>x.code===code),order=String(d.coupon.order||old?.coupon?.order||'').slice(0,80);
    if(fresh){const err=couponProblem(c,{customerId:d.customerId,courtId:d.courtId,order,value:d.value,ignore:old?.id});if(err)throw fail(err,409);}
    const kind=fresh?c.kind:old.coupon.kind,amount=Number(fresh?c.amount:old.coupon.amount),off=money(Math.min(d.value,kind==='Percentual'?d.value*amount/100:amount));
    d.coupon={code,order,kind,amount,discount:off};d.value=money(d.value-off);
   }else if(!d.coupon?.code)d.coupon=null;
   // Estoque de materiais: soma o que já está alugado em reservas que se sobrepõem no mesmo dia (quantidade 0 = sem limite).
   if(d.status!=='Cancelado')for(const item of d.materials||[]){const material=get('materiais',item.materialId),stock=Number(material?.quantity)||0;if(!stock)continue;
    const used=rows('agenda').filter(x=>x.id!==old?.id&&x.status!=='Cancelado'&&x.date===d.date&&minutes(d.start)<minutes(x.end)&&minutes(d.end)>minutes(x.start)).reduce((n,x)=>n+((x.materials||[]).find(m=>m.materialId===item.materialId)?.quantity||0),0);
    if(used+item.quantity>stock)throw fail(`${material.name}: restam ${Math.max(0,stock-used)} disponíveis nesse horário.`,409);}
   const linked=new Set([d.courtId]);for(const block of rows('bloqueios-quadras')){
    if(block.primaryCourtId===d.courtId)linked.add(block.secondaryCourtId);
    if(block.secondaryCourtId===d.courtId)linked.add(block.primaryCourtId);
   }
   if(d.status!=='Cancelado'&&rows('agenda').some(x=>x.id!==old?.id&&x.status!=='Cancelado'&&linked.has(x.courtId)&&x.date===d.date&&minutes(d.start)<minutes(x.end)&&minutes(d.end)>minutes(x.start)))throw fail('Já existe uma reserva para esta quadra nesse horário.',409);
   // Horário de turma: vale para reserva nova ou que mudou de lugar; as antigas continuam editáveis.
   if(d.status!=='Cancelado'&&(!old||old.status==='Cancelado'||['courtId','date','start','end'].some(k=>d[k]!==old[k])))school.assertFree(linked,d.date,d.start,d.end);
   const blocked=d.status!=='Cancelado'&&blockAt(d.courtId,d.date,d.start,d.end);if(blocked)throw fail(`Horário bloqueado: ${blocked.kind} · ${blocked.name}.`,409);
  }
  if(key==='cobrancas-avulso'){
   if(d.packageId&&!(old&&old.packageId===d.packageId)){const pkg=get('pacotes',d.packageId);if(!pkg||pkg.status!=='Ativo')throw fail('Pacote inativo ou inexistente.');d.packageCredit=money(pkg.credit);if(!Number(input.value))d.value=money(pkg.value);}
   else d.packageCredit=d.packageId?old.packageCredit:0;
  }
  if(key==='cupons'){
   d.code=String(d.code).toUpperCase().replace(/\s+/g,'');if(!/^[A-Z0-9_-]{3,30}$/.test(d.code))throw fail('Código do cupom: 3 a 30 letras, números, - ou _.');
   if(rows('cupons').some(x=>x.id!==old?.id&&x.code===d.code))throw fail('Já existe um cupom com este código.',409);
   if(!(Number(d.amount)>0)||(d.kind==='Percentual'&&Number(d.amount)>100))throw fail(d.kind==='Percentual'?'Desconto: de 1 a 100%.':'Informe o valor do desconto.');
   if(!Number.isInteger(Number(d.maxUses))||Number(d.maxUses)<0)throw fail('Limite de usos inválido.');
   if(d.validFrom&&d.validUntil&&d.validUntil<d.validFrom)throw fail('A validade final não pode ser antes da inicial.');
  }
  if(key==='quadras'){
   if(d.capacity!=null&&d.capacity!==''&&Number(d.capacity)!==0&&(!Number.isInteger(Number(d.capacity))||Number(d.capacity)<1||Number(d.capacity)>200))throw fail('Capacidade: informe quantos jogadores cabem (1 a 200).');
   if(d.lighting==='Sim'&&Number(d.lightFee)>0&&!d.lightFrom)throw fail('Informe a partir de que horas a luz é cobrada.');
   if(d.lighting!=='Sim'){d.lightFee=0;d.lightFrom='';}
  }
  if(key==='bloqueios-agenda'){
   if(minutes(d.start)>=minutes(d.end))throw fail('O início do bloqueio deve ser antes do fim.');
   if(d.until&&d.until<d.date)throw fail('A data final não pode ser antes da inicial.');
   if(d.until&&(Date.parse(d.until)-Date.parse(d.date))/86400000>366)throw fail('Bloqueie no máximo um ano de cada vez.');
   if(d.courtId&&!get('quadras',d.courtId))throw fail('Quadra não encontrada.');
   const clash=rows('agenda').filter(x=>!['Cancelado','Estornado'].includes(x.status)&&x.date>=d.date&&x.date<=(d.until||d.date)&&(!d.courtId||x.courtId===d.courtId)&&minutes(d.start)<minutes(x.end)&&minutes(d.end)>minutes(x.start));
   if(clash.length)throw fail(`Existem ${clash.length} ${clash.length===1?'reserva':'reservas'} neste período (${clash.slice(0,3).map(x=>x.date.split('-').reverse().join('/')+' '+x.start).join(', ')}${clash.length>3?'…':''}). Remarque ou cancele antes de bloquear.`,409);
  }
  if(key==='escolinha'&&d.capacity&&!Number.isInteger(d.capacity))throw fail('Vagas devem ser inteiras.');
  // Turma: o professor vem do cadastro; o nome fica gravado junto. Nome digitado que bate com um cadastro é ligado a ele.
  if(key==='escolinha'){
   const teacher=classTeacher(d,rows('professores'));
   if(teacher&&teacher.status==='Inativo'&&teacher.id!==classTeacher(old,rows('professores'))?.id)throw fail('O professor '+teacher.name+' está inativo.');
   d.teacher=teacher?teacher.name:String(typeof d.teacher==='string'?d.teacher:'').trim().slice(0,200);d.teacherId=teacher?.id||'';
   if(!d.teacher&&!old)throw fail('Escolha o professor da turma.');
   school.validateClass(d,old);
  }
  if(key==='matriculas'){d.guardianDocument=checkedDocument(d.guardianDocument,old?.guardianDocument);school.validateEnrollment(d,old);}
  if(key==='frequencias'&&!old&&rows('frequencias').some(x=>x.registrationId===d.registrationId&&x.date===d.date))throw fail('A presença deste aluno neste dia já foi lançada.',409);
  if(key==='matriculas'&&d.status==='Ativo'){
   const c=get('escolinha',d.classId),enrolled=rows('matriculas').filter(x=>x.classId===d.classId&&x.status==='Ativo'&&x.id!==old?.id);
   if(enrolled.some(x=>x.customerId===d.customerId))throw fail('O aluno já está matriculado nesta turma.',409);
   if(c.capacity&&enrolled.length>=c.capacity)throw fail('A turma atingiu o limite de vagas.',409);
  }
  if(key==='grupos-complementos'){try{Object.assign(d,normalizeGroup({...d,repeat:d.repeat}));}catch(e){throw fail(e.message);}d.repeat=d.repeat?'Sim':'Não';}
  if(key==='produtos-lanchonete'){try{Object.assign(d,normalizeProduct(d,{groupExists:id=>!!get('grupos-complementos',id)}));}catch(e){throw fail(e.message);}}
  if(key==='pedidos-lanchonete'){
   const subtotal=orderSubtotal(d.items);
   if(!ORDER_TYPES.includes(d.orderType))d.orderType='Balcão';
   if(d.orderType==='Comanda'){
    // Comanda por número (1 a 999) ou pelo nome da pessoa ("João", "Mesa do fundo").
    const raw=String(d.comanda||'').replace(/\s+/g,' ').trim();
    if(/^\d+$/.test(raw)){const n=Number(raw);if(n<1||n>999)throw fail('Comanda por número vai de 1 a 999.');d.comanda=String(n);}
    else{if(raw.length<2||raw.length>30)throw fail('Informe o número da comanda ou um nome de 2 a 30 letras.');d.comanda=raw;}
    const same=x=>String(x.comanda||'').toLocaleLowerCase('pt-BR')===d.comanda.toLocaleLowerCase('pt-BR');
    if(d.status==='Aberto'&&rows('pedidos-lanchonete').some(x=>x.id!==old?.id&&x.status==='Aberto'&&x.orderType==='Comanda'&&same(x)))throw fail(`A comanda ${d.comanda} já está aberta em outro pedido.`,409);
   }else d.comanda='';
   if(d.orderType==='Mesa'&&!d.tableId)throw fail('Escolha a mesa.');
   d.person=String(d.person||'').replace(/\s+/g,' ').trim();if(d.person.length>40)throw fail('Nome da pessoa: até 40 letras.');
   if(d.serviceFee>subtotal)throw fail('Taxa de serviço maior que o pedido.');
   d.surchargeReason=d.surcharge?String(d.surchargeReason||'').slice(0,80):'';if(d.surcharge>subtotal*10+1000)throw fail('Acréscimo muito alto. Confira o valor.');
   if(d.discount>subtotal+d.serviceFee+d.surcharge)throw fail('Desconto maior que o total do pedido.');
   // Desconto do atendente tem limite nas configurações do PDV; o administrador pode mais.
   if(ctx.role&&ctx.role!=='Administrador'&&d.discount>(old?.discount||0)){const max=money(subtotal*pdvConfig().discountMax/100);if(d.discount>max)throw fail(`Seu desconto máximo é ${pdvConfig().discountMax}% (R$ ${max.toFixed(2).replace('.',',')}). Peça ao administrador.`,403);}
   d.value=money(subtotal+d.serviceFee+d.surcharge-d.discount);
  }
  return d;
 };
 // Mesa fica Ocupada enquanto houver pedido aberto nela (mesa Inativa não muda).
 const syncTable=tableId=>{const t=get('mesas-lanchonete',tableId);if(!t||t.status==='Inativa')return;const status=rows('pedidos-lanchonete').some(x=>x.tableId===tableId&&x.status==='Aberto')?'Ocupada':'Livre';if(t.status!==status)put('mesas-lanchonete',tableId,{...t,status});};
 const CHARGE_MODULES=['cobrancas-socios','cobrancas-avulso','cobrancas-agenda','mensalidades-aulas','cobrancas-aulas'];
 const chargePayer=(key,d)=>{const customerId=key==='cobrancas-socios'?get('socios',d.memberId)?.customerId:key==='cobrancas-avulso'?d.customerId:key==='cobrancas-agenda'?get('agenda',d.bookingId)?.customerId:get('matriculas',d.registrationId)?.customerId;return get('clientes',customerId)?.name||'';};
 const chargeLabel=(key,d)=>{const who=chargePayer(key,d),name=String(d.name||'');return ({'cobrancas-socios':'Sócio','cobrancas-avulso':'Cobrança','cobrancas-agenda':'Reserva','mensalidades-aulas':'Aulas','cobrancas-aulas':'Aulas'})[key]+' · '+name+(who&&!name.includes(who)?' · '+who:'');};
 const saveRecord=(key,input,id=randomUUID(),ctx={})=>{
  const old=get(key,id);if(old?.sourceId)throw fail('Recebimento automático: altere o registro de origem.',409);
  const d=validate(key,input,old,ctx);
  const onlineLocked=old&&key!=='contas-bancarias'&&payments.protectedRecord(key,id);
  if(key==='cobrancas-agenda'&&!old&&payments.protectedRecord('agenda',d.bookingId))throw fail('A reserva está vinculada a cobrança online. Consulte o financeiro.',409);
  if(onlineLocked&&moduleMap[key].fields.some(field=>field.key!=='notes'&&JSON.stringify(d[field.key])!==JSON.stringify(old[field.key]??d[field.key])))throw fail('Registro vinculado a cobrança online ou conta de recebimento. Consulte o financeiro antes de alterar.',409);
  if(key==='produtos-lanchonete'&&old)d.stock=old.stock;
  if(key==='estoque-lanchonete'){
   if(!Number.isInteger(d.quantity)||d.quantity<1)throw fail('Quantidade deve ser um inteiro positivo.');
   if(old)adjustStock(old.productId,(old.kind==='Entrada'?-1:1)*old.quantity);
   adjustStock(d.productId,(d.kind==='Entrada'?1:-1)*d.quantity);
  }
  if(key==='pedidos-lanchonete'){
   if(old&&old.status!=='Cancelado')for(const item of old.items)adjustStock(item.productId,item.quantity,true);
   if(d.status!=='Cancelado')for(const item of d.items)adjustStock(item.productId,-item.quantity,true);
  }
  if(key==='cobrancas-agenda'&&old?.status==='Recebido'&&old.bookingId!==d.bookingId)throw fail('Uma cobrança recebida não pode ser transferida para outra reserva.',409);
  if(key==='agenda'&&old&&(old.counterPaid>0||old.cancel)){
   // Situação de reserva com recebimento no balcão muda só por "Receber" e "Cancelar reserva".
   if(d.status!==old.status&&!(old.counterPaid>0&&['Pendente','Recebido'].includes(d.status)))throw fail('Use os botões Receber e Cancelar reserva da agenda para mudar o pagamento desta reserva.',409);
   for(const k of ['counterPaid','cancel'])if(old[k]!=null)d[k]=old[k];
   if(old.counterPaid>0&&!['Cancelado','Estornado'].includes(old.status)){if(d.value<old.counterPaid)throw fail(`Já foram recebidos R$ ${old.counterPaid.toFixed(2).replace('.',',')} desta reserva. O valor não pode ficar menor.`,409);d.status=d.value<=old.counterPaid?'Recebido':'Pendente';}
  }
  // Reserva com o valor dividido: quadra, data, horário e valor ficam fixos (as partes já foram calculadas e podem estar pagas).
  if(key==='agenda'&&old?.split){
   d.split=old.split;if(old.splitPaid!=null)d.splitPaid=old.splitPaid;
   for(const field of ['courtId','date','start','end','value'])if(JSON.stringify(d[field])!==JSON.stringify(old[field]))throw fail('O valor desta reserva foi dividido entre os jogadores. Para mudar quadra, horário ou valor, cancele e faça uma nova reserva.',409);
   if(d.status!==old.status)throw fail('Use o botão Cancelar reserva da agenda: ele trata as partes já pagas pelos jogadores.',409);
  }
  if(key==='agenda'&&old?.status==='Recebido'&&!(old.counterPaid>0)){
   for(const field of ['courtId','customerId','date','start','end','value','status'])if(d[field]!==old[field])throw fail('A reserva já foi recebida. Alterações financeiras exigem estorno, indisponível nesta versão.',409);
   if(old.receivedChargeId)d.receivedChargeId=old.receivedChargeId;
  }
  // Cobranças (sócios, avulsas, aulas): "Receber" entra no caixa com a forma de pagamento; a receita continua no lançamento recebimento-...
  if(CHARGE_MODULES.includes(key)&&old&&!onlineLocked){
   if(old.status==='Recebido'&&d.status==='Recebido')for(const k of ['payment','receivedAt','receivedBy'])if(old[k]!=null)d[k]=old[k];
   if(d.status==='Recebido'&&old.status!=='Recebido'&&ctx.payment&&ctx.user){cash.record(ctx.user,{kind:'recebimento',method:ctx.payment.method,amountCents:Math.round(d.value*100),sourceModule:key,sourceId:id,description:chargeLabel(key,d),changeCents:ctx.payment.change||0,ledger:false});Object.assign(d,{payment:ctx.payment.method,receivedAt:new Date().toISOString(),receivedBy:String(ctx.user.name||'').slice(0,100)});}
   if(old.status==='Recebido'&&d.status!=='Recebido'&&ctx.user){const net=cash.forSource(key,id).reduce((n,m)=>n+m.signedCents,0);if(net>0)cash.record(ctx.user,{kind:'devolucao',method:old.payment||'Dinheiro',amountCents:net,sourceModule:key,sourceId:id,description:'Recebimento desfeito · '+chargeLabel(key,old),ledger:false});}
  }
  // PDV e pedidos recebidos pela tela entram no caixa (a receita continua no lançamento recebimento-...).
  if(key==='pedidos-lanchonete'&&ctx.user&&!onlineLocked){
   const label=(d.orderType==='Comanda'?'Comanda '+(/^\d+$/.test(d.comanda)?'nº '+d.comanda:d.comanda):d.orderType==='Mesa'?(get('mesas-lanchonete',d.tableId)?.name||'Mesa'):d.orderType||'Balcão')+(d.person?' · '+d.person:''),who=get('clientes',d.customerId)?.name;
   if(d.status==='Recebido'&&old?.status!=='Recebido'){d.payment||='Dinheiro';cash.record(ctx.user,{kind:'recebimento',method:d.payment,amountCents:Math.round(d.value*100),sourceModule:key,sourceId:id,description:'PDV · '+label+(who?' · '+who:''),ledger:false});}
   if(old?.status==='Recebido'&&d.status!=='Recebido'&&cash.forSource(key,id).length)cash.record(ctx.user,{kind:'devolucao',method:old.payment||'Dinheiro',amountCents:Math.round(old.value*100),sourceModule:key,sourceId:id,description:'Pedido desfeito · '+label,ledger:false});
  }
  put(key,id,{...d,createdAt:old?.createdAt});if(!onlineLocked)syncLedger(key,id,d);
  if(key==='escolinha'&&old?.status==='Inativo'&&d.status!=='Inativo')school.classReactivated(id);
  if(['matriculas','escolinha','planos-aulas'].includes(key)&&ctx.user)school.generate(true);
  // Professor: turmas marcadas no cadastro passam para ele, as desmarcadas ficam sem professor e o nome acompanha a mudança.
  if(key==='professores'){
   const chosen=input.classIds,classes=rows('escolinha');
   if(chosen!==undefined&&(!Array.isArray(chosen)||chosen.some(x=>!classes.some(c=>c.id===x))))throw fail('Turma inválida.');
   const before=rows('professores').flatMap(x=>x.id!==id?[x]:old?[{...x,name:old.name}]:[]);
   for(const c of classes){
    const own=!!old&&classTeacher(c,before)?.id===id,want=chosen?chosen.includes(c.id):own;
    if(want?(c.teacherId!==id||c.teacher!==d.name):own)put('escolinha',c.id,{...c,teacherId:want?id:'',teacher:want?d.name:''});
   }
  }
  if(key==='agenda'&&ctx?.user&&old&&!['Cancelado','Estornado'].includes(old.status)&&d.status==='Cancelado')try{onBookingEvent?.('cancelled',{...d,id},{});}catch{}
  if(key==='pedidos-lanchonete')for(const tableId of new Set([d.tableId,old?.tableId].filter(Boolean)))syncTable(tableId);
  // Itens novos com setor de preparo (cozinha, bar) viram via de preparo. Parte paga separada não imprime de novo.
  if(key==='pedidos-lanchonete'&&d.status!=='Cancelado'&&!ctx.splitFrom){
   const before=x=>old&&old.status!=='Cancelado'?(old.items.find(y=>y.id===x.id)?.quantity||0):0;
   const added=d.items.map(x=>({...x,quantity:x.quantity-before(x),sector:get('produtos-lanchonete',x.productId)?.sector||'Nenhum'})).filter(x=>x.quantity>0&&x.sector!=='Nenhum');
   if(added.length)try{onOrderItems?.({...d,id,tableName:d.tableId?get('mesas-lanchonete',d.tableId)?.name||'':''},added,ctx.user?.name||'');}catch{}
  }
  return{id,...d};
 };
 // Pagar parte: tira as quantidades escolhidas do pedido aberto e grava um pedido "Recebido" com elas.
 // Taxa de serviço e desconto são divididos na proporção do valor. Tudo numa transação (caixa fechado desfaz).
 const payPart=(orderId,input,user)=>{
  const o=get('pedidos-lanchonete',orderId);if(!o)throw fail('Pedido não encontrado.',404);
  if(o.status!=='Aberto')throw fail('Só dá para pagar parte de um pedido aberto.',409);
  if(payments.protectedRecord('pedidos-lanchonete',orderId))throw fail('Pedido vinculado a cobrança online.',409);
  const wanted=new Map();for(const x of Array.isArray(input.items)?input.items:[]){const q=Number(x?.quantity);if(!Number.isInteger(q)||q<0)throw fail('Quantidade inválida.');if(q)wanted.set(String(x.id),(wanted.get(String(x.id))||0)+q);}
  if(!wanted.size)throw fail('Escolha o que vai ser pago agora.');
  const part=[],rest=[];
  for(const line of o.items){const q=wanted.get(line.id)||0;if(q>line.quantity)throw fail(`Quantidade maior que a lançada em ${line.name||'um item'}.`);wanted.delete(line.id);if(q)part.push({id:line.id,productId:line.productId,quantity:q});if(line.quantity-q>0)rest.push({id:line.id,productId:line.productId,quantity:line.quantity-q});}
  if(wanted.size)throw fail('Item não encontrado no pedido.');
  if(!rest.length)throw fail('Isso é o pedido inteiro. Use "Fechar e receber".');
  const subtotal=orderSubtotal(o.items),partSub=orderSubtotal(part.map(x=>({...o.items.find(y=>y.id===x.id),quantity:x.quantity}))),share=subtotal?partSub/subtotal:0;
  const fee=Math.round((o.serviceFee||0)*share*100)/100,discount=Math.round((o.discount||0)*share*100)/100,surcharge=Math.round((o.surcharge||0)*share*100)/100;
  const payment=CASH_METHODS.includes(input.payment)?input.payment:'Dinheiro',ctx={role:user.role,user};
  const remaining=saveRecord('pedidos-lanchonete',{...o,items:rest,serviceFee:money((o.serviceFee||0)-fee),discount:money((o.discount||0)-discount),surcharge:money((o.surcharge||0)-surcharge)},o.id,ctx);
  const person=String(input.person||'').replace(/\s+/g,' ').trim().slice(0,40);
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
  const paid=saveRecord('pedidos-lanchonete',{orderType:o.orderType,comanda:o.orderType==='Comanda'?o.comanda:'',tableId:o.tableId||'',customerId:o.customerId||'',person:person||o.person||'',date:today,items:part,serviceFee:fee,discount,surcharge,surchargeReason:surcharge?o.surchargeReason||'':'',payment,status:'Recebido',notes:'Parte paga separada do pedido '+orderId.slice(0,8)},randomUUID(),{...ctx,role:'Administrador',splitFrom:o});
  return{paid,remaining};
 };
 const seed=()=>{
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
  const courts=['Quadra Areia 1','Quadra Areia 2','Quadra Society'];
  for(const[name,index]of courts.map((n,i)=>[n,i]))put('quadras','demo-quadra-'+index,{name,floor:index===2?'Sintético':'Areia',sport:index===2?'Futebol Society':'Beach Tennis',covered:index===0?'Sim':'Não',position:index+1,online:'Sim',status:'Ativo'});
  for(let i=0;i<6;i++)put('clientes','demo-cliente-'+i,{name:'Cliente Demonstração '+(i+1),kind:'Pessoa física',email:`cliente${i+1}@example.com`,phone:'',city:'Cidade exemplo',state:'SP'});
  put('contas-bancarias','demo-conta',{name:'Caixa do centro',status:'Ativo'});
  put('categorias-produtos-lanchonete','demo-categoria',{name:'Bebidas',status:'Ativo'});
  put('produtos-lanchonete','demo-produto',{name:'Água mineral 500 ml',categoryId:'demo-categoria',cost:2,value:5,stock:30,minimum:5,status:'Ativo'});
  put('mesas-lanchonete','demo-mesa',{name:'Mesa 01',status:'Livre'});
  for(let i=0;i<28;i++){
   const date=new Date(today+'T12:00:00Z');date.setUTCDate(date.getUTCDate()-i);const day=date.toISOString().slice(0,10);
   const data={courtId:'demo-quadra-'+(i%3),customerId:'demo-cliente-'+(i%6),date:day,start:'18:00',end:'19:00',value:120+i%4*20,kind:'Avulsa',status:i%5?'Recebido':'Pendente'};
   put('agenda','demo-reserva-'+i,data);syncLedger('agenda','demo-reserva-'+i,data);
   if(i%4===0)put('lancamentos','demo-despesa-'+i,{name:'Despesa de demonstração',value:45,date:day,kind:'Despesa',status:'Recebido',accountId:'demo-conta'});
  }
  db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('preferencias',JSON.stringify({defaultDuration:'60'}));db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('meus-dados',JSON.stringify({name:'Centro Esportivo Demonstração'}));
  db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('demo','true');
 };
 const payments=createPaymentService({db,get,rows,put,syncLedger,transaction,audit,...paymentOptions});
 const school=createSchool({db,rows,get,put,fail,transaction,audit,save:(key,data,id)=>saveRecord(key,data,id),enabled:()=>features().aulas!==false});
 const bookings=createBookingPayments({db,get,rows,put,cash,fail,transaction,audit,policy:cancelPolicy,onlineRefund,onCancelled:(booking,reason)=>onBookingEvent?.('cancelled',booking,{reason}),onPaid:booking=>onBookingEvent?.('paid',booking,{module:'agenda'})});
 const pix=createPixService({db,get,put,syncLedger,transaction,audit,config:paymentOptions.pixConfig||(()=>({})),fetchImpl:paymentOptions.fetchImpl,onLatePayment:paymentOptions.onLatePayment});
 const readBody=async req=>{let body='';for await(const chunk of req){body+=chunk;if(body.length>256000)throw fail('Requisição muito grande.',413);}try{const value=JSON.parse(body||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw fail('JSON inválido.');return value;}catch{throw fail('JSON inválido.');}};
 const json=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(body));};
 const server=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  try{
   const url=new URL(req.url,'http://localhost'),path=url.pathname;
   if(path.startsWith('/api/')){
    if(path==='/api/webhooks/mercadopago'&&req.method==='POST'){json(res,200,await payments.webhook(req,url,await readBody(req)));return;}
    if(!['GET','POST','PUT','DELETE'].includes(req.method))throw fail('Método não permitido.',405);
    if(req.method!=='GET'&&req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`&&req.headers.origin!==`https://${req.headers.host}`)throw fail('Origem não autorizada.',403);
    const cookie=req.headers.cookie?.match(/(?:^|;\s*)qf_session=([a-f0-9]+)/)?.[1];let session=sessions.get(cookie);
    if(session&&session.expires<Date.now()){sessions.delete(cookie);session=null;}
    let user=session&&publicUsers().find(x=>x.id===session.userId);
    if(managedAuth){const trusted=await managedAuth(req);user=trusted?.user;session=trusted?{csrf:trusted.csrf}:null;}
    if(managedAuth&&['/api/setup','/api/login','/api/logout'].includes(path))throw fail('Use o acesso central da plataforma.',403);
    if(path==='/api/session'&&req.method==='GET'){json(res,200,{user:user||null,csrf:user?session.csrf:null,needsSetup:!managedAuth&&publicUsers().length===0,operationalMode,managed:!!managedAuth});return;}
    if((path==='/api/setup'||path==='/api/login')&&req.method==='POST'){
     const input=await readBody(req),email=String(input.email||'').trim().toLowerCase(),password=String(input.password||'');
     let found;
     if(path==='/api/setup'){
      if(operationalMode&&input.demo===true)throw fail('O modo operacional não permite criar dados fictícios.');
      if(publicUsers().length)throw fail('O acesso inicial já foi criado.',409);
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<10||password.length>200||!String(input.name||'').trim())throw fail('Informe nome, e-mail válido e senha de 10 a 200 caracteres.');
      transaction(()=>{const id=randomUUID();db.prepare('INSERT INTO users(id,name,email,password,role,created_at,last_login) VALUES(?,?,?,?,?,?,?)').run(id,String(input.name).slice(0,100),email,hashPassword(password),'Administrador',new Date().toISOString(),new Date().toISOString());if(input.demo===true)seed();found=publicUsers().find(x=>x.id===id);});
     }else{
      const key=req.socket.remoteAddress;let attempt=attempts.get(key);if(!attempt||attempt.until<Date.now())attempt={count:0,until:Date.now()+15*60*1000};
      if(attempt.count>=10)throw fail('Muitas tentativas. Aguarde 15 minutos.',429);
      const stored=db.prepare('SELECT * FROM users WHERE email=?').get(email);
      if(!stored||password.length>200||!verifyPassword(password,stored.password)){attempt.count++;attempts.set(key,attempt);throw fail('E-mail ou senha incorretos.',401);}
      attempts.delete(key);db.prepare('UPDATE users SET last_login=? WHERE id=?').run(new Date().toISOString(),stored.id);found=publicUsers().find(x=>x.id===stored.id);
     }
     if(cookie)sessions.delete(cookie);
     const token=randomBytes(32).toString('hex'),csrf=randomBytes(24).toString('hex');sessions.set(token,{userId:found.id,csrf,expires:Date.now()+8*60*60*1000});
     res.setHeader('Set-Cookie',`qf_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secureCookies?'; Secure':''}`);json(res,200,{user:found,csrf});return;
    }
    if(!user)throw fail('Entre para continuar.',401);
    if(req.method!=='GET'&&req.headers['x-csrf-token']!==session.csrf)throw fail('Sessão inválida. Atualize a página.',403);
    if(path==='/api/logout'&&req.method==='POST'){sessions.delete(cookie);res.setHeader('Set-Cookie','qf_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');json(res,200,{ok:true});return;}
    if(path==='/api/bootstrap'&&req.method==='GET'){
     try{transaction(()=>school.generate());}catch(error){console.error('Mensalidades de aulas:',error.message);}
     const records=Object.fromEntries(modules.map(x=>[x.key,x.key==='usuarios'?(user.role==='Administrador'?publicUsers():[]):rows(x.key)]));
     const preferences=Object.fromEntries(db.prepare('SELECT * FROM settings').all().map(x=>[x.key,JSON.parse(x.data)]));
     preferences['pdv-config']=pdvConfig();preferences['pdv-idle-image']=db.prepare("SELECT id FROM record_photos WHERE module='pdv' AND record_id='idle'").get()?.id||null;
     json(res,200,{records,settings:preferences,user,operationalMode,paymentConfig:payments.status(),invoices:payments.list(),paymentEvents:user.role==='Administrador'?payments.history():[],reportFiles:db.prepare('SELECT id,name,module,created_at AS createdAt,record_count AS count FROM reports ORDER BY created_at DESC').all()});return;
    }
    if(user.role==='Consulta'&&req.method!=='GET')throw fail('Sua permissão permite apenas consulta.',403);
    const photoFile=path.match(/^\/api\/photos\/file\/([a-zA-Z0-9-]+)$/);if(photoFile&&req.method==='GET'){const row=photos.file(photoFile[1]);if(!row)throw fail('Foto não encontrada.',404);res.writeHead(200,{'Content-Type':row.mime,'Cache-Control':'private, max-age=86400'});res.end(Buffer.from(row.data));return;}
    const photoCovers=path.match(/^\/api\/photos\/(quadras|materiais|produtos-lanchonete)$/);if(photoCovers&&req.method==='GET'){json(res,200,photos.covers(photoCovers[1]));return;}
    const photoRoute=path.match(/^\/api\/photos\/(quadras|materiais|produtos-lanchonete)\/([a-zA-Z0-9-]+)(?:\/([a-zA-Z0-9-]+))?$/);
    if(photoRoute){const [,module,id,photoId]=photoRoute;if(req.method==='GET'&&!photoId){json(res,200,photos.list(module,id));return;}
     if(req.method==='POST'&&!photoId){const input=await readBody(req);const list=photos.add(module,id,input.dataUrl);audit(user.id,'photo_add',module,id);json(res,201,list);return;}
     if(req.method==='DELETE'&&photoId){const list=photos.remove(module,id,photoId);audit(user.id,'photo_remove',module,id);json(res,200,list);return;}
     throw fail('Método inválido.',405);}
    if(path==='/api/finance/config'){
     if(req.method==='GET'){json(res,200,payments.status());return;}
     if(req.method!=='PUT')throw fail('Método inválido.',405);
     if(user.role!=='Administrador')throw fail('Apenas administradores podem configurar o financeiro.',403);
     json(res,200,payments.saveSettings(await readBody(req),user.id));return;
    }
    if(path==='/api/finance/verify'&&req.method==='POST'){if(user.role!=='Administrador')throw fail('Apenas administradores podem validar a integração.',403);json(res,200,await payments.verifyConnection(user.id));return;}
    if(path==='/api/payments/checkout'&&req.method==='POST'){const input=await readBody(req);json(res,201,await payments.createCheckout(input.module,input.recordId,user.id));return;}
    if(path==='/api/payments/reconcile'&&req.method==='POST'){const input=await readBody(req);json(res,200,await payments.reconcile(input.paymentId,user.id));return;}
    const loyal=path.match(/^\/api\/loyalty\/([a-zA-Z0-9-]{1,80})(\/redeem)?$/);
    if(loyal){if(!loyal[2]&&req.method==='GET'){if(!get('clientes',loyal[1]))throw fail('Cliente não encontrado.',404);json(res,200,loyalty(loyal[1]));return;}
     if(loyal[2]&&req.method==='POST'){if(user.role==='Consulta')throw fail('Sem permissão.',403);json(res,200,redeemPoints(loyal[1],user));return;}}
    if(path.startsWith('/api/school/')&&req.method==='POST'){
     const input=await readBody(req),action=path.slice('/api/school/'.length);
     if(action==='roll'){json(res,200,school.roll(input,user));return;}
     if(action==='lesson'){json(res,200,school.lesson(input,user));return;}
     if(action==='billing'){if(user.role!=='Administrador')throw fail('Apenas administradores podem mudar a geração das mensalidades.',403);json(res,200,transaction(()=>school.setAuto(input.auto===true)));return;}
     throw fail('Rota não encontrada.',404);
    }
    if(path.startsWith('/api/settings/')&&req.method==='PUT'){
     if(user.role!=='Administrador')throw fail('Apenas administradores podem alterar configurações.',403);
     const key=path.split('/')[3],def=settings.find(x=>x.key===key);if(!def)throw fail('Configuração não encontrada.',404);
     const input=await readBody(req),data={};for(const field of def.fields){const value=String(input[field.key]||'').slice(0,5000);if(field.options&&!(value===''&&field.emptyLabel)&&!field.options.includes(value))throw fail('Opção inválida para '+field.label+'.');data[field.key]=value.trim();}
     if(key==='fidelidade')try{normalizeLoyalty(data);}catch(e){throw fail(e.message);}
     if(key==='meus-dados')normalizeCompany(data,JSON.parse(db.prepare("SELECT data FROM settings WHERE key='meus-dados'").get()?.data||'{}'));
     db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(key,JSON.stringify(data));json(res,200,{ok:true});return;
    }
    if(path==='/api/reports'&&req.method==='POST'){
     const input=await readBody(req),def=moduleMap[input.module];
     if(!def||!['agenda','creditos','socios','escolinha','pedidos-lanchonete'].includes(def.key))throw fail('Selecione um relatório disponível.');
     for(const key of ['from','to'])if(input[key]&&!dayValid(input[key]))throw fail('Período inválido.');
     if(input.from&&input.to&&input.from>input.to)throw fail('Período inválido.');
     for(const key of ['statuses','kinds','origins'])if(input[key]&&(!Array.isArray(input[key])||input[key].some(x=>typeof x!=='string')))throw fail('Filtro inválido.');
     const records=rows(def.key).filter(row=>{const receipt=get('lancamentos','recebimento-'+row.id);const date=input.dateSource==='receipt'?(receipt?.createdAt||row.date||row.dueDate||row.createdAt||'').slice(0,10):(row.date||row.dueDate||row.createdAt||'').slice(0,10);return (!input.from||date>=input.from)&&(!input.to||date<=input.to)&&(!input.statuses||input.statuses.includes(row.status||'Ativo'))&&(!input.kinds||input.kinds.includes(row.kind))&&(!input.origins||input.origins.includes('system'));});
     const quote=value=>{let text=String(value??'');if(/^[=+\-@\t\r]/.test(text))text="'"+text;return '\"'+text.replaceAll('\"','\"\"')+'\"';};
     const fields=def.columns.map(key=>def.fields.find(f=>f.key===key)||{key,label:key});
     const lines=[fields.map(f=>quote(f.label)).join(';'),...records.map(row=>fields.map(f=>{const value=f.type==='rentals'?(row[f.key]||[]).map(x=>x.quantity+'x '+x.name).join(', '):f.type==='ref'?get(f.ref,row[f.key])?.name||'':f.type==='money'?Number(row[f.key]||0).toFixed(2).replace('.',','):row[f.key];return quote(value);}).join(';'))];
     if(input.mode==='summary'){lines.length=0;lines.push(['Situação','Quantidade','Total (R$)'].map(quote).join(';'));for(const group of summarizeReport(records))lines.push([group.status,group.count,group.value.toFixed(2).replace('.',',')].map(quote).join(';'));}
     const content=Buffer.from('\uFEFF'+lines.join('\r\n'),'utf8'),id=randomUUID(),name=def.key+'-'+new Date().toISOString().slice(0,10)+'.csv';
     db.prepare('INSERT INTO reports VALUES(?,?,?,?,?,?)').run(id,name,def.key,content,new Date().toISOString(),records.length);audit(user.id,'generate','reports',id);
     json(res,201,{id,name,count:records.length});return;
    }
    const reportMatch=path.match(/^\/api\/reports\/([a-f0-9-]+)$/);
    if(reportMatch){
     const report=db.prepare('SELECT * FROM reports WHERE id=?').get(reportMatch[1]);if(!report)throw fail('Arquivo não encontrado.',404);
     if(req.method==='GET'){res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="'+report.name+'"','Cache-Control':'no-store'});res.end(Buffer.from(report.content));return;}
     if(req.method==='DELETE'){db.prepare('DELETE FROM reports WHERE id=?').run(report.id);json(res,200,{ok:true});return;}
     throw fail('Método não permitido.',405);
    }
    if(path==='/api/memberships/generate'&&req.method==='POST'){
     const input=await readBody(req),period=String(input.period||'');
     if(!/^\d{4}-\d{2}$/.test(period)||!dayValid(period+'-01'))throw fail('Selecione um mês válido.');
     const result=transaction(()=>{let created=0,skipped=0;
      const maxDay=new Date(Number(period.slice(0,4)),Number(period.slice(5,7)),0).getDate();
      for(const member of rows('socios').filter(x=>x.status==='Ativo')){
       const id='mensalidade-'+member.id+'-'+period;
       if(get('cobrancas-socios',id)){skipped++;continue;}
       const dueDay=Math.min(maxDay,Math.max(1,Math.trunc(Number(member.dueDay)||1)));
       saveRecord('cobrancas-socios',{memberId:member.id,name:'Mensalidade '+period+' · '+member.name,value:member.value,dueDate:period+'-'+String(dueDay).padStart(2,'0'),status:'Pendente'},id);
       audit(user.id,'create','cobrancas-socios',id);created++;
      }return{created,skipped};
     });json(res,200,result);return;
    }
    // Caixa: situação, abrir, suprimento/sangria, fechar e histórico.
    if(path.startsWith('/api/cash')){
     if(path==='/api/cash'&&req.method==='GET'){json(res,200,{...cash.status(),history:cash.history()});return;}
     const session=path.match(/^\/api\/cash\/sessions\/([a-f0-9-]{36})$/);if(session&&req.method==='GET'){json(res,200,cash.session(session[1]));return;}
     const action=path.match(/^\/api\/cash\/(open|move|close)$/);if(!action||req.method!=='POST')throw fail('Rota não encontrada.',404);
     const input=await readBody(req),result=transaction(()=>cash[action[1]](user,input));audit(user.id,'cash_'+action[1],'caixa',result.id);json(res,200,result);return;
    }
    // Reserva: pagamento (resumo e receber no balcão) e cancelamento com devolução/crédito.
    const bookingAction=path.match(/^\/api\/agenda\/([a-zA-Z0-9-]+)\/(payment|receive|cancel|reschedule)$/);
    if(bookingAction){const[,bookingId,action]=bookingAction;
     if(action==='payment'&&req.method==='GET'){json(res,200,bookings.preview(bookingId));return;}
     if(req.method!=='POST')throw fail('Método inválido.',405);
     const input=await readBody(req);json(res,200,action==='reschedule'?reschedule(bookingId,input,user):action==='receive'?bookings.receive(bookingId,input,user):bookings.cancel(bookingId,input,user));return;
    }
    // PDV: pagar só uma parte do pedido aberto (alguém paga o que consumiu). A parte vira um pedido recebido.
    const splitAction=path.match(/^\/api\/pedidos-lanchonete\/([a-zA-Z0-9-]+)\/pagar-parte$/);
    if(splitAction&&req.method==='POST'){const input=await readBody(req);const result=transaction(()=>payPart(splitAction[1],input,user));audit(user.id,'pay_part','pedidos-lanchonete',result.paid.id);json(res,200,result);return;}
    // PDV: configurações (engrenagem) e imagem da tela "Caixa livre".
    if(path==='/api/pdv/config'){
     if(req.method==='GET'){json(res,200,pdvConfig());return;}
     if(req.method!=='PUT')throw fail('Método inválido.',405);
     if(user.role!=='Administrador')throw fail('Apenas administradores podem alterar as configurações do PDV.',403);
     let data;try{data=normalizePdvConfig(await readBody(req));}catch(e){throw fail(e.message);}
     db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('pdv-config',JSON.stringify(data));audit(user.id,'save','pdv-config','pdv');json(res,200,data);return;
    }
    // Gerador de mesas: cria de uma vez as que faltam na sequência.
    if(path==='/api/pdv/tables'&&req.method==='POST'){
     const input=await readBody(req);
     const result=transaction(()=>{
      const plan=planTables(input,rows('mesas-lanchonete').map(x=>x.name));
      for(const x of plan.filter(x=>!x.exists)){const saved=saveRecord('mesas-lanchonete',{name:x.name,status:'Livre',notes:''});audit(user.id,'create','mesas-lanchonete',saved.id);}
      return{created:plan.filter(x=>!x.exists).map(x=>x.name),existing:plan.filter(x=>x.exists).map(x=>x.name)};
     });
     json(res,201,result);return;
    }
    if(path==='/api/pdv/idle-image'){
     if(user.role!=='Administrador')throw fail('Apenas administradores podem trocar a imagem do PDV.',403);
     if(req.method==='DELETE'){db.prepare("DELETE FROM record_photos WHERE module='pdv' AND record_id='idle'").run();json(res,200,{image:null});return;}
     if(req.method!=='PUT')throw fail('Método inválido.',405);
     const input=await readBody(req),match=String(input.dataUrl||'').match(/^data:image\/(png|jpeg|webp);base64,([a-z0-9+/=]+)$/i);if(!match)throw fail('Envie uma imagem PNG, JPG ou WEBP.');
     const bytes=Buffer.from(match[2],'base64');if(bytes.length>180000)throw fail('Imagem muito grande. Ela é reduzida automaticamente; tente outra.');
     const photoId=randomUUID();transaction(()=>{db.prepare("DELETE FROM record_photos WHERE module='pdv' AND record_id='idle'").run();db.prepare('INSERT INTO record_photos VALUES(?,?,?,?,?,?,?)').run(photoId,'pdv','idle',0,'image/'+match[1].toLowerCase(),bytes,new Date().toISOString());});
     audit(user.id,'photo_add','pdv','idle');json(res,200,{image:photoId});return;
    }
    if(path==='/api/customers/import'&&req.method==='POST'){
     const input=await readBody(req);
     if(!Array.isArray(input.records)||!input.records.length||input.records.length>1000)throw fail('Envie entre 1 e 1000 clientes por vez.');
     if(input.records.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw fail('Linhas inválidas.');
     const dryRun=input.dryRun===true,run=()=>importCustomers({rows:input.records,existing:rows('clientes'),update:input.update===true,dryRun,save:(data,id)=>{const saved=saveRecord('clientes',data,id);audit(user.id,id?'import_update':'import','clientes',saved.id);return saved;}});
     json(res,dryRun?200:201,dryRun?run():transaction(run));return;
    }
    // Planilha do estoque: exportar com o saldo atual e importar a quantidade nova.
    if(path==='/api/products/stock-sheet'&&req.method==='GET'){
     const file=makeXlsx(stockSheet({products:rows('produtos-lanchonete'),categories:rows('categorias-produtos-lanchonete')}));
     res.writeHead(200,{'content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','content-disposition':`attachment; filename="estoque-${dayInBrazil()}.xlsx"`,'cache-control':'no-store'});res.end(file);return;
    }
    if(path==='/api/products/sheet'&&req.method==='GET'){
     const file=makeXlsx(productSheet({products:rows('produtos-lanchonete'),categories:rows('categorias-produtos-lanchonete'),groups:rows('grupos-complementos')}));
     res.writeHead(200,{'content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','content-disposition':`attachment; filename="produtos-${dayInBrazil()}.xlsx"`,'cache-control':'no-store'});res.end(file);return;
    }
    if(path==='/api/products/stock'&&req.method==='POST'){
     const input=await readBody(req);
     if(!Array.isArray(input.records)||!input.records.length||input.records.length>500||input.records.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw fail('Envie entre 1 e 500 linhas por vez.');
     const dryRun=input.dryRun===true,undo=new Error('conferência'),store=key=>(data,id)=>{const saved=saveRecord(key,data,id);audit(user.id,id?'import_update':'import',key,saved.id);return saved;};let result;
     try{transaction(()=>{result=importStock({records:input.records,products:rows('produtos-lanchonete'),date:dayInBrazil(),transaction,saveMovement:store('estoque-lanchonete'),saveProduct:store('produtos-lanchonete')});if(dryRun)throw undo;});}catch(e){if(e!==undo)throw e;}
     json(res,dryRun?200:201,result);return;
    }
    if(path==='/api/products/import'&&req.method==='POST'){
     const input=await readBody(req);
     const list=input.groups??[];
     if(!Array.isArray(input.records)||!Array.isArray(list)||!input.records.length&&!list.length||input.records.length>500||list.length>500)throw fail('Importe entre 1 e 500 produtos por envio.');
     if([...input.records,...list].some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw fail('Linhas inválidas.');
     // A conferência grava de verdade e desfaz tudo no fim: aponta os mesmos erros que a importação daria.
     const dryRun=input.dryRun===true,undo=new Error('conferência');let result;
     try{transaction(()=>{result=importProducts({products:input.records,groups:list,rows,transaction,update:input.update===true,overwrite:input.overwrite===true,save:(key,data,id)=>{const saved=saveRecord(key,data,id);audit(user.id,id?'import_update':'import',key,saved.id);return saved;}});if(dryRun)throw undo;});}catch(e){if(e!==undo)throw e;}
     json(res,dryRun?200:201,result);return;
    }
    // Cobrança: situação do pagamento e "Receber" (dinheiro com troco, Pix ou cartão), integral, pelo caixa.
    const chargeAction=path.match(/^\/api\/records\/([a-z-]+)\/([a-zA-Z0-9-]+)\/(payment|receive)$/);
    if(chargeAction&&CHARGE_MODULES.includes(chargeAction[1])){const[,key,id,action]=chargeAction;
     const info=()=>{const row=get(key,id);if(!row)throw fail('Cobrança não encontrada.',404);return {status:row.status,valueCents:Math.round(Number(row.value||0)*100),payer:chargePayer(key,row),payment:row.payment||'',receivedAt:row.receivedAt||'',receivedBy:row.receivedBy||'',movements:cash.forSource(key,id),online:payments.protectedRecord(key,id),cashOpen:!!cash.current(),cashRequired:cash.enabled()};};
     if(action==='payment'&&req.method==='GET'){json(res,200,info());return;}
     if(action!=='receive'||req.method!=='POST')throw fail('Método inválido.',405);
     const input=await readBody(req);
     const change=transaction(()=>{
      const row=get(key,id);if(!row)throw fail('Cobrança não encontrada.',404);
      if(row.status!=='Pendente')throw fail(row.status==='Recebido'?'Esta cobrança já foi recebida.':'Esta cobrança não está pendente.',409);
      if(payments.protectedRecord(key,id))throw fail('Esta cobrança tem um pagamento online vinculado. Consulte em Pagamentos Online.',409);
      if(key==='cobrancas-agenda'&&payments.protectedRecord('agenda',row.bookingId))throw fail('A reserva tem um pagamento online vinculado. Consulte em Pagamentos Online.',409);
      const method=String(input.method||'');if(!CASH_METHODS.includes(method))throw fail('Escolha a forma de pagamento.');
      const value=Math.round(Number(row.value||0)*100);if(value<1)throw fail('A cobrança está sem valor.');
      let change=0;if(method==='Dinheiro'&&input.given!==''&&input.given!=null){const given=toCents(input.given);if(!Number.isInteger(given)||given<value)throw fail('O valor entregue é menor que o valor da cobrança.');change=given-value;}
      const {id:_,createdAt,...data}=row;saveRecord(key,{...data,status:'Recebido'},id,{role:user.role,user,payment:{method,change}});audit(user.id,'receive',key,id);return change;
     });
     json(res,200,{...info(),changeCents:change});return;
    }
    const match=path.match(/^\/api\/records\/([a-z-]+)(?:\/([a-zA-Z0-9-]+))?$/);
    if(!match)throw fail('Rota não encontrada.',404);
    const[,key,id]=match;if(!moduleMap[key])throw fail('Módulo não encontrado.',404);
    if(key==='usuarios'){
     if(managedAuth&&req.method!=='GET')throw fail('Gerencie os acessos pela plataforma.',403);
     if(user.role!=='Administrador')throw fail('Apenas administradores podem gerenciar usuários.',403);
     if(req.method==='GET'){json(res,200,publicUsers());return;}
     const input=req.method==='DELETE'?{}:await readBody(req);
     const result=transaction(()=>{
      const old=id&&db.prepare('SELECT * FROM users WHERE id=?').get(id);if(id&&!old)throw fail('Usuário não encontrado.',404);
      if(old?.role==='Administrador'&&(req.method==='DELETE'||input.role!=='Administrador')&&publicUsers().filter(x=>x.role==='Administrador').length===1)throw fail('Mantenha pelo menos um administrador.',409);
      if(req.method==='DELETE'){if(id===user.id)throw fail('Você não pode excluir seu próprio acesso.',409);db.prepare('DELETE FROM users WHERE id=?').run(id);return{ok:true};}
      if(!['POST','PUT'].includes(req.method))throw fail('Método inválido.',405);
      const email=String(input.email||'').trim().toLowerCase();if(!input.name||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!['Administrador','Atendente','Consulta'].includes(input.role))throw fail('Dados de usuário inválidos.');
      if((!old||input.password)&& (String(input.password||'').length<10||String(input.password).length>200))throw fail('Use uma senha de 10 a 200 caracteres.');
      if(publicUsers().some(x=>x.email===email&&x.id!==id))throw fail('E-mail já cadastrado.',409);
      const userId=id||randomUUID();db.prepare('INSERT INTO users(id,name,email,password,role,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,email=excluded.email,password=excluded.password,role=excluded.role').run(userId,String(input.name).slice(0,100),email,input.password?hashPassword(String(input.password)):old.password,input.role,new Date().toISOString());audit(user.id,'save',key,userId);return publicUsers().find(x=>x.id===userId);
     });json(res,200,result);return;
    }
    if(req.method==='GET'){json(res,200,id?get(key,id)||null:rows(key));return;}
    if(moduleMap[key].group==='Configuração'&&user.role!=='Administrador')throw fail('Apenas administradores podem alterar configurações.',403);
    if(req.method==='DELETE'){
     const result=transaction(()=>{
      if(payments.protectedRecord(key,id))throw fail('Registro vinculado ao financeiro. A exclusão está bloqueada.',409);
      const old=get(key,id);if(!old)throw fail('Registro não encontrado.',404);if(old.sourceId)throw fail('Recebimento automático: altere o registro de origem.',409);
      if(['agenda','pedidos-lanchonete','cobrancas-avulso','cobrancas-socios','cobrancas-agenda','mensalidades-aulas','cobrancas-aulas'].includes(key)&&old.status==='Recebido')throw fail('Registros recebidos devem ser preservados. Estorno não disponível nesta versão.',409);
      for(const def of modules){for(const field of def.fields.filter(x=>x.ref===key))if(rows(def.key).some(x=>x[field.key]===id))throw fail('Este registro está vinculado a '+def.title+'.',409);}
      if(key==='grupos-complementos'&&rows('produtos-lanchonete').some(x=>(x.groups||[]).includes(id)))throw fail('Grupo usado em produtos. Tire o grupo dos produtos antes de excluir.',409);
      if(key==='produtos-lanchonete'&&rows('pedidos-lanchonete').some(x=>x.items.some(y=>y.productId===id)))throw fail('Produto vinculado a pedidos.',409);
      if(key==='estoque-lanchonete')adjustStock(old.productId,(old.kind==='Entrada'?-1:1)*old.quantity);
      if(key==='pedidos-lanchonete'&&old.status!=='Cancelado')for(const item of old.items)adjustStock(item.productId,item.quantity,true);
      db.prepare('UPDATE records SET deleted_at=? WHERE id=?').run(new Date().toISOString(),id);audit(user.id,'delete',key,id);return{ok:true};
     });json(res,200,result);return;
    }
    if(!['POST','PUT'].includes(req.method))throw fail('Método inválido.',405);
    const input=await readBody(req);
    const result=transaction(()=>{
     if(req.method==='PUT'&&(!id||!get(key,id)))throw fail('Registro não encontrado.',404);
     if(req.method==='POST'&&id)throw fail('Rota inválida.',400);
     const count=key==='agenda'&&req.method==='POST'?Number(input.recurrenceWeeks||1):1;if(!Number.isInteger(count)||count<1||count>52)throw fail('Recorrência deve ter entre 1 e 52 semanas.');
     const result=[];
     for(let i=0;i<count;i++){
      const data={...input};if(i){const d=new Date(input.date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+i*7);data.date=d.toISOString().slice(0,10);}
      const saved=saveRecord(key,data,id,{role:user.role,user});audit(user.id,id?'update':'create',key,saved.id);result.push(saved);
     }
     return count>1?{records:result}:result[0];
    });json(res,req.method==='POST'?201:200,result);return;
   }
   if(req.method!=='GET'&&req.method!=='HEAD')throw fail('Método não permitido.',405);
   const sharedFiles=new Set(['/modules.mjs','/dashboard-data.mjs','/document.mjs','/catalog.mjs','/product-import.mjs','/stock-sheet.mjs','/features.mjs','/bi-data.mjs','/loyalty.mjs','/print-doc.mjs']);
   const staticPath=sharedFiles.has(path)?join(root,path.slice(1)):join(root,'public',path==='/'?'index.html':path.slice(1));
   const publicRoot=resolve(root,'public');let filename=staticPath;
   if(!sharedFiles.has(path)&&!isWithinDirectory(publicRoot,staticPath))throw fail('Arquivo não encontrado.',404);
   if(!/\.(html|js|css|svg|mjs|ico|png|woff2|woff|ttf|xlsx)$/.test(filename))filename=join(root,'public','index.html');
   let content;try{content=await readFile(filename);}catch{throw fail('Arquivo não encontrado.',404);}
   const ext=filename.split('.').pop(),types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png',woff2:'font/woff2',woff:'font/woff',ttf:'font/ttf'};res.writeHead(200,{'content-type':(types[ext]||'application/octet-stream')+'; charset=utf-8','cache-control':'no-cache'});res.end(req.method==='HEAD'?undefined:content);
  }catch(e){json(res,e.status||500,{error:e.status?e.message:'Não foi possível concluir a operação.'});}
 });
 let closed=false;const closeResources=()=>{if(!closed){closed=true;db.close();}};
 server.on('close',closeResources);
 server.business={db,rows,school,get,put,photos,pix,cash,bookings,transaction,audit,saveRecord:(key,input,id)=>transaction(()=>saveRecord(key,input,id)),couponProblem,loyalty,redeemPoints,referralCode,payments,close:closeResources,
  provisionUser:({id,name,email,role})=>{db.prepare('INSERT INTO users(id,name,email,password,role,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,email=excluded.email,role=excluded.role').run(id,name,email,'managed',role,new Date().toISOString());return publicUsers().find(x=>x.id===id);}};return server;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const server=await createApp({databasePath:process.env.QF_DATABASE_PATH||undefined});const port=Number(process.env.PORT||3000);server.listen(port,process.env.HOST||'127.0.0.1',()=>console.log(`Quadra Fácil iniciado na porta ${port}.`));
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
}
