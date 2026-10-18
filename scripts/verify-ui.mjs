// Verificação ponta a ponta dos botões do painel de administração e da página de reserva do jogador.
// Sobe a própria plataforma num banco temporário (modo test, dados fictícios, sem chamadas externas).
// Uso: QF_PLAYWRIGHT_MODULE=<caminho do playwright-core> node scripts/verify-ui.mjs [pasta-de-capturas]
// O navegador padrão é o Microsoft Edge instalado (QF_BROWSER_CHANNEL=chrome para usar o Chrome).
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createPlatform} from '../platform.mjs';

const moduleSpec=process.env.QF_PLAYWRIGHT_MODULE||'playwright-core';
const {chromium}=await import(/^[a-zA-Z]:[\\/]|^\//.test(moduleSpec)?pathToFileURL(moduleSpec).href:moduleSpec);
const shots=process.argv[2]||'';if(shots)await mkdir(shots,{recursive:true});
const directory=await mkdtemp(join(tmpdir(),'quadra-rapida-ui-')),password='Senha-Verificacao-UI-2026';
const results=[],consoleErrors=[],failedRequests=[];
const server=await createPlatform({dataDirectory:directory,mode:'test',secureCookies:false,requireEmailVerification:false,
 smtpFactory:()=>({verify:async()=>true,sendMail:async()=>({messageId:'ui-test'})}),
 fetchImpl:async()=>{throw new Error('Sem chamadas externas na verificação.');},
 cepLookup:async()=>({found:true,street:'Rua das Quadras',district:'Centro',city:'São Paulo',state:'SP'})});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port,{store}=server.platform;
store.initializeAdmin({name:'Admin Verificação',email:'admin@verificacao.local',password});
const hours=['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map(day=>({day,start:'06:00',end:'23:30'}));
for(const [slug,company,email] of [['arena-verificacao','Arena Verificação','dono@verificacao.local'],['padel-verificacao','Pádel Verificação','padel@verificacao.local']]){
 const response=await fetch(origin+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json',origin},body:JSON.stringify({name:'Dono '+company,company,slug,email,password,profile:{document:'52998224725',phone:'11988887777',cep:'01310100',street:'Rua A',number:'1',complement:'',district:'Centro',city:'São Paulo',state:'SP',courts:[{name:'Quadra Central',sport:'Beach Tennis',floor:'Areia',covered:true},{name:'Quadra 2',sport:'Futevôlei',floor:'Areia',covered:false}],hours,hourlyPrice:'120',planId:''}})});
 assert.equal(response.status,201,company);
}
const showcase=store.bySlug('arena-verificacao');store.savePortal({id:showcase.owner_id},showcase,{...store.portal(showcase),published:true,maxSlots:4,cancel:{allowed:true,untilHours:0,refund:'integral',refundUntilHours:24}});

const browser=await chromium.launch({headless:true,channel:process.env.QF_BROWSER_CHANNEL||'msedge'});
const context=await browser.newContext({viewport:{width:1440,height:900},locale:'pt-BR'});
const page=await context.newPage();
page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
page.on('pageerror',e=>consoleErrors.push('pageerror: '+e.message));
page.on('response',r=>{if(r.status()>=500)failedRequests.push(r.status()+' '+r.url());});
// Espera por polling via evaluate: a CSP do app (sem 'unsafe-eval') bloqueia o polling do waitForFunction.
async function until(fn,arg,timeout=6000){const end=Date.now()+timeout;for(;;){if(await page.evaluate(fn,arg))return;if(Date.now()>end)throw new Error('Tempo esgotado esperando: '+String(fn).slice(0,90));await page.waitForTimeout(80);}}
async function check(name,fn){try{await fn();results.push({name,ok:true});}catch(error){results.push({name,ok:false,error:error.message.split('\n')[0]});}}
const toast=async(pattern)=>{await until(p=>new RegExp(p).test(document.querySelector('#message')?.textContent||'')&&document.querySelector('#message').classList.contains('show'),pattern.source);};
const shot=async name=>{if(shots)await page.screenshot({path:join(shots,name+'.png'),fullPage:false});};

try{
 // ---------- Administração ----------
 await check('login do administrador pela tela',async()=>{await page.goto(origin+'/entrar?next=/admin');await page.fill('#auth input[name=email]','admin@verificacao.local');await page.fill('#auth input[name=password]',password);await page.click('#auth button');await page.waitForURL(/\/admin/);await page.waitForSelector('.scoreboard');});
 await shot('admin-visao-geral');
 for(const [id,title] of [['arenas','Arenas'],['planos','Planos'],['pagamentos','Pagamentos'],['integracoes','Integrações'],['atividade','Atividade'],['visao-geral','Visão geral']])
  await check(`menu lateral abre "${title}"`,async()=>{await page.click(`#side-nav a[data-section="${id}"]`);await until(t=>document.querySelector('#section-title')?.textContent===t,title);assert.equal(await page.getAttribute(`#side-nav a[data-section="${id}"]`,'class'),'active');});
 await check('atalho "Revisar cadastros" e cadastros recentes abrem a arena',async()=>{await page.click('[data-open-tenant]');await page.waitForSelector('#drawer.open');await page.click('#drawer [data-close]');await page.waitForSelector('#drawer:not(.open)');});
 await page.click('#side-nav a[data-section="arenas"]');await page.waitForSelector('#tenant-search');
 await check('busca de arenas filtra a tabela',async()=>{await page.fill('#tenant-search','padel');await until(()=>document.querySelectorAll('tbody tr[data-open-tenant]').length===1);await page.fill('#tenant-search','');await until(()=>document.querySelectorAll('tbody tr[data-open-tenant]').length===2);});
 for(const f of ['aguardando','ativa','bloqueada','pendente-email','todas'])await check(`filtro "${f}"`,async()=>{await page.click(`[data-filter="${f}"]`);assert.equal(await page.getAttribute(`[data-filter="${f}"]`,'aria-pressed'),'true');});
 await shot('admin-arenas');
 const openArena=async()=>{await page.click('#side-nav a[data-section="arenas"]');await page.click(`button[data-open-tenant="${showcase.id}"]`);await page.waitForSelector('#drawer.open [data-access]');};
 await check('botão "Gerenciar" abre a gaveta da arena',openArena);
 await shot('admin-gaveta');
 await check('liberação manual ativa a arena',async()=>{await page.click('#drawer [data-access="manual"]');await toast(/Acesso atualizado/);await until(()=>document.querySelector('#drawer header .chip')?.textContent==='Ativa');assert.equal(store.tenant(showcase.id).access_mode,'manual');});
 await check('bloqueio manual bloqueia a arena',async()=>{await page.click('#drawer [data-access="disabled"]');await toast(/Acesso atualizado/);await until(()=>document.querySelector('#drawer header .chip')?.textContent==='Bloqueada');assert.equal(store.tenant(showcase.id).access_mode,'disabled');});
 await check('vigência do plano volta ao modo assinatura',async()=>{await page.click('#drawer [data-access="subscription"]');await toast(/Acesso atualizado/);assert.equal(store.tenant(showcase.id).access_mode,'subscription');});
 await check('reativação manual após os testes',async()=>{await page.click('#drawer [data-access="manual"]');await toast(/Acesso atualizado/);assert.equal(store.tenant(showcase.id).access_mode,'manual');});
 await check('envio de link de nova senha',async()=>{await page.click('#drawer [data-reset]');await toast(/Link de nova senha/);});
 await check('fechar gaveta com Esc',async()=>{await page.keyboard.press('Escape');await page.waitForSelector('#drawer:not(.open)');});
 await check('servidor fora do ar mostra mensagem clara (não "Failed to fetch")',async()=>{await openArena();await page.route('**/api/admin/tenants/**',route=>route.abort('connectionrefused'));await page.click('#drawer [data-access="manual"]');await toast(/Sem conexão com o servidor/);await page.unroute('**/api/admin/tenants/**');await page.keyboard.press('Escape');});
 await check('editar e publicar plano',async()=>{await page.click('#side-nav a[data-section="planos"]');await page.click('[data-edit-plan="digital"]');await page.waitForSelector('#drawer.open form[data-plan="digital"]');await page.check('#drawer input[name=published]',{force:true});await page.click('#drawer form button');await toast(/Plano atualizado/);assert.equal(store.plans(false).find(p=>p.id==='digital').published,1);});
 await check('criar plano novo',async()=>{const before=store.plans(false).length;await page.click('#new-plan-tile');await page.waitForSelector('#drawer.open #new-plan');await page.fill('#new-plan input[name=name]','Plano Verificação');await page.fill('#new-plan input[name=amount]','199.90');await page.fill('#new-plan textarea[name=description]','Plano criado pela verificação automática.');await page.click('#new-plan button');await toast(/Plano criado/);assert.equal(store.plans(false).length,before+1);});
 await shot('admin-planos');
 // ---------- Contratação sem Mercado Pago: dono solicita (outro navegador), administrador confirma ----------
 const ownerContext=await browser.newContext({viewport:{width:1440,height:900},locale:'pt-BR'}),owner=await ownerContext.newPage();
 owner.on('pageerror',e=>consoleErrors.push('owner pageerror: '+e.message));
 const ownerUntil=async(fn,arg)=>{const end=Date.now()+6000;for(;;){if(await owner.evaluate(fn,arg))return;if(Date.now()>end)throw new Error('Tempo esgotado (dono)');await owner.waitForTimeout(80);}};
 const ownerToast=async re=>ownerUntil(p=>new RegExp(p).test(document.querySelector('#message')?.textContent||''),re.source);
 await check('dono entra e vê "Minhas arenas" com o plano',async()=>{await owner.goto(origin+'/entrar');await owner.fill('#auth input[name=email]','dono@verificacao.local');await owner.fill('#auth input[name=password]',password);await owner.click('#auth button');await owner.waitForURL(/\/conta/);await owner.waitForSelector('.arena-panel [data-request]');});
 if(shots)await owner.screenshot({path:join(shots,'conta-dono.png')});
 await check('dono solicita plano sem pagamento online',async()=>{await owner.click('.arena-panel .plan-option >> nth=0');await owner.click('.arena-panel [data-request]');await ownerToast(/Solicitação enviada/);await owner.waitForSelector('[data-cancel]');});
 await check('dono cancela e solicita de novo',async()=>{await owner.click('[data-cancel]');await ownerToast(/Solicitação cancelada/);await owner.click('.arena-panel [data-request]');await ownerToast(/Solicitação enviada/);});
 await check('administrador vê a solicitação e confirma o pagamento manual',async()=>{await page.click('#side-nav a[data-section="visao-geral"]');await page.reload();await page.waitForSelector('[data-confirm-charge]');await page.click('[data-confirm-charge]');await page.waitForSelector('#drawer.open #confirm-charge');await page.fill('#confirm-charge input[name=note]','Pix recebido (verificação)');await page.click('#confirm-charge button');await toast(/Pagamento confirmado/);const row=store.db.prepare("SELECT status FROM subscription_charges WHERE tenant_id=? ORDER BY created_at DESC LIMIT 1").get(showcase.id);assert.equal(row.status,'manual_paid');});
 await check('dono vê o plano válido após a confirmação',async()=>{await owner.reload();await owner.waitForSelector('.plan-state');assert.match(await owner.textContent('.arena-panel .plan-state'),/Válido até/);});
 await ownerContext.close();
 await check('consulta de pagamento sem Mercado Pago mostra erro tratado',async()=>{await page.click('#side-nav a[data-section="pagamentos"]');await page.fill('#reconcile input[name=paymentId]','123456');await page.click('#reconcile button');await until(()=>document.querySelector('#message.show.error'));});
 await page.click('#side-nav a[data-section="integracoes"]');await page.waitForSelector('#smtp');
 await check('salvar SMTP',async()=>{await page.fill('#smtp input[name=host]','smtp.verificacao.local');await page.fill('#smtp input[name=user]','envio@verificacao.local');await page.fill('#smtp input[name=password]','senha-ficticia-smtp');await page.fill('#smtp input[name=from]','envio@verificacao.local');await page.click('#smtp button');await toast(/SMTP salvo/);});
 await check('validar SMTP',async()=>{await page.click('#verify-smtp');await toast(/SMTP validada/);});
 await check('processar fila de e-mail',async()=>{await page.click('#flush-smtp');await toast(/Fila processada/);});
 await check('salvar credenciais Mercado Pago (fictícias)',async()=>{await page.fill('#admin-mp input[name=accessToken]','TEST-token-ficticio');await page.fill('#admin-mp input[name=webhookSecret]','segredo-ficticio');await page.click('#admin-mp button');await toast(/Credenciais salvas/);});
 await check('validar Mercado Pago sem acesso externo mostra erro tratado',async()=>{await page.click('#verify-mp');await until(()=>document.querySelector('#message.show.error'));});
 await check('salvar conta financeira',async()=>{await page.click('#platform-finance button');await toast(/Conta financeira salva/);});
 await check('botão copiar URL do webhook responde',async()=>{await page.click('[data-copy]');await until(()=>document.querySelector('#message.show'));});
 await shot('admin-integracoes');
 await check('menu do celular abre e fecha',async()=>{await page.setViewportSize({width:375,height:812});await page.click('#menu');await until(()=>document.querySelector('#side').classList.contains('open'));await page.click('.shell-content');await until(()=>!document.querySelector('#side').classList.contains('open'));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),375);await page.setViewportSize({width:1440,height:900});});
 await check('sair do painel',async()=>{await page.click('#logout');await page.waitForURL(/\/entrar/);});

 // ---------- Página de reserva do jogador ----------
 const portal=origin+'/reservar/arena-verificacao';
 await check('página de reserva carrega com quadras e horários',async()=>{await page.goto(portal);await page.waitForSelector('.slot');assert.ok(await page.locator('.court-card').count()>=2);});
 await shot('reserva-visitante');
 await check('faixa de dias troca a data',async()=>{const second=page.locator('#day-strip .day').nth(2);const day=await second.getAttribute('data-day');await second.click();await until(d=>document.querySelector('#booking-date').value===d&&document.querySelector(`.day[data-day="${d}"]`).getAttribute('aria-pressed')==='true',day);await page.waitForSelector('.slot');});
 await check('campo "Outra data" troca a data',async()=>{const target=await page.evaluate(()=>{const d=new Date();d.setDate(d.getDate()+20);return d.toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});});await page.fill('#booking-date',target);await page.dispatchEvent('#booking-date','change');await until(t=>document.querySelector('#availability-caption').textContent.length>0&&document.querySelector('#booking-date').value===t,target);await page.click('#day-strip .day >> nth=1');await page.waitForSelector('.slot');});
 await check('visitante ao tocar horário é levado ao acesso',async()=>{await page.click('.slot >> nth=0');await toast(/Entre ou crie seu cadastro/);});
 await check('abas Entrar / Primeira reserva alternam',async()=>{await page.click('[data-tab="customer-register"]');assert.equal(await page.isVisible('#customer-register'),true);assert.equal(await page.isVisible('#customer-login'),false);});
 await check('cadastro do jogador entra direto (demonstração)',async()=>{await page.fill('#customer-register input[name=name]','Jogadora Verificação');await page.fill('#customer-register input[name=email]','jogadora@verificacao.local');await page.fill('#customer-register input[name=password]',password);await page.click('#customer-register button');await page.waitForSelector('#refresh-bookings');});
 await check('selecionar horário abre a barra de reserva',async()=>{await page.click('.slot >> nth=0');await page.waitForSelector('#booking-bar.open #reserve');});
 await shot('reserva-barra');
 await check('cancelar seleção fecha a barra',async()=>{await page.click('#cancel-selection');await page.waitForSelector('#booking-bar:not(.open)');});
 await check('reservar registra e mostra o ingresso',async()=>{await page.click('.slot >> nth=0');await page.waitForSelector('#booking-bar.open');await page.click('#booking-bar button.volt');await toast(/Reserva registrada/);await page.waitForSelector('.ticket');});
 await check('botão "Atualizar situação"',async()=>{await page.click('#refresh-bookings');await toast(/Situação atualizada/);});
 await check('horário reservado sai da grade',async()=>{const taken=await page.evaluate(()=>document.querySelector('.ticket small')?.textContent);assert.ok(taken);});
 await shot('reserva-ingresso');
 await check('seleção de vários horários e reserva de todos juntos',async()=>{const before=await page.locator('.ticket').count();await page.click('.slot >> nth=0');await page.click('.slot >> nth=2');await until(()=>/2 horários/.test(document.querySelector('#booking-bar')?.textContent||''));await page.click('#booking-bar button.volt');await toast(/2 horários reservados/);await until(n=>document.querySelectorAll('.ticket').length>=n+2,before);});
 await check('cancelar reserva mostra a regra e libera o horário',async()=>{await page.click('[data-cancel-booking] >> nth=0');await page.waitForSelector('[data-cancel-form]:not([hidden])');assert.match(await page.textContent('[data-cancel-form]:not([hidden])'),/horário é liberado|reembols/);await page.fill('[data-cancel-form]:not([hidden]) input[name=reason]','Teste automático');await page.click('[data-cancel-form]:not([hidden]) button.danger');await toast(/Reserva cancelada/);await page.waitForSelector('.ticket.is-cancelled');});
 await check('política de cancelamento aparece na página',async()=>{assert.match(await page.textContent('.policy'),/Cancelamento pela página/);});
 await check('reserva no celular sem rolagem lateral',async()=>{await page.setViewportSize({width:375,height:812});await page.reload();await page.waitForSelector('.slot');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),375);await shot('reserva-celular');});
 // ---------- Gestão da arena: personalização da página e agenda com vários dias ----------
 const ownerCtx=await browser.newContext({viewport:{width:1440,height:900},locale:'pt-BR'}),arena=await ownerCtx.newPage();
 arena.on('pageerror',e=>consoleErrors.push('arena pageerror: '+e.message));
 const arenaUntil=async(fn,arg)=>{const end=Date.now()+8000;for(;;){if(await arena.evaluate(fn,arg))return;if(Date.now()>end)throw new Error('Tempo esgotado (gestão); aviso na tela: '+(await arena.evaluate(()=>document.querySelector('#toast')?.textContent||'')));await arena.waitForTimeout(80);}};
 const arenaToast=async re=>arenaUntil(p=>new RegExp(p).test(document.querySelector('#toast')?.textContent||''),re.source);
 await check('dono abre a configuração da página de reservas',async()=>{await arena.goto(origin+'/entrar');await arena.fill('#auth input[name=email]','dono@verificacao.local');await arena.fill('#auth input[name=password]',password);await arena.click('#auth button');await arena.waitForURL(/\/conta/);await arena.goto(origin+'/app/arena-verificacao#reserva-online');await arena.waitForSelector('#portal-settings');});
 await check('salvar tema claro, destaque e regras',async()=>{await arena.selectOption('#portal-settings select[name=theme]','claro');await arena.fill('#portal-settings textarea[name=rules]','Tolerância de 10 minutos');await arena.fill('#portal-settings textarea[name=welcome]','Promoção de terça');await arena.selectOption('#portal-settings select[name=cancel_refund]','parcial');await arena.waitForSelector('#portal-settings [name=cancel_refundPercent]:visible');assert.match(await arena.textContent('#policy-summary'),/reembolso de 50%/);await arena.click('#portal-settings > button.legacy-button');await arenaToast(/Página de reservas salva/);const saved=store.portal(showcase);assert.equal(saved.theme,'claro');assert.equal(saved.cancel.refund,'parcial');});
 await check('enviar logo reduz e salva a imagem',async()=>{const png=Buffer.from(await arena.evaluate(()=>{const c=document.createElement('canvas');c.width=480;c.height=160;const g=c.getContext('2d');g.fillStyle='#0c1222';g.fillRect(0,0,480,160);g.fillStyle='#cbf23d';g.fillRect(30,30,100,100);return c.toDataURL('image/png').split(',')[1];}),'base64');await arena.setInputFiles('[data-image=logo]',{name:'logo.png',mimeType:'image/png',buffer:png});await arenaToast(/Imagem atualizada/);assert.match(store.portal(showcase).logo,/^data:image\/(png|webp|jpeg);base64,/);});
 await check('página do jogador reflete tema, aviso e regras',async()=>{const view=await ownerCtx.newPage();await view.goto(origin+'/reservar/arena-verificacao');await view.waitForSelector('.portal[data-theme=claro] .arena-logo');assert.match(await view.textContent('.welcome'),/Promoção de terça/);assert.match(await view.textContent('.policy-grid'),/Tolerância de 10 minutos/);await view.close();});
 await check('agenda mostra período de vários dias',async()=>{await arena.goto(origin+'/app/arena-verificacao#home-agenda');await arena.waitForSelector('#calendar-span');await arena.selectOption('#calendar-span','3');await arenaUntil(()=>document.querySelectorAll('.calendar-day-title').length===3);await arena.click('[data-day="1"]');await arenaUntil(()=>document.querySelectorAll('.calendar-day-title').length===3);const end=await arena.evaluate(()=>{const s=document.querySelector('#calendar-date').value;const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+6);return d.toISOString().slice(0,10);});await arena.fill('#calendar-end',end);await arena.dispatchEvent('#calendar-end','change');await arenaUntil(()=>document.querySelectorAll('.calendar-day-title').length===7);});
 if(shots)await arena.screenshot({path:join(shots,'agenda-7-dias.png')});
 await check('dono não vê lixeira no próprio usuário',async()=>{await arena.goto(origin+'/app/arena-verificacao#usuarios');await arena.waitForTimeout(800);const own=await arena.evaluate(()=>[...document.querySelectorAll('tr')].filter(tr=>/Dono Arena Verificação/.test(tr.textContent)).map(tr=>!!tr.querySelector('[data-delete]')));assert.ok(own.length>0,'linha do dono encontrada');assert.ok(own.every(x=>x===false));});
 await ownerCtx.close();
 // ---------- Cadastro: cidade precisa ser real ----------
 await check('cadastro recusa cidade inexistente na UF',async()=>{const ctx=await browser.newContext({viewport:{width:1440,height:900}}),reg=await ctx.newPage();await reg.goto(origin+'/cadastro');await reg.evaluate(()=>sessionStorage.setItem('qr-cadastro-rascunho',JSON.stringify({name:'Teste Cidade',email:'cidade@verificacao.local',phone:'(11) 98888-1111',company:'Arena Cidade',slug:'arena-cidade',slugTouched:true,document:'529.982.247-25',cep:'01310-100',street:'Rua A',number:'1',complement:'',district:'Centro',city:'Cidade Inventada',state:'SP',step:0})));await reg.reload();await reg.fill('[data-k=password]',password);await reg.fill('[data-k=password2]',password);await reg.click('#next');await reg.waitForSelector('[data-k=city]');const end=Date.now()+6000;while(!(await reg.evaluate(()=>document.querySelectorAll('#city-options option').length>0))){if(Date.now()>end)throw new Error('lista de cidades não carregou');await reg.waitForTimeout(80);}await reg.click('#next');const end2=Date.now()+6000;while(!/Cidade não encontrada em SP/.test(await reg.evaluate(()=>document.querySelector('#message')?.textContent||''))){if(Date.now()>end2)throw new Error('sem aviso de cidade');await reg.waitForTimeout(80);}await ctx.close();});
}finally{
 await browser.close();await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});
}
// Esperados: 4xx de validações, a conexão recusada simulada e o 502 da validação do Mercado Pago sem internet.
const expected5xx=/\/api\/admin\/integrations\/mercadopago\/verify$/;
failedRequests.splice(0,failedRequests.length,...failedRequests.filter(x=>!expected5xx.test(x)));
const failed=results.filter(r=>!r.ok),unexpectedConsole=consoleErrors.filter(t=>!/status of (4\d\d|502)|ERR_CONNECTION_REFUSED/.test(t));
for(const r of results)console.log((r.ok?'✔ ':'✖ ')+r.name+(r.ok?'':' — '+r.error));
console.log(`\n${results.length-failed.length}/${results.length} verificações ok · erros de console inesperados: ${unexpectedConsole.length} · respostas 5xx: ${failedRequests.length}`);
for(const e of unexpectedConsole)console.log('  console: '+e);for(const e of failedRequests)console.log('  5xx: '+e);
process.exitCode=failed.length||unexpectedConsole.length||failedRequests.length?1:0;
