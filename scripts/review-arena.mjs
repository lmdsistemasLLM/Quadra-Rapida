// Revisão ponta a ponta da gestão da arena (/app/{arena}) e da página do jogador (/reservar/{arena}).
// Sobe a própria plataforma num banco temporário (modo test, dados fictícios, sem chamadas externas reais).
// Uso: QF_PLAYWRIGHT_MODULE=<caminho do playwright-core> node scripts/review-arena.mjs [pasta-de-capturas]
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
const directory=await mkdtemp(join(tmpdir(),'quadra-rapida-review-')),password='Senha-Revisao-Arena-2026';
const server=await createPlatform({dataDirectory:directory,mode:'test',secureCookies:false,requireEmailVerification:false,
 smtpFactory:()=>({verify:async()=>true,sendMail:async()=>({messageId:'review'})}),
 fetchImpl:async()=>{throw new Error('Sem chamadas externas na revisão.');},
 cepLookup:async()=>({found:true,street:'Rua das Quadras',district:'Centro',city:'Muriaé',state:'MG'})});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port,{store}=server.platform;
const hours=['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map(day=>({day,start:'07:00',end:'23:00'}));
const registered=await fetch(origin+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json',origin},body:JSON.stringify({name:'Dono Revisão',company:'Arena Revisão',slug:'arena-revisao',email:'dono@revisao.local',password,profile:{document:'11222333000181',phone:'11988887777',cep:'01310100',street:'Rua A',number:'10',complement:'Sala 2',district:'Centro',city:'São Paulo',state:'SP',courts:[{name:'Quadra 1',sport:'Beach Tennis',floor:'Areia',covered:true},{name:'Quadra 2',sport:'Futevôlei',floor:'Areia',covered:false}],hours,hourlyPrice:'120',planId:''}})});
assert.equal(registered.status,201,'cadastro da arena de revisão');
const tenant=store.bySlug('arena-revisao');store.db.prepare('UPDATE tenants SET access_mode=? WHERE id=?').run('manual',tenant.id);
store.savePortal({id:tenant.owner_id},tenant,{...store.portal(tenant),published:true,maxSlots:3});

const results=[],consoleErrors=[],failedRequests=[];
const browser=await chromium.launch({headless:true,channel:process.env.QF_BROWSER_CHANNEL||'msedge'});
const watch=page=>{page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});page.on('pageerror',e=>consoleErrors.push('pageerror: '+e.message));page.on('response',r=>{if(r.status()>=500)failedRequests.push(r.status()+' '+r.url());});page.on('dialog',d=>d.accept());return page;};
const page=watch(await (await browser.newContext({viewport:{width:1366,height:850},locale:'pt-BR'})).newPage());
const A=origin+'/app/arena-revisao/#';
async function check(name,fn){try{await fn();results.push({name,ok:true});}catch(error){results.push({name,ok:false,error:error.message.split('\n')[0]});}}
const shot=async(target,name)=>{if(shots)await target.screenshot({path:join(shots,name+'.png')});};
const wait=ms=>page.waitForTimeout(ms);
const open=async(hash,ms=700)=>{await page.goto(A+hash);await page.reload();await wait(ms);};
const records=async()=>(await (await page.request.get(origin+'/app/arena-revisao/api/bootstrap')).json());
const formError=()=>page.evaluate(()=>document.querySelector('#form-error:not([hidden])')?.textContent||'');
const submit=async()=>{await page.click('#record-form button[type=submit]');await wait(900);};

try{
 await check('dono com uma arena entra direto na gestão',async()=>{await page.goto(origin+'/entrar');await page.fill('#auth input[name=email]','dono@revisao.local');await page.fill('#auth input[name=password]',password);await page.click('#auth button');await page.waitForURL(u=>String(u).includes('/app/arena-revisao'),{timeout:8000});await page.waitForSelector('.topnav');});
 await shot(page,'01-dashboard');
 await check('menu sem Aplicativo e Preferências',async()=>{const labels=await page.evaluate(()=>[...document.querySelectorAll('.topnav a,.topnav button')].map(x=>x.textContent.trim()));assert.ok(!labels.some(t=>/^(Aplicativo|Preferências)$/.test(t)),labels.join('|'));});
 await check('Meus Dados vem do cadastro inicial com máscaras',async()=>{await open('meus-dados');const v=await page.evaluate(()=>Object.fromEntries(['name','phone','document','zip','state','city'].map(k=>[k,document.querySelector(`#settings-form [name=${k}]`)?.value])));assert.deepEqual(v,{name:'Arena Revisão',phone:'(11) 98888-7777',document:'11.222.333/0001-81',zip:'01310-100',state:'SP',city:'São Paulo'});});
 await check('Meus Dados recusa cidade inexistente na UF',async()=>{await page.selectOption('#settings-form [name=state]','MG');await wait(500);await page.fill('#settings-form [name=city]','muriaeds');await page.press('#settings-form [name=city]','Tab');await page.click('#settings-form button[type=submit]');await wait(400);assert.match(await page.evaluate(()=>document.querySelector('#settings-form [name=city]').validationMessage),/não encontrada em MG/);});
 await check('Meus Dados corrige o nome oficial da cidade e salva',async()=>{await page.fill('#settings-form [name=city]','muriae');await page.press('#settings-form [name=city]','Tab');await wait(200);await page.click('#settings-form button[type=submit]');await wait(800);assert.equal((await records()).settings['meus-dados'].city,'Muriaé');});
 await check('agenda sem seletor de quadras/página',async()=>{await open('home-agenda');assert.equal(await page.$('#court-count'),null);assert.equal(await page.$('#calendar-page'),null);});
 await check('cabeçalho da agenda acompanha a rolagem',async()=>{await page.check('#sticky-calendar');await wait(400);await page.evaluate(()=>{document.querySelector('.calendar-wrap').scrollTop=500;});await wait(200);const r=await page.evaluate(()=>{const wrap=document.querySelector('.calendar-wrap'),th=document.querySelector('.reference-calendar thead th');return {scroll:wrap.scrollTop,top:Math.round(th.getBoundingClientRect().top-wrap.getBoundingClientRect().top)};});assert.ok(r.scroll>0,'a grade rolou');assert.equal(r.top,0);});
 await shot(page,'02-agenda');
 await check('seletor de esportes mostra os escolhidos',async()=>{await open('quadras/cadastrar');await page.click('.sports-picker summary');for(const s of ['Futevôlei','Vôlei de Praia'])await page.check(`.sports-picker input[value="${s}"]`);assert.equal((await page.textContent('.sports-picker summary')).trim(),'Futevôlei, Vôlei de Praia');});
 await check('tarifa sobreposta na mesma quadra é recusada',async()=>{const court=(await records()).records.quadras[0];await open('tarifas/cadastrar');await page.fill('#record-form [name=name]','Duplicada');await page.selectOption('#record-form [name=courtId]',court.id);await page.fill('#record-form [name=value]','150');await page.fill('#record-form [name=start]','08:00');await page.fill('#record-form [name=end]','12:00');await submit();assert.match(await formError(),/Já existe a tarifa/);});
 await check('sócio sem cliente: "+ Novo" cria o cliente e volta com ele selecionado',async()=>{await open('socios');await page.click('#tab-create');await wait(600);await page.fill('#record-form [name=value]','180');await page.click('[data-ref-create="clientes"]');await wait(700);assert.match(await page.evaluate(()=>document.querySelector('.return-notice')?.innerText||''),/volta para/);await page.fill('#record-form [name=name]','Maria Sócia');await page.fill('#record-form [name=phone]','11955554444');await submit();assert.match(page.url(),/socios\/cadastrar/);const v=await page.evaluate(()=>({cliente:document.querySelector('[name=customerId]')?.selectedOptions[0]?.text,valor:document.querySelector('[name=value]')?.value,nome:document.querySelector('[name=name]')?.value}));assert.deepEqual(v,{cliente:'Maria Sócia',valor:'180',nome:'Maria Sócia'});await submit();assert.match(page.url(),/socios\/listar/);});
 await check('turma seleciona o professor e o "+ Novo" professor volta para a turma',async()=>{await open('escolinha/cadastrar?tab=escolinha');await page.fill('#record-form [name=name]','Turma de Futsal');await page.selectOption('#record-form [name=sport]','Futsal');await page.selectOption('#record-form [name=courtId]',{index:1});await page.fill('#record-form [name=value]','120');
  await page.click('[data-ref-create="professores"]');await wait(700);await page.fill('#record-form [name=name]','Ana Souza');await page.fill('#record-form [name=phone]','11955554444');await submit();
  assert.match(page.url(),/escolinha\/cadastrar\?tab=escolinha/);assert.equal(await page.evaluate(()=>document.querySelector('[name=teacherId]').selectedOptions[0].text),'Ana Souza');await shot(page,'02b-turma');await submit();
  const turma=(await records()).records.escolinha.find(x=>x.name==='Turma de Futsal');assert.equal(turma?.teacher,'Ana Souza',await formError());});
 await check('professor: cadastro completo escolhe as turmas que ele dá',async()=>{await open('escolinha/cadastrar?tab=professores');await page.fill('#record-form [name=name]','Bruno Reis');await page.fill('#record-form [name=document]','52998224725');await page.fill('#record-form [name=cref]','012345-G/SP');await page.click('#record-form .multi-options label:has-text("Futsal")');
  assert.match(await page.textContent('.class-pick'),/Turma de Futsal[\s\S]*Hoje com Ana Souza/);await page.click('.class-pick');await shot(page,'02c-professor');await submit();
  const r=(await records()).records,bruno=r.professores.find(x=>x.name==='Bruno Reis');assert.equal(await formError(),'');assert.equal(r.escolinha.find(x=>x.name==='Turma de Futsal').teacherId,bruno.id);assert.match(await page.textContent('.tablewrap'),/Turma de Futsal/);await shot(page,'02d-professores');
  await page.setViewportSize({width:375,height:812});await open('escolinha/editar/'+bruno.id+'?tab=professores');assert.ok(await page.isChecked('.class-pick input'));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'sem rolagem horizontal');if(shots)await page.screenshot({path:join(shots,'02e-professor-375.png'),fullPage:true});await page.setViewportSize({width:1366,height:850});});
 await check('aluno: "+ Novo" turma volta para Alunos e salva na aba certa',async()=>{await open('escolinha');await page.click('[data-tab="matriculas"]');await wait(300);await page.click('#tab-create');await wait(600);await page.click('[data-ref-create="escolinha"]');await wait(700);await page.evaluate(()=>{for(const el of document.querySelectorAll('#record-form [required]')){if(el.tagName==='SELECT'){if(el.options.length>1)el.selectedIndex=1;}else if(el.type!=='radio'&&!el.value)el.value=el.type==='number'?'2':el.type==='time'?(el.name==='end'?'10:00':'09:00'):'Turma teste';}});await submit();assert.match(page.url(),/escolinha\/cadastrar\?tab=matriculas/);assert.ok(await page.evaluate(()=>document.querySelector('[name=classId]').value));await page.selectOption('#record-form [name=customerId]',{index:1});await submit();assert.match(page.url(),/escolinha\/listar\?tab=matriculas/);});
 await check('frequência mostra o nome do aluno e a turma',async()=>{await open('escolinha/cadastrar?tab=frequencias');assert.match(await page.textContent('#record-form [name=registrationId] option:nth-child(2)'),/^\S.* · Turma teste$/);await shot(page,'02f-frequencia');await page.selectOption('#record-form [name=registrationId]',{index:1});await submit();assert.match(await page.textContent('.tablewrap tbody'),/ · Turma teste/);await shot(page,'02g-frequencias');});
 await check('agenda: "+ Novo" cliente reabre o diálogo da reserva',async()=>{await open('home-agenda');await page.click('#new-booking');await wait(500);await page.click('dialog [data-ref-create="clientes"]');await wait(700);await page.fill('#record-form [name=name]','Cliente da Agenda');await page.fill('#record-form [name=phone]','11944443333');await submit();const d=await page.evaluate(()=>({open:document.querySelector('#editor').open,cliente:document.querySelector('#editor [name=customerId]')?.selectedOptions[0]?.text}));assert.deepEqual(d,{open:true,cliente:'Cliente da Agenda'});await page.keyboard.press('Escape');});
 await check('material para aluguel online é cadastrado',async()=>{await open('materiais/cadastrar');await page.fill('#record-form [name=name]','Raquete');await page.fill('#record-form [name=value]','15');await page.fill('#record-form [name=quantity]','2');await submit();assert.ok((await records()).records.materiais.some(x=>x.name==='Raquete'));});
 await check('lista de quadras usa interruptor e ícones da identidade',async()=>{await open('quadras');assert.ok(await page.$('.status-switch.on'));assert.ok(await page.$('.image-action .ph-pencil-simple'));assert.equal(await page.$('.image-action img'),null);});
 await shot(page,'03-quadras');
 // Caixa, receber no balcão e cancelar reserva (Financeiro › Caixa e painel da reserva na agenda).
 const apiCall=(path,body)=>page.evaluate(async([path,body])=>{const base='/app/arena-revisao/api';const csrf=(await (await fetch(base+'/session')).json()).csrf;const r=await fetch(base+path,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-csrf-token':csrf},body:body?JSON.stringify(body):undefined});return {status:r.status,data:await r.json()};},[path,body]);
 await check('caixa abre pela tela e mostra o troco',async()=>{await open('caixa');await page.click('#cx-open');await wait(500);await page.fill('dialog [name=opening]','100');await page.click('dialog button.pri');await wait(1000);assert.match(await page.textContent('.cx-stat.dark'),/100,00/);});
 await check('reserva: recebe parte no balcão com troco e cancela devolvendo pelo caixa',async()=>{const r=await records(),court=r.records.quadras[0],customer=r.records.clientes[0];const d=new Date();d.setDate(d.getDate()+3);const date=d.toISOString().slice(0,10);
  const created=await apiCall('/records/agenda',{courtId:court.id,customerId:customer.id,date,start:'09:00',end:'10:00',value:80,kind:'Avulsa'});assert.equal(created.status,201,JSON.stringify(created.data));
  await open('home-agenda');await page.fill('#calendar-date',date);await page.dispatchEvent('#calendar-date','change');await wait(600);await page.click(`[data-booking="${created.data.id}"]`);await wait(800);
  await page.fill('dialog [name=amount]','50');await page.fill('dialog [name=given]','60');await page.click('#cx-receive-btn');await wait(1000);
  assert.match(await page.textContent('dialog .cx-tot'),/30,00/);assert.ok(await page.$(`[data-booking="${created.data.id}"].partial`),'reserva aparece como paga parcial');
  await page.click('#cx-cancel');await wait(700);await page.click('#cx-confirm');await wait(1000);
  const after=(await records()).records.agenda.find(x=>x.id===created.data.id);assert.equal(after.status,'Cancelado');assert.equal(after.cancel.refundCents,5000);
  const cash=await apiCall('/cash');assert.equal(cash.data.session.totals.cash,10000);});
 await check('Agenda/Locações: faturar abre o recebimento com a forma de pagamento',async()=>{const r=await records(),court=r.records.quadras[0],customer=r.records.clientes[0];const d=new Date();d.setDate(d.getDate()+4);const date=d.toISOString().slice(0,10);
  const created=await apiCall('/records/agenda',{courtId:court.id,customerId:customer.id,date,start:'09:00',end:'10:00',value:80,kind:'Avulsa'});assert.equal(created.status,201,JSON.stringify(created.data));
  await open('agenda');await page.click(`[data-receive="${created.data.id}"]`);await wait(800);
  assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('#editor [data-pay]')].map(x=>x.dataset.pay).slice(0,4)),['Dinheiro','Pix','Cartão de débito','Cartão de crédito']);await shot(page,'03a-faturar');
  await page.click('#editor [data-pay="Pix"]');await page.click('#cx-receive-btn');await wait(1000);
  assert.equal((await records()).records.agenda.find(x=>x.id===created.data.id).status,'Recebido');assert.equal(await page.$(`[data-receive="${created.data.id}"]`),null,'a lista atualiza sozinha');
  const paid=await apiCall(`/agenda/${created.data.id}/payment`);assert.deepEqual(paid.data.movements.map(m=>[m.method,m.amountCents]),[['Pix',8000]]);});
 await check('caixa fecha conferindo o dinheiro',async()=>{await open('caixa');await page.click('#cx-close');await wait(500);await page.fill('dialog [data-count=Dinheiro]','100');await page.click('dialog button.pri');await wait(1000);assert.ok(await page.$('#cx-open'));});
 await shot(page,'03b-caixa');


 // Página do jogador
 const player=watch(await (await browser.newContext({viewport:{width:1280,height:850},locale:'pt-BR'})).newPage());
 await check('cadastro do jogador com máscaras e data limitada',async()=>{await player.goto(origin+'/reservar/arena-revisao');await player.waitForTimeout(900);await player.click('[data-tab=customer-register]');await player.fill('#customer-register [name=name]','Jogador Teste');await player.fill('#customer-register [name=email]','jogador@revisao.local');await player.type('#customer-register [name=phone]','32988858711');await player.type('#customer-register [name=document]','52998224725');assert.equal(await player.inputValue('#customer-register [name=phone]'),'(32) 98885-8711');assert.equal(await player.inputValue('#customer-register [name=document]'),'529.982.247-25');const b=await player.evaluate(()=>{const el=document.querySelector('#customer-register [name=birth]');return [el.min,el.max];});assert.equal(b[0],'1900-01-01');await player.fill('#customer-register [name=birth]','1990-05-31');await player.fill('#customer-register [name=password]',password);await player.click('#customer-register button:not([type=button])');await player.waitForTimeout(1500);assert.match(await player.evaluate(()=>document.querySelector('.profile-card')?.innerText||''),/\(32\) 98885-8711/);});
 await check('horários do portal em horas cheias',async()=>{await player.click('#day-strip .day:nth-child(2)');await player.waitForTimeout(900);const starts=await player.evaluate(()=>[...document.querySelectorAll('#availability .slot')].map(x=>x.dataset.slot));assert.ok(starts.length>5);assert.ok(starts.every(s=>s.endsWith(':00')),starts.join(' '));});
 await check('aluguel de material soma no total e respeita o estoque',async()=>{await player.evaluate(()=>document.querySelectorAll('[data-court-toggle][aria-expanded=false]').forEach(b=>b.click()));await player.click('#availability .slot');await player.waitForTimeout(600);await player.click('.rentals summary');for(let i=0;i<2;i++){await player.click('[data-rent][data-step="1"]');await player.waitForTimeout(150);}assert.equal(await player.evaluate(()=>document.querySelector('[data-rent][data-step="1"]').disabled),true);assert.match(await player.textContent('.booking-bar .total'),/150,00/);await shot(player,'04-portal-materiais');await player.click('#reserve button.volt');await player.waitForTimeout(1200);const booking=(await records()).records.agenda.find(x=>x.materials?.length);assert.ok(booking,'reserva com material');assert.equal(booking.value,150);});
 await check('cliente da arena recebe o celular do jogador',async()=>{assert.ok((await records()).records.clientes.some(c=>c.email==='jogador@revisao.local'&&c.phone==='32988858711'));});

 // Celular
 await check('sem rolagem horizontal a 375px',async()=>{await page.setViewportSize({width:375,height:812});const wide=[];for(const r of ['dashboard','home-agenda','quadras','clientes','socios','escolinha','tarifas','meus-dados','fluxo-de-caixa','resumo-cobrancas','movimentacoes-financeiras','financeiro-config']){await page.goto(A+r);await wait(450);const w=await page.evaluate(()=>document.documentElement.scrollWidth);if(w>375)wide.push(r+':'+w);}assert.deepEqual(wide,[]);});
 await shot(page,'05-celular');
}finally{
 await browser.close();await new Promise(resolve=>{server.close(resolve);server.closeAllConnections?.();});
 await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100}).catch(()=>{});
}
const failed=results.filter(r=>!r.ok),unexpectedConsole=consoleErrors.filter(t=>!/status of (4\d\d|502)|ERR_CONNECTION_REFUSED/.test(t));
for(const r of results)console.log((r.ok?'✔ ':'✖ ')+r.name+(r.ok?'':' — '+r.error));
console.log(`\n${results.length-failed.length}/${results.length} verificações ok · erros de console inesperados: ${unexpectedConsole.length} · respostas 5xx: ${failedRequests.length}`);
for(const e of unexpectedConsole)console.log('  console: '+e);for(const e of failedRequests)console.log('  5xx: '+e);
process.exitCode=failed.length||unexpectedConsole.length||failedRequests.length?1:0;
