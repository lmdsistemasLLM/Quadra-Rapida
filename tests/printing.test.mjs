import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlatform} from '../platform.mjs';
import {layoutDoc,normalizeDoc,prepDoc,receiptDoc} from '../print-doc.mjs';

const password='Senha-Teste-2026';
const profile={document:'11222333000181',phone:'11988887777',cep:'01310100',street:'Rua A',number:'1',complement:'',district:'Centro',city:'são paulo',state:'SP',courts:[{name:'Q1',sport:'Beach Tennis',floor:'Areia'}],hours:['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map(d=>({day:d,start:'07:00',end:'22:00'})),hourlyPrice:'100',planId:''};

async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'quadra-print-'));
 const server=await createPlatform({dataDirectory:directory,publicUrl:'https://arena.example',secureCookies:false,mode:'test',requireEmailVerification:false,fetchImpl:async()=>{throw new Error('offline');},smtpFactory:()=>({verify:async()=>true,sendMail:async()=>({messageId:'x'})})});
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 const client=()=>{let cookie='',csrf='';return {async request(path,body,method=body?'POST':'GET'){const response=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',cookie,'X-CSRF-Token':csrf,origin},body:body?JSON.stringify(body):undefined});const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];const data=await response.json();if(data?.csrf)csrf=data.csrf;return {status:response.status,data};}};};
 // O robô não tem cookie nem origem: só a chave dele.
 const robot=token=>async(path,body,method=body?'POST':'GET')=>{const response=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});return {status:response.status,data:await response.json()};};
 const {store}=server.platform;store.initializeAdmin({name:'Admin',email:'admin@example.com',password});
 const admin=client();await admin.request('/api/auth/login',{email:'admin@example.com',password});
 const owner=client();assert.equal((await owner.request('/api/auth/register',{name:'Dona',company:'Arena Sol',slug:'arena-sol',email:'dona@example.com',password,profile})).status,201);
 const tenant=store.bySlug('arena-sol');await admin.request('/api/admin/tenants/'+tenant.id+'/access',{mode:'manual'});await owner.request('/api/auth/login',{email:'dona@example.com',password});
 return {origin,owner,robot,app:'/app/arena-sol/api'};
}

test('documento de impressão: corta na largura da bobina e recusa linhas desconhecidas',()=>{
 const doc=normalizeDoc(receiptDoc({arena:'Arena Sol',label:'Balcão',items:[{name:'Açaí na tigela com granola, banana e leite condensado',variantName:'500 ml',quantity:2,unitPrice:22,options:[{name:'Morango'}]}],totals:{subtotal:44,total:44},payment:'Dinheiro',given:50}));
 for(const width of [58,80]){const cols=width===58?32:48;const lines=layoutDoc(doc,width);assert.ok(lines.every(l=>l.s.length<=cols),`linha maior que ${cols} colunas`);assert.ok(lines.some(l=>/Troco/.test(l.s)&&/6,00/.test(l.s)));}
 const prep=layoutDoc(prepDoc({sector:'Cozinha',label:'Comanda nº 12',items:[{name:'Pastel',quantity:3,note:'sem cebola'}]}),80);
 assert.ok(prep.some(l=>l.big&&/3x Pastel/.test(l.s)));assert.ok(prep.every(l=>!l.big||l.s.length<=24),'letra grande usa metade das colunas');
 assert.throws(()=>normalizeDoc({lines:[{t:'script',v:'x'}]}));assert.throws(()=>normalizeDoc({lines:[]}));
});

test('robô de impressão: pareamento, pedido de preparo por setor, confirmação, reimpressão e desligamento',async t=>{
 const f=await fixture(t);
 // Sem robô: a tela imprime pelo navegador.
 let page=await f.owner.request(f.app+'/printing');assert.equal(page.status,200);assert.equal(page.data.ready,false);
 assert.equal((await f.owner.request(f.app+'/printing/print',{doc:{lines:[{t:'text',v:'oi'}]}})).data.queued,false);
 // Pareamento: código de 6 dígitos, uso único.
 const code=(await f.owner.request(f.app+'/printing/pair',{})).data.code;assert.match(code,/^\d{6}$/);
 const anon=f.robot();const paired=await anon('/api/print-agent/pair',{code,name:'CAIXA-01',version:'1.2.0'});assert.equal(paired.status,201,JSON.stringify(paired.data));
 assert.equal((await anon('/api/print-agent/pair',{code,name:'OUTRO'})).status,403,'código não vale duas vezes');
 assert.equal((await anon('/api/print-agent/jobs')).status,401,'sem chave não lê a fila');
 const bot=f.robot(paired.data.token);
 assert.equal((await bot('/api/print-agent/hello',{version:'1.2.0',printers:['EPSON TM-T20','Microsoft Print to PDF']})).status,200);
 page=await f.owner.request(f.app+'/printing');const agent=page.data.agents[0];assert.equal(agent.name,'CAIXA-01');assert.equal(agent.online,true);assert.deepEqual(agent.printers,['EPSON TM-T20','Microsoft Print to PDF']);
 // Só o balcão tem impressora: cozinha cai nele.
 assert.equal((await f.owner.request(f.app+'/printing',{routes:{balcao:{agentId:agent.id,printer:'EPSON TM-T20',width:80},bar:{agentId:agent.id,printer:'192.168.0.50:9100',width:58}},autoReceipt:true},'PUT')).status,200);
 const pastel=(await f.owner.request(f.app+'/records/produtos-lanchonete',{name:'Pastel de carne',value:12,kind:'Simples',stockControl:'Não',sector:'Cozinha',status:'Ativo'})).data;
 const chope=(await f.owner.request(f.app+'/records/produtos-lanchonete',{name:'Chope 300 ml',value:9,kind:'Simples',stockControl:'Não',sector:'Bar',status:'Ativo'})).data;
 const agua=(await f.owner.request(f.app+'/records/produtos-lanchonete',{name:'Água',value:4,kind:'Simples',stockControl:'Não',status:'Ativo'})).data;
 assert.equal(pastel.sector,'Cozinha');assert.equal(agua.sector,'Nenhum');
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
 const order=await f.owner.request(f.app+'/records/pedidos-lanchonete',{orderType:'Comanda',comanda:'12',person:'João',date:today,status:'Aberto',items:[{id:'linha-pastel-1',productId:pastel.id,quantity:2,note:'sem cebola'},{id:'linha-chope-01',productId:chope.id,quantity:1},{id:'linha-agua-001',productId:agua.id,quantity:1}]});
 assert.equal(order.status,201,JSON.stringify(order.data));
 let jobs=(await bot('/api/print-agent/jobs')).data;
 assert.equal(jobs.length,2,'uma via para a cozinha e outra para o bar; a água não sai');
 const kitchen=jobs.find(j=>/Cozinha/.test(j.title)),bar=jobs.find(j=>/Bar/.test(j.title));
 assert.equal(kitchen.printer,'EPSON TM-T20','cozinha sem impressora sai no balcão');assert.equal(kitchen.width,80);
 assert.equal(bar.printer,'192.168.0.50:9100');assert.equal(bar.width,58);assert.ok(bar.lines.every(l=>l.s.length<=32));
 const text=kitchen.lines.map(l=>l.s).join('\n');assert.match(text,/Comanda nº 12 · João/);assert.match(text,/2x Pastel de carne/);assert.match(text,/OBS: sem cebola/);assert.doesNotMatch(text,/Chope|Água|R\$/);
 assert.equal((await bot('/api/print-agent/jobs')).data.length,0,'via reservada não volta enquanto o robô imprime');
 assert.equal((await bot('/api/print-agent/jobs/'+kitchen.id,{ok:true})).status,200);
 assert.equal((await bot('/api/print-agent/jobs/'+bar.id,{ok:false,error:'Sem papel'})).status,200);
  const rc=await f.owner.request(f.app+'/printing/receipt',{title:'Arena Teste',header:'Rua A, 1',footer:'Volte sempre!'},'PUT');assert.equal(rc.status,200);
 assert.equal(rc.data.routes.balcao.printer,'EPSON TM-T20');assert.equal(rc.data.receipt.footer,'Volte sempre!');
 assert.equal((await f.owner.request(f.app+'/printing',{routes:{balcao:{agentId:agent.id,printer:'EPSON TM-T20',width:80},bar:{agentId:agent.id,printer:'192.168.0.50:9100',width:58}},autoReceipt:true},'PUT')).data.receipt.title,'Arena Teste');
 page=await f.owner.request(f.app+'/printing');
 assert.equal(page.data.jobs.find(j=>j.id===kitchen.id).status,'impresso');const failed=page.data.jobs.find(j=>j.id===bar.id);assert.equal(failed.status,'falhou');assert.equal(failed.error,'Sem papel');
 // Mais um pastel na mesma comanda: sai só o que foi acrescentado.
 const current=order.data;
 assert.equal((await f.owner.request(f.app+'/records/pedidos-lanchonete/'+current.id,{...current,items:current.items.map(x=>({id:x.id,productId:x.productId,quantity:x.productId===pastel.id?3:x.quantity}))},'PUT')).status,200);
 jobs=(await bot('/api/print-agent/jobs')).data;assert.equal(jobs.length,1);assert.match(jobs.map(j=>j.lines.map(l=>l.s).join('\n')).join(),/1x Pastel de carne/);
 await bot('/api/print-agent/jobs/'+jobs[0].id,{ok:true});
 // Tentar de novo a que falhou, reimprimir a que saiu.
 assert.equal((await f.owner.request(f.app+'/printing/jobs/'+bar.id+'/retry',{})).status,200);
 const again=(await f.owner.request(f.app+'/printing/jobs/'+kitchen.id+'/reprint',{})).data;
 jobs=(await bot('/api/print-agent/jobs')).data;assert.deepEqual(jobs.map(j=>j.id).sort(),[bar.id,again.id].sort());
 assert.match(jobs.find(j=>j.id===again.id).lines.map(l=>l.s).join('\n'),/REIMPRESSÃO/);
 // Cupom pela tela vai para o robô; a mesma chave não imprime duas vezes.
 const doc=receiptDoc({arena:'Arena Sol',label:'Balcão',items:[{name:'Água',quantity:1,unitPrice:4}],totals:{subtotal:4,total:4},payment:'Pix'});
 const first=await f.owner.request(f.app+'/printing/print',{doc,key:'cupom-1'});assert.equal(first.status,201);assert.equal(first.data.queued,true);
 const second=await f.owner.request(f.app+'/printing/print',{doc,key:'cupom-1'});assert.equal(second.data.job.id,first.data.job.id);
 assert.equal((await f.owner.request(f.app+'/printing/test',{route:'bar'})).status,201);
 // Robô antigo (antes da 1.2.0) recebe uma via por vez: ele lia a lista inteira como se fosse uma via só.
 assert.equal((await bot('/api/print-agent/hello',{version:'1.1.0',printers:['EPSON TM-T20']})).status,200);
 assert.equal((await bot('/api/print-agent/jobs')).data.length,1);
 // Robô 1.3.0: recebe os bytes prontos (raw), com a tabela de acentos do destino; sem as linhas de texto.
 assert.equal((await f.owner.request(f.app+'/printing',{routes:{balcao:{agentId:agent.id,printer:'EPSON TM-T20',width:80},bar:{agentId:agent.id,printer:'192.168.0.50:9100',width:58,charset:'pc850'}},autoReceipt:true},'PUT')).data.routes.bar.charset,'pc850');
 await bot('/api/print-agent/hello',{version:'1.3.0',printers:['EPSON TM-T20']});
 const fresh=(await bot('/api/print-agent/jobs')).data;assert.equal(fresh.length,1);assert.deepEqual(fresh[0].lines,[]);
 const raw=Buffer.from(fresh[0].raw,'base64');assert.deepEqual([...raw.subarray(0,5)],[0x1b,0x40,0x1b,0x74,2]);
 // Desligar o computador: a chave para de valer e o destino fica sem impressora.
 assert.equal((await f.owner.request(f.app+'/printing/agents/'+agent.id,undefined,'DELETE')).status,200);
 assert.equal((await bot('/api/print-agent/jobs')).status,401);
 page=await f.owner.request(f.app+'/printing');assert.equal(page.data.agents.length,0);assert.deepEqual(page.data.settings.routes,{});
});

test('download do robô traz o endereço da plataforma e os scripts com BOM para o PowerShell',async t=>{
 const f=await fixture(t);
 const response=await fetch(f.origin+'/downloads/robo-impressao-windows.zip');assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'application/zip');
 const zip=Buffer.from(await response.arrayBuffer());assert.equal(zip.readUInt32LE(0),0x04034b50);
 const text=zip.toString('latin1');assert.match(text,/QuadraRapida-Impressao\/Instalar\.cmd/);assert.match(text,/"server": "https:\/\/arena\.example"/);
 const ps1=zip.indexOf('QuadraRapida-Impressao/agente.ps1');assert.ok(ps1>0);assert.deepEqual([...zip.subarray(ps1+'QuadraRapida-Impressao/agente.ps1'.length,ps1+'QuadraRapida-Impressao/agente.ps1'.length+3)],[0xef,0xbb,0xbf]);
 const ico=zip.indexOf('QuadraRapida-Impressao/impressora.ico');assert.ok(ico>0);assert.deepEqual([...zip.subarray(ico+'QuadraRapida-Impressao/impressora.ico'.length,ico+'QuadraRapida-Impressao/impressora.ico'.length+4)],[0,0,1,0]);
});

test('celular Android: bytes ESC/POS iguais aos do robô, sem acento', async () => {
 const {escposBytes,asciiFold}=await import('../print-doc.mjs');
 assert.equal(asciiFold('Comanda nº 12 · João'),'Comanda n. 12 - Joao');
 const bytes=escposBytes({title:'T',lines:[{t:'text',v:'Pão',b:true,big:true}]},58);
 assert.deepEqual([...bytes.slice(0,2)],[0x1b,0x40]);
 assert.deepEqual([...bytes.slice(-7)],[0x1b,0x64,4,0x1d,0x56,0x42,0]);
 const text=String.fromCharCode(...bytes);
 assert.ok(text.includes('\x1b\x45\x01\x1d\x21\x11Pao\n\x1d\x21\x00\x1b\x45\x00'));
});

test('pedido da lista: aberto sai como conferência, recebido como 2ª via', async () => {
 const {orderReceiptDoc}=await import('../print-doc.mjs');
 const items=[{name:'Açaí',variantName:'500 ml',quantity:2,unitPrice:15},{name:'Água',quantity:1,unitPrice:4}];
 const open=orderReceiptDoc({orderType:'Comanda',comanda:'12',person:'João',items,serviceFee:3.4,discount:1,status:'Aberto'},{arena:'Arena Sol'});
 const text=open.lines.map(x=>[x.v,x.l,x.r].filter(Boolean).join(' ')).join('\n');
 assert.match(text,/CONFERÊNCIA DE CONTA/);assert.match(text,/COMANDA Nº 12/);assert.match(text,/Nome João/);assert.match(text,/TOTAL A PAGAR R\$ 36,40/);assert.match(text,/Não é comprovante/);assert.doesNotMatch(text,/PAGAMENTO/);
 const paid=orderReceiptDoc({orderType:'Balcão',items,status:'Recebido',payment:'Pix'});
 const t2=paid.lines.map(x=>[x.v,x.l,x.r].filter(Boolean).join(' ')).join('\n');
 assert.match(t2,/2ª VIA/);assert.match(t2,/BALCÃO/);assert.match(t2,/FORMA DE PAGAMENTO[\s\S]*Pix R\$ 34,00/);assert.doesNotMatch(t2,/CONFERÊNCIA/);
});

test('cupom personalizado: nome, CPF/CNPJ, linhas do topo e mensagem final', async () => {
 const {receiptDoc,normalizeReceipt}=await import('../print-doc.mjs');
 const r=normalizeReceipt({title:'  Arena do Sol  ',bigTitle:true,showDocument:false,header:'Rua A, 1\n(63) 9999-0000\n@arena\nquarta linha',footer:'Volte sempre!'});
 assert.equal(r.title,'Arena do Sol');assert.equal(r.header.split('\n').length,3);
 const doc=receiptDoc({arena:'Nome antigo',document:'12.345.678/0001-90',label:'Balcão',items:[{name:'Água',quantity:1,unitPrice:4}],totals:{subtotal:4,total:4},payment:'Pix',receipt:r});
 const text=doc.lines.map(x=>x.v||x.l||'').join('\n');
 assert.equal(doc.lines[0].v,'Arena do Sol');assert.equal(doc.lines[0].big,true);
 assert.doesNotMatch(text,/12\.345/);assert.match(text,/Rua A, 1/);assert.doesNotMatch(text,/quarta linha/);
 assert.match(text,/Volte sempre!/);assert.doesNotMatch(text,/bom jogo/);assert.match(text,/sem valor fiscal/);
 const plain=receiptDoc({arena:'Arena',document:'123',label:'Balcão',items:[],totals:{subtotal:0,total:0}});
 assert.match(plain.lines.map(x=>x.v||'').join('\n'),/123[\s\S]*Obrigado e bom jogo!/);
});

test('cupom no formato do exemplo: logo, faixa do tipo de venda, atendente e seções', async () => {
 const {receiptDoc,normalizeReceipt,normalizeDoc,layoutDoc,escposBytes,imageDataUrl,orderBanner}=await import('../print-doc.mjs');
 const logo={w:16,h:2,d:Buffer.from([0xff,0x00,0xaa,0xff]).toString('base64')};
 assert.throws(()=>normalizeReceipt({logo:{w:12,h:2,d:logo.d}}),/inválida/);
 assert.throws(()=>normalizeReceipt({logo:{w:16,h:3,d:logo.d}}),/inválida/);
 assert.equal(orderBanner({orderType:'Mesa'},'Mesa 03'),'MESA 03');assert.equal(orderBanner({orderType:'Comanda',comanda:'Ana'}),'COMANDA ANA');assert.equal(orderBanner({}),'BALCÃO');
 const doc=normalizeDoc(receiptDoc({arena:'Sonho',label:'Balcão',banner:'BALCÃO',by:'Dona Ana',items:[{name:'Água com gás',quantity:1,unitPrice:6}],totals:{subtotal:6,fee:0.6,total:6.6},payment:'Pix',receipt:{logo}}));
 assert.equal(doc.lines[0].t,'image');
 const text=doc.lines.map(x=>[x.v,x.l,x.r].filter(Boolean).join(' ')).join('\n');
 assert.match(text,/Atendente Dona Ana/);assert.match(text,/ITENS DO PEDIDO/);assert.match(text,/TOTAL A PAGAR R\$ 6,60/);
 assert.doesNotMatch(receiptDoc({arena:'x',banner:'BALCÃO',by:'Ana',items:[],totals:{subtotal:0,total:0},receipt:{showAttendant:false}}).lines.map(x=>x.l||'').join(),/Atendente/);
 assert.deepEqual(layoutDoc(doc,80)[0].img,logo);
 const bytes=[...escposBytes(doc,58)];assert.deepEqual(bytes.slice(2,17),[0x1b,0x61,1,0x1d,0x76,0x30,0,2,0,2,0,0xff,0x00,0xaa,0xff]);
 assert.match(imageDataUrl(logo),/^data:image\/bmp;base64,Qk/);
});
