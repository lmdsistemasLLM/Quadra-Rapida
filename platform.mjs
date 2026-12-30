import {createMpRefunds} from './refunds-mp.mjs';
import {formatarDocumento} from './document.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,join,resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {createApp,isWithinDirectory} from './server.mjs';
import {createPlatformStore} from './platform-store.mjs';
import {createPublicBooking} from './public-booking.mjs';
import {citiesOf} from './geo.mjs';
import {describePolicy} from './portal-policy.mjs';
import {createWeather} from './weather.mjs';
import {createOnboarding,normalizeOnboarding,seedArena,formatAddress,sportOptions,floorOptions,states,weekDays,MAX_COURTS} from './onboarding.mjs';
import {LICENSE_SYNC_PATH} from './license-control.mjs';
import {DEMO_INPUT,topUpDemo,seedDemoContent,demoPortal,demoImage} from './demo-arena.mjs';
import {newLeadMail} from './mail-templates.mjs';
import {createReviews} from './reviews.mjs';
import {createPrinting,AGENT_VERSION} from './printing.mjs';
import {prepDoc,orderLabel,sectorRoute,testDoc,PRINT_ROUTES} from './print-doc.mjs';
import {makeZip} from './zip.mjs';
import {FEATURES,blockedFeature,featureOn} from './features.mjs';
import {PROBE_PATH,ALLOW_PATH} from './custom-domain.mjs';
import {fail,readJSON,json,secureHeaders,assertOrigin} from './platform-security.mjs';
const root=dirname(fileURLToPath(import.meta.url));
// O Bloco de Notas do Windows salva o .env com BOM (\uFEFF) no início, e o Node lê a primeira
// variável com esse caractere grudado no nome (ex.: APP_PUBLIC_URL some). Corrige aqui.
for(const key of Object.keys(process.env))if(key.startsWith('\uFEFF')){const clean=key.slice(1);if(process.env[clean]===undefined)process.env[clean]=process.env[key];delete process.env[key];}
export async function createPlatform({dataDirectory=process.env.PLATFORM_DATA_DIR||join(root,'data','platform'),publicUrl=process.env.APP_PUBLIC_URL||'',encryptionKey=process.env.PLATFORM_ENCRYPTION_KEY,secureCookies=process.env.NODE_ENV==='production',mode=process.env.PLATFORM_MODE||'production',fetchImpl=fetch,weatherFetch=fetchImpl,smtpFactory,cepLookup=lookupCep,requireEmailVerification=true,licenseSyncToken=process.env.LICENSE_SYNC_TOKEN||'',domainTarget=process.env.CUSTOM_DOMAIN_TARGET||'',domainDns,domainProbe}={}){
 if(requireEmailVerification!==true&&mode==='production')throw fail('A confirmação de e-mail só pode ser desligada na demonstração (PLATFORM_MODE=test).');
 if(!['production','test'].includes(mode))throw fail('PLATFORM_MODE deve ser production ou test.');
 if(publicUrl){let parsed;try{parsed=new URL(publicUrl);}catch{throw fail('APP_PUBLIC_URL inválida.');}if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.hash||parsed.search||parsed.port)throw fail('APP_PUBLIC_URL deve ser a origem HTTPS pública, sem caminho ou parâmetros.');publicUrl=parsed.origin;}
 if(mode==='production'&&publicUrl)secureCookies=true;
 let server;
 const localUrl=()=>{const address=server?.address();return address&&typeof address==='object'&&['127.0.0.1','::1'].includes(address.address)?`http://${address.address==='::1'?'[::1]':address.address}:${address.port}`:'';};
 const store=await createPlatformStore({dataDirectory,publicUrl,localUrl,encryptionKey,fetchImpl,smtpFactory,secureCookies,requireEmailVerification,licenseSyncToken,allowManualAccess:mode==='test',domainTarget,domainDns,domainProbe}),{db,integrations,licenses}=store;
 const reviews=createReviews(store.db,()=>store.now());
 const printing=createPrinting(store.db,()=>store.now());
 const engines=new Map(),trusted=new WeakMap(),onboarding=createOnboarding({db});
 // Clima: cidade da arena (Meus Dados da gestão; sem ela, a do cadastro inicial) e previsão do Open-Meteo.
 const weather=createWeather({db,fetchImpl:weatherFetch});
 const arenaPlace=(t,e)=>{let d={};try{d=JSON.parse(e.business.db.prepare("SELECT data FROM settings WHERE key='meus-dados'").get()?.data||'{}');}catch{}const p=onboarding.profile(t.id);return {city:d.city||p?.city||'',state:d.state||p?.state||''};};
 const weatherFor=async(t,e,date)=>{if(!store.portal(t).weather)return {enabled:false};const day=await weather.day({...arenaPlace(t,e),date});return {enabled:true,date,hours:day?.hours||null};};
 // Arenas cadastradas antes da integração: o CPF/CNPJ informado no cadastro em etapas passa a ser o documento da licença.
 for(const row of db.prepare("SELECT p.tenant_id,upper(p.document) AS document FROM tenant_profiles p JOIN tenants t ON t.id=p.tenant_id WHERE p.document_type IN ('CPF','CNPJ') AND p.document<>'' AND t.cnpj=''").all()){if(!db.prepare('SELECT 1 FROM tenants WHERE cnpj=?').get(row.document))db.prepare('UPDATE tenants SET cnpj=? WHERE id=?').run(row.document,row.tenant_id);}
 // Pagamento que chega depois de a reserva ser cancelada/liberada: vira pedido de reembolso integral para o dono da arena.
 // Avisos ao jogador por e-mail (lista de espera, divisão): só com o SMTP da plataforma configurado.
 const playerMail=(to,subject,text)=>integrations.enqueue(to,subject,text);
 // Quem pagou: dono da reserva online ou o jogador que pagou uma parte da divisão (cota).
 const payerOf=(scope,id)=>db.prepare('SELECT account_id FROM public_bookings WHERE tenant_id=? AND booking_id=?').get(scope,id)||db.prepare('SELECT account_id FROM split_shares WHERE tenant_id=? AND share_id=?').get(scope,id);
 const latePayment=scope=>({bookingId,amountCents,provider})=>{try{
  const link=payerOf(scope,bookingId);
  if(link&&!store.refunds.forBooking(bookingId))store.refunds.create({tenantId:scope,bookingId,accountId:link.account_id,amountCents,paidCents:amountCents,percent:100,reason:`Pagamento ${provider==='pixpdv'?'Pix':'online'} recebido depois que o horário foi liberado`});
  db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run('late-'+bookingId,scope,'','Pagamento recebido de reserva já liberada',`Devolva ${(amountCents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})} ao cliente (Reserva Online > Reembolsos a fazer).`,store.now());
 }catch(error){console.error('Pagamento atrasado:',error.message);}};
 // Reserva cancelada pela arena com parte paga online: vira pedido de devolução (Reserva Online › Reembolsos a fazer), concluído com um clique.
 const onlineRefund=scope=>({bookingId,accountId,amountCents,paidCents,percent,reason})=>{const brl=(amountCents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const link=accountId?{account_id:accountId}:payerOf(scope,bookingId);
  if(!link)return {message:`Devolva ${brl} pago online em Financeiro › Pagamentos Online.`};
  if(store.refunds.forBooking(bookingId))return {message:`Já existe um pedido de devolução para esta reserva em Reserva Online › Reembolsos a fazer.`};
  store.refunds.create({tenantId:scope,bookingId,accountId:link.account_id,amountCents,paidCents,percent,reason});
  return {message:`Devolução online de ${brl} criada em Reserva Online › Reembolsos a fazer: conclua com um clique.`};};
 // Aviso a jogadores (central de notificações + e-mail quando o SMTP da plataforma está configurado; uma vez por id).
 const tellPlayer=(scope,id,accountId,title,text)=>{const t=store.tenant(scope),r=db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run(id,scope,accountId,title,text,store.now());const a=store.accountById(accountId);
  if(r.changes&&a?.email&&!t?.is_demo)try{playerMail(a.email,`${t.name}: ${title}`,`${text}\n\n${store.domains.pageUrl(t,publicUrl)}`);}catch{}};
 const staffAlert=(scope,id,title,text)=>db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run(id,scope,'',title,text,store.now());
 const domainChanged=(scope,{domain,from,to})=>{if(from===to)return;const id=`domain-${scope}-${domain}-${to}-${Date.now()}`;
  if(to==='ativo')staffAlert(scope,id,'Domínio próprio no ar',`Sua página de reservas já abre em https://${domain}.`);
  else if(from==='ativo')staffAlert(scope,id,'Domínio próprio com problema',`${domain} parou de funcionar. Os links voltaram a usar o endereço da Quadra Rápida. Veja o que corrigir em Configuração › Domínio próprio.`);};
 // Pagamento confirmado e cancelamento feito pela arena: avisa quem reservou online e quem tem parte da divisão.
 // Itens novos de um pedido viram uma via por setor (cozinha, bar). Sem robô configurado, nada entra na fila.
 const orderPrint=scope=>(order,added,by)=>{const t=store.tenant(scope);if(!t)return;const label=orderLabel(order,order.tableName),at=store.now();
  for(const sector of [...new Set(added.map(x=>x.sector))]){const items=added.filter(x=>x.sector===sector);printing.enqueue(scope,{key:`preparo-${order.id}-${sector}-${at}-${items.map(x=>x.id+':'+x.quantity).join(',')}`,route:sectorRoute(sector),by,doc:prepDoc({arena:t.name,sector,label,items,by,at})});}};
 const bookingEvent=scope=>(type,booking,extra={})=>{
  const day=d=>String(d||'').split('-').reverse().slice(0,2).join('/');
  if(type==='paid'&&extra.module==='cotas-reserva'){if(booking.accountId)tellPlayer(scope,'paid-'+booking.id,booking.accountId,'Pagamento confirmado',`Recebemos ${Number(booking.value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})} da sua parte: ${booking.name||'reserva'}.`);return;}
  const owner=db.prepare('SELECT account_id FROM public_bookings WHERE tenant_id=? AND booking_id=?').get(scope,booking.id)?.account_id;
  const label=`${day(booking.date)} às ${booking.start}`;
  if(type==='paid'&&owner)tellPlayer(scope,'paid-'+booking.id,owner,'Pagamento confirmado',`Sua reserva de ${label} está paga. Bom jogo!`);
  if(type==='cancelled'){const people=new Set([owner,...db.prepare('SELECT account_id FROM split_shares WHERE tenant_id=? AND booking_id=?').all(scope,booking.id).map(x=>x.account_id)].filter(Boolean));
   for(const id of people)tellPlayer(scope,`cancel-arena-${booking.id}-${id}`,id,'Reserva cancelada pela arena',`A reserva de ${label} foi cancelada pela arena${extra.reason?': '+extra.reason:''}. Se houver valor a devolver, a arena entra em contato.`);}
 };
 // Reserva remarcada pela arena: avisa quem reservou online e quem pagou parte da divisão (central de notificações e e-mail).
 const rescheduled=scope=>({booking,from,court})=>{const people=new Set([...db.prepare('SELECT account_id FROM public_bookings WHERE tenant_id=? AND booking_id=?').all(scope,booking.id),...db.prepare('SELECT account_id FROM split_shares WHERE tenant_id=? AND booking_id=?').all(scope,booking.id)].map(x=>x.account_id));
  const day=d=>d.split('-').reverse().slice(0,2).join('/'),t=store.tenant(scope),text=`${from.court} ${day(from.date)} às ${from.start} passou para ${court} ${day(booking.date)} às ${booking.start}.`;
  for(const id of people){const r=db.prepare('INSERT OR IGNORE INTO notifications VALUES(?,?,?,?,?,NULL,?)').run(`moved-${booking.id}-${id}-${Date.now()}`,scope,id,'Sua reserva foi remarcada',text,store.now());const a=store.accountById(id);if(r.changes&&a?.email&&!t?.is_demo)try{playerMail(a.email,`${t.name}: sua reserva foi remarcada`,`${text}\n\n${store.domains.pageUrl(t,publicUrl)}`);}catch{}}};
 // Reembolso feito vira despesa no financeiro da arena, para o caixa refletir o dinheiro devolvido.
 // Reembolso de uma parte da divisão (cota) aponta para a reserva da cota.
 const refundBooking=(e,id)=>e.business.get('agenda',id)||e.business.get('agenda',e.business.get('cotas-reserva',id)?.bookingId);
 const refundExpense=(e,row)=>{const booking=refundBooking(e,row.booking_id),court=e.business.get('quadras',booking?.courtId)?.name||'Quadra';e.business.saveRecord('lancamentos',{name:`Reembolso de reserva · ${court} · ${booking?.date||''} ${booking?.start||''}`.trim(),kind:'Despesa',value:row.amount_cents/100,date:new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}),status:'Recebido',notes:`Reembolso de ${row.percent}% solicitado pelo cliente${row.note?' · '+row.note:''}`},'refund-'+row.id);};
 const mpRefunds=createMpRefunds({store,engine:t=>engine(t),expense:refundExpense});
 const paymentOptions=scope=>({fetchImpl,onLatePayment:latePayment(scope),pixConfig:()=>({...integrations.get(scope,'pixpdv'),publicUrl}),config:()=>integrations.paymentConfig(scope,scope==='platform'?'/api/platform/webhooks/mercadopago':'/app/'+store.tenant(scope).slug+'/api/webhooks/mercadopago',scope==='platform'?'/conta?checkout=return':'/reservar/'+store.tenant(scope).slug+'?checkout=return',scope==='platform'?'':store.domains.activeOrigin(scope)&&store.domains.activeOrigin(scope)+'/?checkout=return')});
 async function engine(t){if(!engines.has(t.id)){const task=createApp({databasePath:join(dataDirectory,'tenants',t.id+'.sqlite'),operationalMode:mode==='production',paymentOptions:paymentOptions(t.id),managedAuth:async req=>trusted.get(req),managedUsers:()=>store.listMembers(t).filter(member=>member.active),features:()=>store.features(t.id),cancelPolicy:()=>store.portal(store.tenant(t.id)||t).cancel,onlineRefund:onlineRefund(t.id),onReschedule:rescheduled(t.id),onBookingEvent:bookingEvent(t.id),onOrderItems:orderPrint(t.id)});engines.set(t.id,task.then(e=>{seedCompanyData(t,e);return e;}));task.catch(()=>engines.delete(t.id));}return engines.get(t.id);}
 // Meus Dados da arena começam com o que o dono informou no cadastro em etapas (só quando ainda estão vazios).
 function seedCompanyData(t,e){try{const db=e.business.db,current=JSON.parse(db.prepare("SELECT data FROM settings WHERE key='meus-dados'").get()?.data||'{}');if(current.document&&current.zip)return;const p=onboarding.profile(t.id),owner=store.accountById(t.owner_id);const phone=p?.phone?'('+p.phone.slice(0,2)+') '+p.phone.slice(2,-4)+'-'+p.phone.slice(-4):'';const seed={name:t.name,document:p?.document?formatarDocumento(p.document):'',email:owner?.email||'',phone,zip:p?.cep?p.cep.slice(0,5)+'-'+p.cep.slice(5):'',address:p?.street||'',number:p?.number||'',complement:p?.complement||'',district:p?.district||'',city:p?.city||'',state:p?.state||''};db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('meus-dados',JSON.stringify(Object.fromEntries(Object.entries(seed).map(([k,v])=>[k,current[k]||v]))));}catch{}}
 const licenseInfo=t=>{const l=licenses.forCnpj(t.cnpj);return l?{status:l.status,ativo:!!l.ativo,validade:l.validade,empresa:l.empresa,nomeFantasia:l.nome_fantasia,updatedAt:l.updated_at,resellerId:l.reseller_id||null,resellerName:l.reseller_name||null}:null;};
 function companiesData(account){const companies=store.memberships(account.id).filter(t=>!t.is_demo),access=store.demoAccess(account),slug=db.prepare('SELECT slug FROM tenants WHERE is_demo=1').get()?.slug||'demonstracao';return {demo:companies.some(t=>t.accessible)?null:{...access,path:'/app/'+slug+'/'},companies:companies.map(t=>{const profile=onboarding.profile(t.id);return {...t,license:licenseInfo(t),courts:profile?.courts??null,sports:profile?.sports||[],portalPublished:!!store.portal(t).published};})};}
 async function registerCompany(input){
  const setup=normalizeOnboarding(input);let created=null;
  const result=store.register(input,'',{cnpj:setup?.profile.document||'',onCompany:id=>{created=id;if(setup)onboarding.saveProfile(id,setup);}});
  if(created){const defaults=store.featureDefaults();if(Object.keys(defaults).length)store.saveFeatures({id:'system'},store.tenant(created),defaults);}
  if(setup&&created){const t=store.tenant(created);try{const e=await engine(t);seedArena(e.business,setup);const p=setup.profile;store.savePortal({id:t.owner_id},t,{published:false,title:t.name,description:'Reserve seu horário de '+[...new Set(setup.courts.map(c=>c.sport))].join(', ')+'.',address:formatAddress(p),phone:'('+p.phone.slice(0,2)+') '+p.phone.slice(2,-4)+'-'+p.phone.slice(-4)});onboarding.markSetup(t.id,'ready');}catch(error){onboarding.markSetup(t.id,'failed');store.audit(t.owner_id,'onboarding_seed_failed',t.id);}}
  if(created&&!result.emailVerificationRequired)notifyLead(store.tenant(created));
  return result;
 }
 // Demonstração: cria a arena fictícia uma vez e mantém a agenda dela sempre com reservas nos próximos dias.
 // Criada só quando alguém pede a demonstração; a agenda é completada uma vez por dia.
 let demoDay='';
 async function demo(){const {tenant:t,created}=store.demoTenant();const e=await engine(t);const today=new Date().toISOString().slice(0,10);if(created||!e.business.rows('quadras').length)seedArena(e.business,normalizeOnboarding(DEMO_INPUT));const fresh=seedDemoContent(e.business);if(!store.portal(t).published){store.savePortal({id:'system'},t,demoPortal(t.name));store.savePortalImage({id:'system'},t,'cover',demoImage('capa.jpg'));}if(fresh||demoDay!==today){topUpDemo(e.business);demoDay=today;}return {t,e};}
 // Aviso para a LMD quando um cadastro novo confirma o e-mail (ou na hora, quando a confirmação está desligada).
 function notifyLead(t){if(!t||t.is_demo||t.lead_notified_at)return;const emails=store.leadRecipients().emails||[];db.prepare('UPDATE tenants SET lead_notified_at=? WHERE id=?').run(new Date().toISOString(),t.id);if(!emails.length)return;let origin='';try{origin=publicUrl||localUrl();}catch{}const owner=store.accountById(t.owner_id),p=onboarding.profile(t.id);const phone=p?.phone?'('+p.phone.slice(0,2)+') '+p.phone.slice(2,-4)+'-'+p.phone.slice(-4):'';const mail=newLeadMail({arena:t.name,owner:owner?.name||'',email:owner?.email||'',phone,city:p?[p.city,p.state].filter(Boolean).join('/'):'',document:t.cnpj?formatarDocumento(t.cnpj):'',link:origin+'/admin'});for(const to of emails)integrations.enqueue(to,mail.subject,mail.text,mail.html);store.audit('system','lead_notified',t.id);void integrations.flush().catch(()=>{});}
 function csrf(req,session){if(!session)throw fail('Entre para continuar.',401);if(req.method!=='GET'&&req.headers['x-csrf-token']!==session.csrf)throw fail('Sessão inválida. Atualize a página.',403);return session.account;}
 const administrator=account=>{if(!account.superadmin)throw fail('Acesso restrito à administração da plataforma.',403);};
 function tenantSummary(){const profiles=onboarding.profiles();return db.prepare('SELECT t.*,a.name AS owner_name,a.email AS owner_email,a.verified AS email_verified,a.active AS login_active,(SELECT count(*) FROM memberships m WHERE m.tenant_id=t.id AND m.active=1) AS members FROM tenants t JOIN accounts a ON a.id=t.owner_id WHERE t.is_demo=0 ORDER BY t.created_at DESC').all().map(t=>({...t,accessible:!!store.accessible(t),license:licenseInfo(t),portal_published:!!store.portal(t).published,demo:store.accessible(t)||t.access_mode==='disabled'?null:demoOf(t),profile:profiles.get(t.id)||null,features:store.features(t.id)}));}
 // Dono ainda sem licença usando a demonstração (7 dias a partir do cadastro).
 function demoOf(t){const owner=store.accountById(t.owner_id),access=store.demoAccess(owner);return access.available?{until:access.until}:null;}
 // Revendas: as que vieram nas licenças, com as arenas ligadas pelo CPF/CNPJ e as contas com acesso.
 function resellerSummary(){const tenants=tenantSummary(),members=store.resellerMembers();return licenses.resellers().map(r=>{const docs=new Set(r.documents),arenas=tenants.filter(t=>t.cnpj&&docs.has(t.cnpj)&&t.license?.resellerId===r.id);return {id:r.id,name:r.name,licenses:r.documents.length,activeLicenses:r.activeDocuments.length,arenas:arenas.map(t=>({id:t.id,name:t.name,accessible:!!t.accessible})),members:members.filter(m=>m.reseller_id===r.id).map(({reseller_id,...m})=>m)};});}
 function resellerArenas(resellerId){return tenantSummary().filter(t=>t.license?.resellerId===resellerId).map(t=>({id:t.id,name:t.name,slug:t.slug,city:t.profile?[t.profile.city,t.profile.state].filter(Boolean).join('/'):'',courts:t.profile?.courts??null,owner:t.owner_name,ownerEmail:t.owner_email,cnpj:t.cnpj,accessible:!!t.accessible,blocked:t.access_mode==='disabled',license:t.license,portalPublished:t.portal_published,createdAt:t.created_at}));}
 const invalidateMerchant=(business)=>{const old=JSON.parse(business.db.prepare("SELECT data FROM settings WHERE key='financeiro'").get()?.data||'{}');delete old.merchantId;delete old.verifiedEnvironment;delete old.verifiedAt;business.db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('financeiro',JSON.stringify(old));};
 // portal: no domínio próprio a página abre em "/" e descobre a arena por esta marca, em vez do endereço.
 async function serveFile(req,res,path,status=200,portal=''){const shared=new Set(['/modules.mjs','/dashboard-data.mjs','/document.mjs','/catalog.mjs','/product-import.mjs','/stock-sheet.mjs','/features.mjs','/bi-data.mjs','/loyalty.mjs','/print-doc.mjs']);const filename=shared.has(path)?join(root,path.slice(1)):join(root,'public',path.slice(1));if(!shared.has(path)&&!isWithinDirectory(join(root,'public'),filename))throw fail('Arquivo não encontrado.',404);const types={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.ico':'image/x-icon','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};if(!types[extname(filename)])throw fail('Arquivo não encontrado.',404);let bytes;try{bytes=await readFile(filename);}catch{throw fail('Arquivo não encontrado.',404);}if(portal)bytes=Buffer.from(String(bytes).replace('<head>',`<head><meta name="qr-portal" content="${portal}">`));res.writeHead(status,{'Content-Type':types[extname(filename)],'Cache-Control':extname(filename)==='.html'?'no-store':'no-cache'});res.end(req.method==='HEAD'?undefined:bytes);}
 let timer;
 server=createServer(async(req,res)=>{secureHeaders(res);try{
  const url=new URL(req.url,'http://localhost');let path=url.pathname,home='';
  // O Caddy pergunta aqui, pela própria máquina, se pode emitir o certificado de um domínio de arena.
  if(path===ALLOW_PATH){if(req.headers['x-forwarded-for']||!store.domains.allowed(url.searchParams.get('domain')))throw fail('Domínio não autorizado.',404);json(res,200,{ok:true});return;}
  // Visita pelo domínio próprio de uma arena: só existe a página de reservas dela. Painel, conta e administração não abrem aqui.
  const site=store.domains.byHost(req.headers.host);
  if(site){
   if(path===PROBE_PATH&&req.method==='GET'){json(res,200,{domain:site.domain});return;}
   const slug=site.tenant.slug,go=location=>{res.writeHead(302,{Location:location,'Cache-Control':'no-store'});res.end();};
   if(!site.enabled){if(path.startsWith('/api/'))throw fail('Página de reservas indisponível.',404);if(path==='/'){await serveFile(req,res,'/reserva-indisponivel.html',404);return;}}
   if(site.www){go('https://'+site.domain+path+url.search);return;}
   home='/';
   if(path==='/')path='/reservar/'+slug;
   else if(path.startsWith('/api/')){if(path!=='/api/auth/consume')path='/reservar/'+slug+path;}
   else if(path!=='/acesso'&&!/^\/(?!data\/|\.)[\w./-]+\.(js|mjs|css|svg|png|woff2?|ttf|ico)$/.test(path)){go('/'+url.search);return;}
  }else if(req.headers['x-dominio-arena']){
   // Domínio que o Caddy recebeu pela regra das arenas, mas que não é (ou deixou de ser) de nenhuma.
   if(path.startsWith('/api/'))throw fail('Página de reservas indisponível.',404);
   if(!/\.(css|svg|png|woff2?|ico)$/.test(path)){await serveFile(req,res,'/reserva-indisponivel.html',404);return;}
  }
  // Avisos do License Control (servidor para servidor): token Bearer, sem cookie nem verificação de origem.
  if(path===LICENSE_SYNC_PATH){if(req.method!=='POST')throw fail('Método inválido.',405);licenses.authorize(req.headers.authorization);let input;try{input=await readJSON(req);}catch(error){json(res,400,{success:false,errors:[error.message||'JSON inválido.']});return;}const result=licenses.sync(input);json(res,result.status,result.body);return;}
  const whats=path.match(/^\/api\/whatsapp\/(platform|[a-f0-9-]{36})$/);if(whats){if(req.method==='GET'){res.writeHead(200,{'Content-Type':'text/plain'});res.end(integrations.verifyChallenge(whats[1],url));return;}if(req.method==='POST'){let raw=Buffer.alloc(0);for await(const chunk of req){raw=Buffer.concat([raw,chunk]);if(raw.length>256000)throw fail('Notificação muito grande.',413);}json(res,200,integrations.whatsWebhook(whats[1],raw,req.headers['x-hub-signature-256']));return;}throw fail('Método inválido.',405);}
  const app=path.match(/^\/app\/([a-z0-9-]+)(\/.*)?$/);
  if(app){let t=store.bySlug(app[1]);if(!t&&app[1]==='demonstracao')t=(await demo()).t;if(!t)throw fail('Empresa não encontrada.',404);const suffix=app[2]||'/';
   // Demonstração é só de leitura para os visitantes. O administrador da plataforma pode editá-la para deixar a vitrine
   // como quer, mas nunca com pagamentos, integrações ou usuários reais.
   const demoEditor=!!(t.is_demo&&store.authenticate(req)?.account?.superadmin);
   if(t.is_demo&&!['GET','HEAD'].includes(req.method)&&suffix!=='/api/logout'){
    if(!demoEditor)throw fail('Na demonstração não é possível salvar. Fique à vontade para navegar e conhecer as telas.',403);
    if(/^\/api\/(integrations|finance|payments|refunds|records\/usuarios|webhooks)(\/|$)/.test(suffix))throw fail('Na demonstração não se cadastram pagamentos, integrações nem usuários reais.',403);
   }
   if(suffix==='/api/webhooks/mercadopago'&&req.method==='POST'){const e=await engine(t);json(res,200,await e.business.payments.webhook(req,new URL(req.url,'http://localhost'),await readJSON(req)));return;}
   if(suffix.startsWith('/api/')){
    assertOrigin(req);const session=store.authenticate(req),account=csrf(req,session);const m=store.requireMember(account,t),e=t.is_demo?(await demo()).e:await engine(t);if(!t.is_demo)for(const member of store.listMembers(t).filter(x=>x.active))e.business.provisionUser(member);
    // Na demonstração todos entram como o mesmo visitante fictício: nenhum dado de quem está olhando vai para a arena.
    const visitor=demoEditor?{id:'demo-administracao',name:'Administração da plataforma',email:'administracao@demonstracao.invalid',role:'Administrador'}:{id:'demo-visitante',name:'Visitante da demonstração',email:'visitante@demonstracao.invalid',role:'Administrador'};const user=t.is_demo?(e.business.provisionUser(visitor),visitor):e.business.provisionUser({...account,role:m.role});trusted.set(req,{user,csrf:session.csrf});
    if(suffix==='/api/logout'&&req.method==='POST'){store.logout(res,session);json(res,200,{ok:true});return;}
    // Módulo desligado no /admin: bloqueia a função (os dados continuam guardados).
    const flags=t.is_demo?{}:store.features(t.id),blocked=blockedFeature(flags,suffix,req.method);if(blocked)throw fail(`O módulo ${blocked.label} não está liberado para esta arena. Fale com o suporte da Quadra Rápida.`,403);
    if(suffix==='/api/tenant'&&req.method==='GET'){json(res,200,{id:t.id,name:t.name,slug:t.slug,features:flags,portal:store.portal(t),portalPath:'/reservar/'+t.slug,demo:t.is_demo?{editable:demoEditor,until:store.demoAccess(account).until}:null});return;}
    const integration=suffix.match(/^\/api\/integrations\/(mercadopago|whatsapp|pixpdv)(?:\/(verify|send|webhook))?$/);
    if(integration){store.requireMember(account,t,{admin:true});const[,provider,action]=integration;if(req.method==='GET'&&!action){json(res,200,integrations.status(t.id,provider));return;}if(req.method==='PUT'&&!action){integrations.save(t.id,provider,await readJSON(req));if(provider==='mercadopago')invalidateMerchant(e.business);store.audit(account.id,'configure_'+provider,t.id);json(res,200,integrations.status(t.id,provider));return;}if(req.method==='POST'&&action==='verify'){json(res,200,provider==='whatsapp'?await integrations.verifyWhatsApp(t.id):provider==='pixpdv'?await e.business.pix.verify():await e.business.payments.verifyConnection(account.id));return;}if(req.method==='POST'&&action==='webhook'&&provider==='pixpdv'){const url=integrations.status(t.id,'pixpdv').webhookUrl;if(!url)throw fail('Configure o domínio HTTPS da plataforma e salve as credenciais antes de registrar o aviso.',409);json(res,200,await e.business.pix.registerWebhook(url));return;}if(req.method==='POST'&&action==='send'&&provider==='whatsapp'){json(res,202,await integrations.sendWhatsApp(t.id,await readJSON(req)));return;}throw fail('Método inválido.',405);}
    if(suffix==='/api/portal/image'&&req.method==='PUT'){store.requireMember(account,t,{admin:true});const input=await readJSON(req);json(res,200,store.savePortalImage(account,t,input.kind,input.dataUrl));return;}
    if(suffix==='/api/refunds'&&req.method==='GET'){store.requireMember(account,t,{admin:true});const who=id=>id?store.accountById(id)?.name||'':'';json(res,200,store.refunds.list(t.id).map(r=>{const {refund_key,payment_id,...safe}=r;return {...safe,online:['pendente','verificar'].includes(r.status)?mpRefunds.option(t,e,r):null,requestedByName:who(r.requested_by),resolvedByName:who(r.resolved_by),booking:refundBooking(e,r.booking_id)||null,court:e.business.get('quadras',refundBooking(e,r.booking_id)?.courtId)?.name||''};}));return;}
    const refund=suffix.match(/^\/api\/refunds\/([a-f0-9-]{36})$/);if(refund&&req.method==='POST'){store.requireMember(account,t,{admin:true});const input=await readJSON(req);const row=store.refunds.resolve(t.id,refund[1],input.status,account.id,input.note);store.audit(account.id,'refund_'+row.status,t.id);
     if(row.status==='reembolsado')refundExpense(e,row);
     json(res,200,row);return;}
    const mpRefund=suffix.match(/^\/api\/refunds\/([a-f0-9-]{36})\/devolver$/);if(mpRefund&&req.method==='POST'){store.requireMember(account,t,{admin:true});if(t.is_demo)throw fail('A demonstração não faz devoluções reais.',403);json(res,200,await mpRefunds.start(t,e,mpRefund[1],account));return;}
    const domain=suffix.match(/^\/api\/domain(\/check)?$/);
    if(domain){store.requireMember(account,t,{admin:true});
     if(domain[1]&&req.method==='POST'){store.rate(req,t.id+':domain',account.id);const change=await store.domains.check(t.id);if(change)domainChanged(t.id,change);}
     else if(!domain[1]&&req.method==='PUT'){store.rate(req,t.id+':domain-save',account.id);store.domains.save(account,t,(await readJSON(req)).domain);}
     else if(!domain[1]&&req.method==='DELETE')store.domains.remove(account,t);
     else if(domain[1]||req.method!=='GET')throw fail('Método inválido.',405);
     json(res,200,await store.domains.view(t));return;}
    if(suffix==='/api/portal'){store.requireMember(account,t,{admin:true});if(req.method==='GET'){json(res,200,{...store.portal(t),path:'/reservar/'+t.slug,paymentReady:e.business.payments.status().ready,pixReady:e.business.pix.status().ready,pixReasons:e.business.pix.status().reasons});return;}if(req.method==='PUT'){json(res,200,store.savePortal(account,t,await readJSON(req)));return;}throw fail('Método inválido.',405);}
    const users=suffix.match(/^\/api\/records\/usuarios(?:\/([a-zA-Z0-9-]+))?$/);if(users){store.requireMember(account,t,{admin:true});if(req.method==='GET'){json(res,200,store.listMembers(t));return;}if(req.method==='POST'&&!users[1]){json(res,201,store.inviteMember(account,t,await readJSON(req)));return;}if(users[1]&&['PUT','DELETE'].includes(req.method)){json(res,200,store.changeMember(account,t,users[1],req.method==='DELETE'?{}:await readJSON(req),req.method==='DELETE'));return;}throw fail('Método inválido.',405);}
    if(suffix==='/api/whatsapp-messages'&&req.method==='GET'){store.requireMember(account,t,{admin:true});json(res,200,db.prepare('SELECT id,status,created_at,updated_at FROM whatsapp_messages WHERE scope=? ORDER BY created_at DESC LIMIT 50').all(t.id));return;}
    if(suffix==='/api/weather'&&req.method==='GET'){json(res,200,await weatherFor(t,e,url.searchParams.get('date')));return;}
    if(suffix==='/api/notifications'&&req.method==='GET'){json(res,200,db.prepare("SELECT * FROM notifications WHERE tenant_id=? AND account_id=? ORDER BY created_at DESC LIMIT 100").all(t.id,''));return;}
    if(suffix==='/api/notifications/read'&&req.method==='POST'){const input=await readJSON(req),ids=Array.isArray(input.ids)?input.ids.slice(0,200).map(String):null,stamp=store.now();
     if(ids)for(const id of ids)db.prepare("UPDATE notifications SET read_at=? WHERE tenant_id=? AND account_id='' AND id=? AND read_at IS NULL").run(stamp,t.id,id);else db.prepare("UPDATE notifications SET read_at=? WHERE tenant_id=? AND account_id='' AND read_at IS NULL").run(stamp,t.id);json(res,200,{ok:true});return;}
    if(suffix.startsWith('/api/printing')){
     const admin=()=>store.requireMember(account,t,{admin:true});
     if(suffix==='/api/printing'&&req.method==='GET'){json(res,200,{...printing.summary(t.id),download:'/downloads/robo-impressao-windows.zip',routes:PRINT_ROUTES,latest:AGENT_VERSION});return;}
     if(suffix==='/api/printing'&&req.method==='PUT'){admin();json(res,200,printing.saveSettings(t.id,await readJSON(req)));return;}
     if(suffix==='/api/printing/receipt'&&req.method==='PUT'){admin();json(res,200,printing.saveReceipt(t.id,await readJSON(req)));return;}
     if(suffix==='/api/printing/pair'&&req.method==='POST'){admin();json(res,201,printing.pairCode(t.id));return;}
     const ag=suffix.match(/^\/api\/printing\/agents\/([a-f0-9-]{36})$/);if(ag&&req.method==='DELETE'){admin();json(res,200,printing.revoke(t.id,ag[1]));return;}
     if(suffix==='/api/printing/test'&&req.method==='POST'){admin();const input=await readJSON(req),route=PRINT_ROUTES.find(r=>r[0]===input.route);if(!route)throw fail('Destino inválido.');const s=printing.settings(t.id).routes[route[0]];if(!s)throw fail('Escolha a impressora deste destino e salve antes do teste.');json(res,201,printing.enqueue(t.id,{key:'teste-'+randomUUID(),route:route[0],by:account.name,doc:testDoc({arena:t.name,route:route[1],printer:s.printer})}));return;}
     // Impressão pedida pela tela (cupom, caixa, reimpressão): vai para o robô; sem robô, a tela usa o navegador.
     if(suffix==='/api/printing/print'&&req.method==='POST'){const input=await readJSON(req,1500000),route=PRINT_ROUTES.some(r=>r[0]===input.route)?input.route:'balcao';const job=printing.enqueue(t.id,{key:input.key?'tela-'+String(input.key).slice(0,120):undefined,route,by:account.name,doc:input.doc});json(res,job?201:200,{queued:!!job,job});return;}
     const jr=suffix.match(/^\/api\/printing\/jobs\/([a-f0-9-]{36})\/(reprint|retry)$/);if(jr&&req.method==='POST'){json(res,200,jr[2]==='retry'?printing.retry(t.id,jr[1]):printing.reprint(t.id,jr[1],account.name));return;}
     throw fail('Rota não encontrada.',404);
    }
    if(suffix==='/api/reviews'&&req.method==='GET'){json(res,200,{summary:reviews.summary(t.id),list:reviews.list(t.id,{hidden:true,limit:100})});return;}
    const rv=suffix.match(/^\/api\/reviews\/([a-f0-9-]{36})\/(reply|flag)$/);
    if(rv&&req.method==='POST'){store.requireMember(account,t,{admin:true});const input=await readJSON(req);
     if(rv[2]==='flag'){json(res,200,reviews.flag(t.id,rv[1],input.reason));return;}
     const r=reviews.reply(t.id,rv[1],input.text,account.name);if(r.review.reply)tellPlayer(t.id,'review-reply-'+rv[1]+'-'+r.review.replyAt,r.accountId,'A arena respondeu sua avaliação',r.review.reply.slice(0,300));json(res,200,r.review);return;}
    if(suffix==='/api/referrals'&&req.method==='GET'){const code=db.prepare('SELECT code FROM referrals WHERE tenant_id=?').get(t.id)?.code;json(res,200,{code,link:publicUrl?publicUrl+'/cadastro?ref='+code:null,count:db.prepare('SELECT count(*) AS total FROM referrals WHERE referred_by=?').get(t.id).total,rewardEnabled:false});return;}
    req.url=suffix+url.search;try{await e.listeners('request')[0](req,res);}finally{trusted.delete(req);}return;
   }
   if(!['GET','HEAD'].includes(req.method))throw fail('Método inválido.',405);await serveFile(req,res,'/index.html');return;
  }
  // Aviso da PixPDV: endereço secreto por arena; o conteúdo só identifica a cobrança e a confirmação é feita pela consulta à API.
  const pixHook=path.match(/^\/api\/pixpdv\/([a-f0-9-]{36})\/([a-f0-9]{32})$/);
  if(pixHook){if(req.method!=='POST')throw fail('Método inválido.',405);const t=store.tenant(pixHook[1]),secret=t&&integrations.get(t.id,'pixpdv').hookToken;
   if(!secret||secret.length!==pixHook[2].length||!timingSafeEqual(Buffer.from(secret),Buffer.from(pixHook[2])))throw fail('Aviso não reconhecido.',404);
   const e=await engine(t);json(res,200,await e.business.pix.webhook(await readJSON(req)));return;}
  const publicMatch=path.match(/^\/reservar\/([a-z0-9-]+)(\/api(?:\/.*)?)?$/);
  if(publicMatch){let t=store.bySlug(publicMatch[1]);if(!t&&publicMatch[1]==='demonstracao')t=(await demo()).t;const suffix=publicMatch[2];
   // Prévia para o dono/administrador da arena: funciona mesmo sem publicar, só leitura, e pode abrir dentro da gestão.
   // A página da demonstração é pública e funciona como prévia: dá para ver tudo, mas não entrar nem reservar.
   const preview=t&&(t.is_demo||url.searchParams.get('previa')==='1'&&store.accessible(t));
   if(preview){if(t.is_demo){if(!store.portal(t).published)await demo();}else{const owner=store.authenticate(req);if(!owner)throw fail('Entre na gestão da arena para ver a prévia.',401);store.requireMember(owner.account,t,{admin:true});}
    if(url.searchParams.get('previa')==='1'){res.setHeader('X-Frame-Options','SAMEORIGIN');res.setHeader('Content-Security-Policy',String(res.getHeader('Content-Security-Policy')).replace("frame-ancestors 'none'","frame-ancestors 'self'"));}
    if(!suffix){if(!['GET','HEAD'].includes(req.method))throw fail('Método inválido.',405);await serveFile(req,res,'/platform.html');return;}
    const action=suffix.slice(4);if(req.method!=='GET'||!(['/session','/availability','/weather','/reviews'].includes(action)||/^\/photo\//.test(action)))throw fail(t.is_demo?'Na demonstração não é possível entrar nem reservar.':'Na prévia não é possível entrar nem reservar.',403);
    if(action==='/session'){const portal=store.portal(t);json(res,200,{user:null,csrf:null,preview:true,demo:!!t.is_demo,portal:{...portal,policyText:describePolicy(portal.cancel)},name:t.name,emailVerificationRequired:requireEmailVerification});return;}
    const e=t.is_demo?(await demo()).e:await engine(t),booking=createPublicBooking({store,engine:e,tenant:t,onlinePayments:t.is_demo||featureOn(store.features(t.id),'pagamentos-online')});const pic=action.match(/^\/photo\/([a-zA-Z0-9-]+)$/);if(pic&&req.method==='GET'){const row=booking.photo(pic[1]);if(!row)throw fail('Foto não encontrada.',404);res.writeHead(200,{'Content-Type':row.mime,'Cache-Control':'public, max-age=86400'});res.end(Buffer.from(row.data));return;}if(action==='/weather'){json(res,200,await weatherFor(t,e,url.searchParams.get('date')));return;}json(res,200,{courts:booking.availability(url.searchParams.get('date')),materials:booking.rentals(),paymentReady:booking.paymentReady(),paymentProvider:booking.provider(),coupons:featureOn(store.features(t.id),'promocoes')&&e.business.rows('cupons').some(x=>x.status==='Ativo')});return;}
   if(!t||!store.portal(t).published||!store.accessible(t)||!featureOn(store.features(t.id),'reserva-online')){if(!suffix&&['GET','HEAD'].includes(req.method)){await serveFile(req,res,'/reserva-indisponivel.html',404);return;}throw fail('Página de reservas indisponível.',404);}if(!suffix){if(!['GET','HEAD'].includes(req.method))throw fail('Método inválido.',405);await serveFile(req,res,'/platform.html',200,home?t.slug:'');return;}
   assertOrigin(req);const session=store.authenticate(req,t.id),action=suffix.slice(4);if(action==='/session'&&req.method==='GET'){const portal=store.portal(t);json(res,200,{user:store.safeAccount(session?.account),csrf:session?.csrf||null,portal:{...portal,policyText:describePolicy(portal.cancel)},name:t.name,emailVerificationRequired:requireEmailVerification});return;}
   if(['/register','/login','/forgot','/resend'].includes(action)&&req.method==='POST'){const input=await readJSON(req);store.rate(req,t.id+action,input.email||'');if(action==='/login'){json(res,200,store.setSession(res,store.login(input,t.id),t.id,home));return;}if(action==='/register'){json(res,201,store.register(input,t.id));void integrations.flush().catch(()=>{});return;}json(res,200,store.requestToken(input,t.id,action==='/resend'?'verify':'reset'));void integrations.flush().catch(()=>{});return;}
   const e=await engine(t),booking=createPublicBooking({store,engine:e,tenant:t,onlinePayments:t.is_demo||featureOn(store.features(t.id),'pagamentos-online'),mail:playerMail,pageUrl:store.domains.pageUrl(t,publicUrl)});const pic=action.match(/^\/photo\/([a-zA-Z0-9-]+)$/);if(pic&&req.method==='GET'){const row=booking.photo(pic[1]);if(!row)throw fail('Foto não encontrada.',404);res.writeHead(200,{'Content-Type':row.mime,'Cache-Control':'public, max-age=86400'});res.end(Buffer.from(row.data));return;}if(action==='/weather'&&req.method==='GET'){json(res,200,await weatherFor(t,e,url.searchParams.get('date')));return;}
   const invite=action.match(/^\/split\/([a-f0-9]{32})$/);if(invite&&req.method==='GET'){json(res,200,booking.splitInvite(invite[1],session?.account||null));return;}
   if(action==='/availability'&&req.method==='GET'){json(res,200,{courts:booking.availability(url.searchParams.get('date'),session?.account||null),materials:booking.rentals(),paymentReady:booking.paymentReady(),paymentProvider:booking.provider(),coupons:featureOn(store.features(t.id),'promocoes')&&e.business.rows('cupons').some(x=>x.status==='Ativo')});return;}
   if(action==='/reviews'&&req.method==='GET'){const who=session?.account||null;json(res,200,{summary:reviews.summary(t.id),list:reviews.list(t.id,{limit:20}),mine:who?reviews.mine(t.id,who.id):null,canReview:who?booking.played(who):false});return;}
   const account=csrf(req,session);
   if(action==='/reviews'&&req.method==='POST'){store.rate(req,t.id+':review',account.id);const r=reviews.save(t.id,account,await readJSON(req),{played:booking.played(account)});
    staffAlert(t.id,'review-'+r.review.id+'-'+r.review.updatedAt,r.created?'Nova avaliação na página de reservas':'Avaliação atualizada',`${'★'.repeat(r.review.rating)}${'☆'.repeat(5-r.review.rating)} · ${r.review.author}${r.review.comment?': '+r.review.comment.slice(0,200):''}`);json(res,r.created?201:200,r.review);return;}
   if(action==='/notifications'&&req.method==='GET'){json(res,200,db.prepare('SELECT id,title,content,read_at,created_at FROM notifications WHERE tenant_id=? AND account_id=? ORDER BY created_at DESC LIMIT 50').all(t.id,account.id));return;}
   if(action==='/notifications/read'&&req.method==='POST'){db.prepare('UPDATE notifications SET read_at=? WHERE tenant_id=? AND account_id=? AND read_at IS NULL').run(store.now(),t.id,account.id);json(res,200,{ok:true});return;}
   if(action==='/logout'&&req.method==='POST'){store.logout(res,session,t.id,home);json(res,200,{ok:true});return;}
   if(action==='/profile'&&req.method==='GET'){json(res,200,booking.profile(account));return;}
   if(action==='/profile'&&req.method==='POST'){store.rate(req,t.id+':profile',account.id);json(res,200,booking.saveProfile(account,await readJSON(req)));return;}
   if(action==='/bookings'&&req.method==='GET'){json(res,200,booking.ownBookings(account));return;}
   if(['/loyalty','/loyalty/redeem','/coupon'].includes(action)&&!featureOn(store.features(t.id),'promocoes'))throw fail('Recurso desligado nesta arena.',404);
   if(action==='/loyalty'&&req.method==='GET'){json(res,200,booking.loyaltyView(account));return;}
   if(action==='/loyalty/redeem'&&req.method==='POST'){store.rate(req,t.id+':redeem',account.id);json(res,200,booking.loyaltyRedeem(account));return;}
   if(action==='/coupon'&&req.method==='POST'){store.rate(req,t.id+':coupon',account.id);json(res,200,booking.couponQuote(account,await readJSON(req)));return;}
   if(action==='/waitlist'&&req.method==='GET'){json(res,200,booking.waitlistOf(account));return;}
   if(action==='/waitlist'&&req.method==='POST'){store.rate(req,t.id+':waitlist',account.id);json(res,201,booking.waitlistJoin(account,await readJSON(req)));return;}
   const leave=action.match(/^\/waitlist\/([a-f0-9-]{36})\/leave$/);if(leave&&req.method==='POST'){json(res,200,booking.waitlistLeave(account,leave[1]));return;}
   const claim=action.match(/^\/split\/([a-f0-9]{32})\/claim$/);if(claim&&req.method==='POST'){store.rate(req,t.id+':split',account.id);json(res,200,booking.splitClaim(claim[1],account));return;}
   const split=action.match(/^\/bookings\/([a-zA-Z0-9-]+)\/split(?:\/(pay|pix))?$/);if(split&&req.method==='POST'){store.rate(req,t.id+':split',account.id);const input=await readJSON(req);json(res,200,!split[2]?booking.splitStart(account,split[1],input):split[2]==='pay'?await booking.splitPay(account,split[1],input.shareId):await booking.splitPixStatus(account,split[1],input.shareId));return;}
   if(action==='/bookings'&&req.method==='POST'){store.rate(req,t.id+':booking',account.id);const saved=booking.reserve(account,await readJSON(req));json(res,201,saved);return;}
   const pixCheck=action.match(/^\/bookings\/([a-zA-Z0-9-]+)\/pix$/);if(pixCheck&&req.method==='POST'){json(res,200,await booking.pixStatus(account,pixCheck[1]));return;}
   const payment=action.match(/^\/bookings\/([a-zA-Z0-9-]+)\/(checkout|reconcile|cancel)$/);if(payment&&req.method==='POST'){store.rate(req,t.id+':booking-'+payment[2],account.id);json(res,200,payment[2]==='checkout'?await booking.checkout(account,payment[1]):payment[2]==='cancel'?booking.cancel(account,payment[1],await readJSON(req)):await booking.reconcile(account,payment[1],(await readJSON(req)).paymentId));return;}
   throw fail('Rota não encontrada.',404);
  }
  // Robô de impressão: chave própria (Bearer), sem cookie nem verificação de origem.
  if(path.startsWith('/api/print-agent/')){
   if(path==='/api/print-agent/pair'&&req.method==='POST'){store.rate(req,path);json(res,201,printing.pair(await readJSON(req)));return;}
   const agent=printing.auth(String(req.headers.authorization||'').replace(/^Bearer\s+/i,''));
   if(path==='/api/print-agent/hello'&&req.method==='POST'){json(res,200,printing.hello(agent,await readJSON(req)));return;}
   if(path==='/api/print-agent/jobs'&&req.method==='GET'){json(res,200,printing.next(agent));return;}
   const job=path.match(/^\/api\/print-agent\/jobs\/([a-f0-9-]{36})$/);if(job&&req.method==='POST'){json(res,200,printing.finish(agent,job[1],await readJSON(req)));return;}
   throw fail('Rota não encontrada.',404);
  }
  if(path==='/downloads/robo-impressao-windows.zip'&&req.method==='GET'){
   const host=String(req.headers.host||'').toLowerCase(),server=publicUrl?publicUrl.replace(/\/$/,''):/^[a-z0-9.-]+(:\d{1,5})?$/.test(host)?'http://'+host:'';
   const dir=join(root,'agent','windows'),bom=name=>/\.(ps1|txt)$/.test(name);
   const files=await Promise.all(['Instalar.cmd','instalar.ps1','agente.ps1','impressora.ico','LEIA-ME.txt'].map(async name=>{const data=await readFile(join(dir,name));return{name:'QuadraRapida-Impressao/'+name,data:bom(name)?Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),data]):data};}));
   files.push({name:'QuadraRapida-Impressao/servidor.json',data:JSON.stringify({server},null,2)});
   const zip=makeZip(files);res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="QuadraRapida-Impressao.zip"','Content-Length':zip.length,'Cache-Control':'no-store'});res.end(zip);return;
  }
  if(path.startsWith('/api/')){
   assertOrigin(req);const session=store.authenticate(req);
   if(path==='/api/session'&&req.method==='GET'){json(res,200,{user:store.safeAccount(session?.account),reseller:session?store.resellerOf(session.account.id):null,csrf:session?.csrf||null,companies:session?store.memberships(session.account.id):[],smtpConfigured:integrations.status('platform','smtp').configured,emailVerificationRequired:requireEmailVerification,domainConfigured:!!publicUrl,localUrl:publicUrl?null:localUrl()||null});return;}
   if(path==='/api/onboarding/options'&&req.method==='GET'){json(res,200,{sports:sportOptions,floors:floorOptions,states,weekDays,maxCourts:MAX_COURTS});return;}
   if(path==='/api/onboarding/cities'&&req.method==='GET'){const uf=String(url.searchParams.get('uf')||'').toUpperCase();if(!states.includes(uf))throw fail('UF inválida.');res.setHeader('Cache-Control','public, max-age=86400');json(res,200,{uf,cities:citiesOf(uf)});return;}
   if(path==='/api/onboarding/slug'&&req.method==='GET'){const value=String(url.searchParams.get('value')||'').toLowerCase();const valid=/^[a-z0-9][a-z0-9-]{2,46}[a-z0-9]$/.test(value)&&!['admin','api','app','assets','platform'].includes(value);json(res,200,{value,valid,available:valid&&!store.bySlug(value)});return;}
   const cep=path.match(/^\/api\/onboarding\/cep\/([^/]*)$/);if(cep&&req.method==='GET'){if(!/^\d{8}$/.test(cep[1]))throw fail('CEP inválido.');store.rate(req,'/api/onboarding/cep');json(res,200,await cepLookup(cep[1]));return;}
   if(['/api/auth/register','/api/auth/login','/api/auth/forgot','/api/auth/resend','/api/auth/consume'].includes(path)&&req.method==='POST'){
    const input=await readJSON(req);store.rate(req,path,input.email||'');if(path.endsWith('/login')){json(res,200,store.setSession(res,store.login(input)));return;}if(path.endsWith('/register')){json(res,201,await registerCompany(input));void integrations.flush().catch(()=>{});return;}if(path.endsWith('/consume')){const {accountId,...result}=store.consume(input);if(input.purpose==='verify')for(const t of db.prepare('SELECT * FROM tenants WHERE owner_id=? AND is_demo=0').all(accountId))notifyLead(t);json(res,200,result);return;}json(res,200,store.requestToken(input,'',path.endsWith('/resend')?'verify':'reset'));void integrations.flush().catch(()=>{});return;
   }
   const account=csrf(req,session);
   if(path==='/api/auth/logout'&&req.method==='POST'){store.logout(res,session);json(res,200,{ok:true});return;}
   if(path==='/api/companies'&&req.method==='GET'){json(res,200,companiesData(account));return;}
   // Revenda: só as arenas cujas licenças são dela no License Control. Somente leitura.
   if(path==='/api/revenda/arenas'&&req.method==='GET'){const reseller=store.resellerOf(account.id);if(!reseller)throw fail('Esta conta não tem acesso de revenda.',403);const info=licenses.resellers().find(r=>r.id===reseller);json(res,200,{reseller:{id:reseller,name:info?.name||reseller},arenas:resellerArenas(reseller)});return;}
   if(path.startsWith('/api/admin/')){
    administrator(account);
    if(path==='/api/admin/overview'&&req.method==='GET'){json(res,200,{featureCatalog:FEATURES.map(({key,label,description,icon,locked,optIn})=>({key,label,description,icon,locked:!!locked,optIn:!!optIn})),featureDefaults:store.featureDefaults(),tenants:tenantSummary(),licenses:licenses.list(),licenseSync:{configured:licenses.configured,path:LICENSE_SYNC_PATH,url:(publicUrl||localUrl()||'')+LICENSE_SYNC_PATH},smtp:integrations.status('platform','smtp'),leads:store.leadRecipients(),mail:db.prepare('SELECT status,count(*) AS total FROM mail_outbox GROUP BY status').all(),publicUrl,localUrl:publicUrl?null:localUrl()||null,mode,resellers:resellerSummary(),audit:db.prepare('SELECT * FROM platform_audit ORDER BY id DESC LIMIT 100').all()});return;}
    const resellerMember=path.match(/^\/api\/admin\/resellers\/([A-Za-z0-9._:-]{1,100})\/members(?:\/([a-f0-9-]{36}))?$/);
    if(resellerMember){if(req.method==='POST'&&!resellerMember[2]){json(res,200,store.addResellerMember(account,resellerMember[1],await readJSON(req)));return;}if(req.method==='DELETE'&&resellerMember[2]){json(res,200,store.removeResellerMember(account,resellerMember[1],resellerMember[2]));return;}throw fail('Método inválido.',405);}
    const company=path.match(/^\/api\/admin\/tenants\/([a-f0-9-]{36})(?:\/(access|reset-owner|cnpj|lead|features))?$/);if(company&&req.method==='POST'){const t=store.tenant(company[1]);if(!t)throw fail('Empresa não encontrada.',404);if(company[2]==='features'){json(res,200,{features:store.saveFeatures(account,t,await readJSON(req))});return;}if(company[2]==='lead'){json(res,200,store.setLead(account,t,await readJSON(req)));return;}if(company[2]==='cnpj'){json(res,200,store.setCnpj(account,t,(await readJSON(req)).cnpj));return;}if(company[2]==='access'){const input=await readJSON(req);const modes=mode==='test'?['license','disabled','manual']:['license','disabled'];if(!modes.includes(input.mode))throw fail(input.mode==='manual'?'A liberação manual só existe na demonstração. Em produção, o acesso vem da licença no License Control.':'Modo inválido.');db.prepare('UPDATE tenants SET access_mode=? WHERE id=?').run(input.mode,t.id);store.audit(account.id,'set_access_'+input.mode,t.id);json(res,200,{ok:true});return;}if(company[2]==='reset-owner'){store.transaction(()=>store.queueToken(store.accountById(t.owner_id),'reset'));store.audit(account.id,'request_password_reset',t.owner_id);void integrations.flush().catch(()=>{});json(res,200,{ok:true,mailQueued:true});return;}}
    if(path==='/api/admin/settings/features'){if(req.method==='GET'){json(res,200,{catalog:FEATURES.map(({key,label,description,icon,locked,optIn})=>({key,label,description,icon,locked:!!locked,optIn:!!optIn})),defaults:store.featureDefaults()});return;}if(req.method==='PUT'){json(res,200,{defaults:store.saveFeatureDefaults(account,await readJSON(req))});return;}throw fail('Método inválido.',405);}
    if(path==='/api/admin/reviews'&&req.method==='GET'){json(res,200,reviews.adminList());return;}
    const mod=path.match(/^\/api\/admin\/reviews\/([a-f0-9-]{36})$/);if(mod&&req.method==='POST'){const input=await readJSON(req);json(res,200,reviews.moderate(mod[1],{hidden:!!input.hidden,reason:input.reason}));return;}
    if(path==='/api/admin/settings/leads'){if(req.method==='GET'){json(res,200,store.leadRecipients());return;}if(req.method==='PUT'){json(res,200,store.saveLeadRecipients(account,await readJSON(req)));return;}throw fail('Método inválido.',405);}
    const provider=path.match(/^\/api\/admin\/integrations\/(smtp)(?:\/(verify|flush))?$/);if(provider){const[,name,action]=provider;if(req.method==='GET'&&!action){json(res,200,integrations.status('platform',name));return;}if(req.method==='PUT'&&!action){integrations.save('platform',name,await readJSON(req));store.audit(account.id,'configure_platform_'+name,'platform');json(res,200,integrations.status('platform',name));return;}if(req.method==='POST'&&action==='verify'){json(res,200,await integrations.verifySmtp());return;}if(req.method==='POST'&&action==='flush'){await integrations.flush({force:true});json(res,200,{ok:true});return;}throw fail('Método inválido.',405);}
    throw fail('Rota não encontrada.',404);
   }
   throw fail('Rota não encontrada.',404);
  }
  if(!['GET','HEAD'].includes(req.method))throw fail('Método inválido.',405);
  if(['/','/admin','/conta','/cadastro','/entrar','/acesso','/recuperar-senha'].includes(path)){await serveFile(req,res,'/platform.html');return;}
  if(path.startsWith('/data/')||path.startsWith('/.'))throw fail('Arquivo não encontrado.',404);await serveFile(req,res,path);
 }catch(error){if(!res.headersSent)json(res,error.status||500,{error:error.status?error.message:'Não foi possível concluir a operação.'});else res.end();}});
 // A cada minuto: fila de e-mails e liberação de reservas "pagar agora" que passaram do prazo.
 const releaseHolds=async()=>{for(const {tenant_id} of db.prepare("SELECT DISTINCT tenant_id FROM booking_holds WHERE mode='online' AND released_at IS NULL AND hold_until<?").all(new Date(Date.now()-120000).toISOString())){try{const t=store.tenant(tenant_id);if(t)createPublicBooking({store,engine:await engine(t),tenant:t,onlinePayments:featureOn(store.features(t.id),'pagamentos-online'),mail:playerMail,pageUrl:store.domains.pageUrl(t,publicUrl)}).releaseExpired();}catch(error){console.error('Liberação de reservas:',error.message);}}
  // Lista de espera e divisões em aberto: avisos e prazos andam mesmo sem ninguém abrir a página.
  for(const {tenant_id} of db.prepare("SELECT tenant_id FROM waitlist WHERE status IN ('aguardando','oferecido') UNION SELECT tenant_id FROM booking_splits WHERE status='aberta'").all()){try{const t=store.tenant(tenant_id);if(t&&!t.is_demo)createPublicBooking({store,engine:await engine(t),tenant:t,onlinePayments:featureOn(store.features(t.id),'pagamentos-online'),mail:playerMail,pageUrl:store.domains.pageUrl(t,publicUrl)}).sweep();}catch(error){console.error('Lista de espera e divisão:',error.message);}}};
 // Pix em aberto: consulta a PixPDV caso o aviso (webhook) não tenha chegado.
 const pollPix=async()=>{for(const {scope} of db.prepare("SELECT scope FROM integrations WHERE provider='pixpdv'").all()){try{const t=store.tenant(scope);if(!t)continue;const e=await engine(t);for(const id of e.business.pix.pending())await e.business.pix.reconcile(id,'pixpdv-consulta').catch(()=>{});}catch(error){console.error('Consulta Pix:',error.message);}}};
 // Domínios próprios: confere os que aguardam propagação e, uma vez por dia, os que já estão no ar.
 let domainsBusy=false;const pollDomains=async()=>{if(domainsBusy)return;domainsBusy=true;try{await store.domains.poll(domainChanged);}catch(error){console.error('Domínios próprios:',error.message);}finally{domainsBusy=false;}};
 timer=setInterval(()=>{void integrations.flush().catch(()=>{});void pollPix().finally(releaseHolds).finally(()=>mpRefunds.poll());void pollDomains();},60000);timer.unref();
 server.on('close',()=>{clearInterval(timer);for(const value of engines.values())void value.then(e=>e.business.close());store.close();});
 server.platform={store,engine,licenses,mpRefunds,initializeAdmin:store.initializeAdmin};return server;
}
// Consulta pública de CEP feita pelo servidor (a política de segurança impede o navegador de chamar outros domínios).
// ViaCEP como fonte principal e BrasilAPI como reserva; "não encontrado" de uma fonte não é tratado como falha.
export async function lookupCep(cep){
 const sources=[
  async()=>{const r=await fetch('https://viacep.com.br/ws/'+cep+'/json/',{signal:AbortSignal.timeout(5000)});if(!r.ok)throw new Error();const v=await r.json();return v.erro?{found:false}:{found:true,street:String(v.logradouro||''),district:String(v.bairro||''),city:String(v.localidade||''),state:String(v.uf||'')};},
  async()=>{const r=await fetch('https://brasilapi.com.br/api/cep/v1/'+cep,{signal:AbortSignal.timeout(5000)});if(r.status===404)return {found:false};if(!r.ok)throw new Error();const v=await r.json();return {found:true,street:String(v.street||''),district:String(v.neighborhood||''),city:String(v.city||''),state:String(v.state||'')};},
 ];
 let notFound=false;for(const source of sources){try{const result=await source();if(result.found)return result;notFound=true;}catch{}}
 return notFound?{found:false}:{found:false,unavailable:true};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const server=await createPlatform();server.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>console.log('Plataforma iniciada. Administração: /admin. Empresas: /conta. Reservas: /reservar/{empresa}.'));
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
}
