import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
// Arena de demonstração: dados 100% fictícios para quem acabou de se cadastrar conhecer o sistema por dentro.
// Nada aqui é de cliente real. A arena é só de leitura (as gravações são bloqueadas em platform.mjs).
export const DEMO_INPUT={company:'Arena Demonstração',profile:{document:'11222333000181',phone:'11988887777',cep:'01310100',street:'Avenida das Quadras',number:'1000',complement:'',district:'Centro',city:'São Paulo',state:'SP',
 courts:[{name:'Quadra 1',sport:'Beach Tennis',floor:'Areia',covered:true},{name:'Quadra 2',sport:'Beach Tennis',floor:'Areia',covered:false},{name:'Quadra 3',sport:'Futevôlei',floor:'Areia',covered:false},{name:'Pádel',sport:'Pádel',floor:'Sintético',covered:true}],
 hourlyPrice:'120',hours:['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map((day,i)=>({day,start:i<5?'07:00':'08:00',end:i<5?'23:00':'20:00'}))}};

const CUSTOMERS=['Ana Ribeiro','Bruno Carvalho','Camila Torres','Diego Martins','Fernanda Lopes','Gustavo Almeida','Helena Rocha','Igor Batista','Juliana Freitas','Lucas Pereira'];
// Dentro do horário de todos os dias (fim de semana abre às 08:00 e fecha às 20:00).
const SLOTS=[['08:00','09:00'],['09:00','10:00'],['10:00','11:00'],['16:00','17:00'],['17:00','18:00'],['18:00','19:00'],['19:00','20:00']];

const dayIn=(offset,timeZone='America/Sao_Paulo')=>new Date(Date.now()+offset*86400000).toLocaleDateString('en-CA',{timeZone});

// Completa a agenda da demonstração para os próximos dias (e alguns dias passados), sem duplicar o que já existe.
// Variedade: valores por período (manhã, tarde, noite, fim de semana), mensalistas, aulas, eventos e aluguel de materiais.
const WEEK=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
export function topUpDemo(business){
 let customers=business.rows('clientes');
 if(!customers.length)customers=CUSTOMERS.map((name,i)=>business.saveRecord('clientes',{name,kind:'Pessoa física',email:name.toLowerCase().normalize('NFD').replace(/[^a-z ]/g,'').replace(/ /g,'.')+'@exemplo.invalid',phone:'119'+String(80000000+i*1111111).slice(0,8),city:'São Paulo',state:'SP',status:'Ativo'}));
 const courts=business.rows('quadras').sort((a,b)=>(a.position||0)-(b.position||0)),tariffs=business.rows('tarifas').filter(t=>t.status!=='Inativo'),materials=business.rows('materiais').filter(m=>m.status!=='Inativo');if(!courts.length)return 0;
 const taken=new Set(business.rows('agenda').map(b=>b.date));let created=0;
 for(let offset=-6;offset<=7;offset++){
  const date=dayIn(offset);if(taken.has(date))continue;
  const weekday=WEEK[new Date(date+'T12:00:00Z').getUTCDay()],weekend=['Sábado','Domingo'].includes(weekday);
  courts.forEach((court,c)=>SLOTS.forEach(([start,end],s)=>{
   if((s+c+offset+14)%3===0)return;
   const customer=customers[(s*3+c+offset+20)%customers.length];
   const kind=s===5&&c===0&&!weekend?'Mensalista':s===0&&c===0&&weekend?'Aula':s===4&&c===2&&weekday==='Sábado'?'Evento':(s+offset+c)%11===0?'Reposição':'Avulsa';
   const fits=t=>t.courtId===court.id&&(!t.days?.length||t.days.includes(weekday))&&t.start<=start&&t.end>=end;
   const tariff=kind==='Mensalista'?tariffs.find(t=>fits(t)&&t.kind==='Mensalista'):kind==='Aula'?tariffs.find(t=>t.kind==='Aula'):tariffs.filter(t=>fits(t)&&t.kind==='Avulsa').sort((a,b)=>b.value-a.value)[0]||tariffs.find(t=>t.courtId===court.id);
   const value=kind==='Evento'?350:Number(tariff?.value||120);
   const rent=materials.length&&(s+c+offset)%5===0?[{materialId:materials[(s+c)%materials.length].id,quantity:1+(s%2)}]:[];
   const notes={Mensalista:'Mensalista fixo',Aula:'Aula em grupo',Evento:'Aniversário · reserva do deck incluída',Reposição:'Reposição por chuva'}[kind]||'Reserva fictícia da demonstração';
   try{business.saveRecord('agenda',{courtId:court.id,customerId:customer.id,date,start,end,tariffId:kind==='Evento'||kind==='Reposição'?'':tariff?.id||'',value,kind,status:offset<0||(offset===0&&s<3)||kind==='Reposição'?'Recebido':(s+c)%4===0?'Recebido':'Pendente',materials:rent,notes});created++;}catch{}
  }));
 }
 return created;
}

// ---------------------------------------------------------------------------------------------------------------
// Conteúdo completo da demonstração: todas as telas com exemplos, fotos nos cadastros, aulas, lanchonete,
// financeiro e página de reservas publicada. Tudo fictício. Roda uma vez por versão (settings 'demo-conteudo').

const DEMO_CONTENT_VERSION=2;
const ASSETS=join(dirname(fileURLToPath(import.meta.url)),'demo-assets');
export const demoImage=name=>'data:image/jpeg;base64,'+readFileSync(join(ASSETS,name)).toString('base64');
// CPF fictício com dígitos verificadores válidos (base sequencial, nunca de uma pessoa real conhecida).
function fakeCpf(seed){const d=String(100000000+seed*7919).slice(0,9).split('').map(Number);for(const len of [9,10]){let s=0;for(let i=0;i<len;i++)s+=d[i]*(len+1-i);const r=(s*10)%11;d.push(r===10?0:r);}return d.join('').replace(/(\d{3})(\d{3})(\d{3})(\d{2})/,'$1.$2.$3-$4');}
const PEOPLE=[['Ana Ribeiro','1990-03-14'],['Bruno Carvalho','1986-07-02'],['Camila Torres','1995-11-21'],['Diego Martins','1992-01-30'],['Fernanda Lopes','1988-05-09'],['Gustavo Almeida','1979-09-17'],['Helena Rocha','2001-02-25'],['Igor Batista','1998-08-12'],['Juliana Freitas','1993-12-03'],['Lucas Pereira','1984-04-28'],['Marina Souza','1997-06-19'],['Rafael Nunes','1991-10-07']];
const slug=name=>name.toLowerCase().normalize('NFD').replace(/[^a-z ]/g,'').replace(/ /g,'.');

export function seedDemoContent(business){
 const db=business.db,flag=JSON.parse(db.prepare("SELECT data FROM settings WHERE key='demo-conteudo'").get()?.data||'0');
 if(flag>=DEMO_CONTENT_VERSION)return seedDemoPdv(business);
 const save=(key,data,id)=>{try{return business.saveRecord(key,data,id);}catch(error){console.error('Demonstração:',key,error.message);return null;}};
 const photo=(key,record,...names)=>{if(!record)return;if(business.photos.list(key,record.id).length)return;for(const n of names){try{business.photos.add(key,record.id,demoImage(n));}catch(error){console.error('Demonstração foto:',key,error.message);}}};
 const today=dayIn(0),month=today.slice(0,7),prev=dayIn(-30).slice(0,7);
 // Meus Dados
 db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('meus-dados',JSON.stringify({name:'Arena Demonstração',document:'11.222.333/0001-81',email:'contato@arenademo.invalid',phone:'(11) 98888-7777',zip:'01310-100',address:'Avenida das Quadras',number:'1000',complement:'',district:'Centro',city:'São Paulo',state:'SP'}));
 // Clientes com CPF, telefone e endereço
 const existing=business.rows('clientes');
 for(const [i,[name,birth]] of PEOPLE.entries()){
  const old=existing.find(c=>c.name===name);
  const data={name,kind:'Pessoa física',document:fakeCpf(i+3),email:slug(name)+'@exemplo.invalid',phone:'(11) 9'+String(8100+i*37).padStart(4,'0')+'-'+String(1000+i*731).slice(-4),birth,zip:'013'+String(10+i%90)+'-100',address:['Rua das Palmeiras','Avenida Atlântica','Rua do Sol','Alameda Santos'][i%4],number:String(100+i*13),district:['Centro','Vila Mariana','Pinheiros','Moema'][i%4],city:'São Paulo',state:'SP',notes:i%3===0?'Prefere horários à noite.':'',status:'Ativo'};
  save('clientes',old?{...old,...data}:data,old?.id);
 }
 const customers=business.rows('clientes');const c=n=>customers[n%customers.length];
 // Quadras com fotos
 const courtPhotos=[['quadra-areia-dia.jpg','quadra-areia-noite.jpg'],['quadra-areia-dia.jpg'],['quadra-futevolei.jpg'],['quadra-padel.jpg']];
 const courts=business.rows('quadras').sort((a,b)=>(a.position||0)-(b.position||0));
 courts.forEach((court,i)=>{save('quadras',{...court,notes:['Quadra coberta com iluminação de LED.','Quadra ao ar livre, ótima no fim da tarde.','Areia fofa, ideal para futevôlei.','Paredes de vidro e grama sintética azul.'][i]||'',showNotes:'Sim',notesTitle:'Sobre a quadra'},court.id);photo('quadras',court,...(courtPhotos[i]||[]));});
 // Tarifas variadas: manhã, noite (mais cara), fim de semana, mensalista e aula
 const weekdays=['Segunda','Terça','Quarta','Quinta','Sexta'],weekend=['Sábado','Domingo'];
 if(!business.rows('tarifas').some(t=>t.name.startsWith('Noite'))){
  for(const court of courts){
   const padel=/p[aá]del/i.test(court.sport);
   // A tarifa única do cadastro inicial vira a da tarde em dias de semana; as outras faixas entram ao lado.
   for(const t of business.rows('tarifas').filter(t=>t.courtId===court.id&&t.kind==='Avulsa'&&t.name.startsWith('Avulsa')))save('tarifas',{...t,name:'Tarde · '+court.name,value:padel?140:120,start:'12:00',end:'18:00',days:weekdays},t.id);
   save('tarifas',{name:'Manhã · '+court.name,courtId:court.id,value:padel?110:90,kind:'Avulsa',modality:'Avulsa',start:'07:00',end:'12:00',days:weekdays,duration:'Todas',status:'Ativo'});
   save('tarifas',{name:'Noite · '+court.name,courtId:court.id,value:padel?170:150,kind:'Avulsa',modality:'Avulsa',start:'18:00',end:'23:00',days:weekdays,duration:'Todas',status:'Ativo'});
   save('tarifas',{name:'Fim de semana · '+court.name,courtId:court.id,value:padel?180:160,kind:'Avulsa',modality:'Avulsa',start:'08:00',end:'20:00',days:weekend,duration:'Todas',status:'Ativo'});
   save('tarifas',{name:'Mensalista · '+court.name,courtId:court.id,value:padel?130:100,kind:'Mensalista',modality:'Mensalista',start:'07:00',end:'23:00',days:weekdays,duration:'Todas',status:'Ativo'});
  }
  save('tarifas',{name:'Aula em grupo · '+courts[0].name,courtId:courts[0].id,value:70,kind:'Aula',modality:'Aula',start:'07:00',end:'22:00',days:[...weekdays,...weekend],duration:'Todas',status:'Ativo'});
 }
 // Materiais para aluguel, com fotos
 if(!business.rows('materiais').length){
  photo('materiais',save('materiais',{name:'Raquete de beach tennis',value:15,quantity:10,status:'Ativo',online:'Sim',notes:'Aluguel por reserva.'}),'raquete.jpg');
  photo('materiais',save('materiais',{name:'Bola (kit com 3)',value:8,quantity:20,status:'Ativo',online:'Sim'}),'bola.jpg');
  save('materiais',{name:'Colete de time',value:3,quantity:30,status:'Ativo',online:'Não'});
 }
 // Bloqueio entre quadras e espaços
 if(courts[0]&&courts[1]&&!business.rows('bloqueios-quadras').length)save('bloqueios-quadras',{primaryCourtId:courts[0].id,secondaryCourtId:courts[1].id});
 if(!business.rows('espacos-centro').length){save('espacos-centro',{name:'Deck do bar',capacity:40,status:'Ativo',notes:'Para aniversários e confraternizações.'});save('espacos-centro',{name:'Vestiário',capacity:20,status:'Ativo'});}
 // Sócios
 if(!business.rows('planos-socios').length){save('planos-socios',{name:'Sócio Ouro',value:189,description:'2 horas por semana e 10% na lanchonete.',status:'Ativo'});save('planos-socios',{name:'Sócio Prata',value:119,description:'1 hora por semana.',status:'Ativo'});}
 if(!business.rows('socios').length)[[0,'Sócio Ouro',189,5],[3,'Sócio Prata',119,10],[6,'Sócio Ouro',189,15],[9,'Sócio Prata',119,20]].forEach(([n,plan,value,due],k)=>{const m=save('socios',{customerId:c(n).id,name:plan+' · '+c(n).name,value,dueDay:due,status:'Ativo'});if(m){save('cobrancas-socios',{memberId:m.id,name:'Mensalidade '+prev+' · '+c(n).name,value,dueDate:prev+'-'+String(due).padStart(2,'0'),status:'Recebido'});save('cobrancas-socios',{memberId:m.id,name:'Mensalidade '+month+' · '+c(n).name,value,dueDate:month+'-'+String(due).padStart(2,'0'),status:k%2?'Pendente':'Recebido'});}});
 // Aulas: professores, planos, turmas, matrículas, mensalidades, aulas e frequência
 if(!business.rows('escolinha').length){
  for(const [name,email] of [['Prof. Carla Mendes','carla@exemplo.invalid'],['Prof. Thiago Ramos','thiago@exemplo.invalid'],['Prof. Paula Viana','paula@exemplo.invalid']])save('professores',{name,email,phone:'(11) 97777-'+String(1000+name.length*37).slice(-4),status:'Ativo'});
  save('planos-aulas',{name:'2 aulas por semana',value:260,lessons:8,status:'Ativo'});save('planos-aulas',{name:'1 aula por semana',value:150,lessons:4,status:'Ativo'});save('planos-aulas',{name:'Aula avulsa',value:45,lessons:1,status:'Ativo'});
  save('contratos-aulas',{name:'Contrato padrão de aulas',content:'O aluno se compromete a pagar a mensalidade até o dia 10. Aulas perdidas podem ser repostas em até 30 dias, conforme disponibilidade.',status:'Ativo'});
  const classes=[
   save('escolinha',{name:'Beach Tennis Iniciante',teacher:'Prof. Carla Mendes',courtId:courts[0].id,sport:'Beach Tennis',day:'Segunda',start:'19:00',end:'20:00',capacity:8,value:150,status:'Ativo',notes:'Também às quartas, mesmo horário.'}),
   save('escolinha',{name:'Beach Tennis Avançado',teacher:'Prof. Carla Mendes',courtId:courts[1].id,sport:'Beach Tennis',day:'Terça',start:'20:00',end:'21:00',capacity:6,value:180,status:'Ativo'}),
   save('escolinha',{name:'Futevôlei Turma da Tarde',teacher:'Prof. Thiago Ramos',courtId:(courts[2]||courts[0]).id,sport:'Futevôlei',day:'Quinta',start:'17:00',end:'18:00',capacity:10,value:140,status:'Ativo'}),
   save('escolinha',{name:'Kids Beach Tennis',teacher:'Prof. Paula Viana',courtId:courts[0].id,sport:'Beach Tennis',day:'Sábado',start:'09:00',end:'10:00',capacity:10,value:120,status:'Ativo',notes:'Crianças de 6 a 12 anos.'})].filter(Boolean);
  classes.forEach((cls,k)=>{for(let j=0;j<3;j++){const cust=c(k*3+j);const reg=save('matriculas',{classId:cls.id,customerId:cust.id,date:dayIn(-40+j*5),status:'Ativo'});if(!reg)continue;
   save('mensalidades-aulas',{registrationId:reg.id,name:'Mensalidade '+month+' · '+cls.name,value:cls.value,dueDate:month+'-10',status:j===2?'Pendente':'Recebido'});
   save('frequencias',{registrationId:reg.id,date:dayIn(-7),status:j===1?'Falta':'Presente'});save('frequencias',{registrationId:reg.id,date:dayIn(-2),status:'Presente'});}
   for(const off of [-7,-2,5])save('aulas',{classId:cls.id,date:dayIn(off),start:cls.start,end:cls.end,notes:off<0?'Aula realizada.':'Próxima aula.'});});
 }
 // Lanchonete: categorias, fornecedores, produtos com fotos, estoque, mesas e pedidos
 if(!business.rows('produtos-lanchonete').length){
  const cat={};for(const n of ['Bebidas','Lanches','Açaí e sobremesas','Acessórios'])cat[n]=save('categorias-produtos-lanchonete',{name:n,status:'Ativo'})?.id;
  const sup1=save('fornecedores-lanchonete',{name:'Distribuidora Litoral',document:'11.444.777/0001-61',email:'pedidos@litoral.invalid',phone:'(11) 3333-4444',status:'Ativo'}),sup2=save('fornecedores-lanchonete',{name:'Açaí da Praia',email:'contato@acaidapraia.invalid',status:'Ativo'});
  const items=[['Refrigerante lata','Bebidas',2.8,6,48,'refrigerante.jpg',sup1],['Água mineral 500 ml','Bebidas',1.2,4,60,'agua.jpg',sup1],['Isotônico','Bebidas',3.5,8,24,'isotonico.jpg',sup1],['Cerveja long neck','Bebidas',4.2,12,36,'cerveja.jpg',sup1],['Sanduíche natural','Lanches',7,18,12,'sanduiche.jpg',null],['Açaí 500 ml','Açaí e sobremesas',9,22,15,'acai.jpg',sup2],['Bola de beach tennis','Acessórios',18,35,8,'bola.jpg',null],['Viseira','Acessórios',15,39,5,null,null]];
  const products=items.map(([name,category,cost,value,stock,img,sup],k)=>{const p=save('produtos-lanchonete',{name,categoryId:cat[category]||'',supplierId:sup?.id||'',barcode:'789'+String(1000000000+k*7331).slice(0,10),cost,value,stock,minimum:k===7?6:5,status:'Ativo'});if(img)photo('produtos-lanchonete',p,img);return p;}).filter(Boolean);
  for(const [k,p] of products.slice(0,4).entries())save('estoque-lanchonete',{productId:p.id,kind:'Entrada',quantity:24,date:dayIn(-10+k),notes:'Compra semanal'});
  const tables=['Mesa 1','Mesa 2','Mesa 3','Balcão'].map((name,k)=>save('mesas-lanchonete',{name,status:k===1?'Ocupada':'Livre'}));
  const p=name=>products.find(x=>x.name===name);
  const orders=[[0,'Recebido',-3,[['Refrigerante lata',2],['Sanduíche natural',1]]],[1,'Recebido',-1,[['Açaí 500 ml',2]]],[3,'Recebido',0,[['Cerveja long neck',4]]],[1,'Aberto',0,[['Água mineral 500 ml',2],['Isotônico',2]]],[2,'Aberto',0,[['Açaí 500 ml',1],['Refrigerante lata',1]]],[0,'Cancelado',-2,[['Sanduíche natural',1]]]];
  orders.forEach(([t,status,off,list],k)=>save('pedidos-lanchonete',{tableId:tables[t]?.id||'',customerId:c(k+2).id,date:dayIn(off),items:list.filter(([n])=>p(n)).map(([n,q])=>({productId:p(n).id,quantity:q})),status,notes:status==='Aberto'?'Comanda aberta':''}));
 }
 // Financeiro: contas, categorias, contatos, lançamentos e cobranças avulsas
 if(!business.rows('categorias-financeiro').length){
  const acc=business.rows('contas-bancarias')[0]||save('contas-bancarias',{name:'Conta principal',bank:'Banco Exemplo',agency:'0001',account:'12345-6',status:'Ativo'});
  save('contas-bancarias',{name:'Caixa da recepção',bank:'',status:'Ativo',notes:'Dinheiro em espécie.'});
  const cat={};for(const [n,k] of [['Aluguel do terreno','Despesa'],['Energia elétrica','Despesa'],['Salários','Despesa'],['Manutenção das quadras','Despesa'],['Eventos','Receita'],['Patrocínio','Receita']])cat[n]=save('categorias-financeiro',{name:n,kind:k,status:'Ativo'})?.id;
  save('contatos-financeiro',{name:'Imobiliária Central',document:'11.444.777/0001-61',email:'financeiro@imobiliaria.invalid',status:'Ativo'});save('contatos-financeiro',{name:'Companhia de Energia',status:'Ativo'});
  for(const m of [prev,month]){
   save('lancamentos',{name:'Aluguel do terreno',kind:'Despesa',value:4500,date:m+'-05',accountId:acc?.id||'',categoryId:cat['Aluguel do terreno']||'',status:m===month&&today<m+'-05'?'Pendente':'Recebido',categoryType:'Fixa'});
   save('lancamentos',{name:'Conta de energia',kind:'Despesa',value:m===prev?980:1040,date:m+'-12',accountId:acc?.id||'',categoryId:cat['Energia elétrica']||'',status:m===month&&today<m+'-12'?'Pendente':'Recebido',categoryType:'Variável'});
   save('lancamentos',{name:'Salário do recepcionista',kind:'Despesa',value:2200,date:m+'-05',accountId:acc?.id||'',categoryId:cat['Salários']||'',status:m===month&&today<m+'-05'?'Pendente':'Recebido',categoryType:'Fixa'});
  }
  save('lancamentos',{name:'Troca da areia da Quadra 2',kind:'Despesa',value:1800,date:dayIn(-12),accountId:acc?.id||'',categoryId:cat['Manutenção das quadras']||'',status:'Recebido',categoryType:'Variável'});
  save('lancamentos',{name:'Torneio de beach tennis (inscrições)',kind:'Receita',value:3200,date:dayIn(-8),accountId:acc?.id||'',categoryId:cat['Eventos']||'',status:'Recebido',categoryType:'Variável'});
  save('lancamentos',{name:'Patrocínio loja de esportes',kind:'Receita',value:1500,date:dayIn(-3),accountId:acc?.id||'',categoryId:cat['Patrocínio']||'',status:'Recebido',categoryType:'Fixa'});
  save('cobrancas-avulso',{customerId:c(4).id,name:'Aluguel do deck para aniversário',value:450,dueDate:dayIn(5),status:'Pendente'});
  save('cobrancas-avulso',{customerId:c(7).id,name:'Clínica de beach tennis',value:180,dueDate:dayIn(-4),status:'Recebido'});
  save('creditos',{customerId:c(2).id,date:dayIn(-6),value:60,notes:'Crédito por chuva no dia 4.'});save('creditos',{customerId:c(5).id,date:dayIn(-1),value:120,notes:'Pacote pré-pago.'});
 }
 // Notícias e notificações
 if(!business.rows('noticias-centro').length){save('noticias-centro',{name:'Torneio de verão',content:'Inscrições abertas para o torneio de beach tennis em janeiro. Categorias A, B, C e iniciante.',status:'Rascunho'});save('notificacoes-app',{name:'Quadras liberadas',content:'A Quadra 2 voltou a funcionar depois da troca da areia.',status:'Rascunho'});}
 // Agenda antiga da demonstração (toda no mesmo valor) é refeita com a variedade nova pelo topUpDemo.
 const stamp=new Date().toISOString();
 for(const b of business.rows('agenda').filter(b=>b.date>=dayIn(-6)&&/demonstra/i.test(b.notes||''))){db.prepare("UPDATE records SET deleted_at=? WHERE module='agenda' AND id=?").run(stamp,b.id);db.prepare("UPDATE records SET deleted_at=? WHERE module='lancamentos' AND id=?").run(stamp,'recebimento-'+b.id);}
 db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('demo-conteudo',JSON.stringify(DEMO_CONTENT_VERSION));
 seedDemoPdv(business);
 return true;
}

// PDV da demonstração: açaí montável, pizza com sabores e borda, comandas abertas e imagem do "Caixa livre".
// Roda uma vez (settings 'demo-pdv'), também em demonstrações criadas antes desta versão.
export function seedDemoPdv(business){
 const db=business.db;
 const done=JSON.parse(db.prepare("SELECT data FROM settings WHERE key='demo-pdv'").get()?.data||'0');
 if(done>=2)return false;
 if(done<1)seedDemoPdvContent(business);
 // Versão 2: a demonstração abre o PDV já no "Caixa livre" e entra em tela cheia no primeiro toque.
 db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('pdv-config',JSON.stringify({mode:'Balcão',askCustomer:'Opcional',serviceFee:10,discountMax:10,comandas:30,idleSeconds:45,idleTitle:'Caixa livre',theme:'claro',cardSize:'M',showPhotos:true,shortcuts:true,autoFullscreen:true,idleOnOpen:true,showFeatured:true}));
 db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('demo-pdv',JSON.stringify(2));
 return true;
}
function seedDemoPdvContent(business){
 const db=business.db;
 const save=(key,data,id)=>{try{return business.saveRecord(key,data,id);}catch(error){console.error('Demonstração PDV:',key,error.message);return null;}};
 const photo=(record,name)=>{if(record&&!business.photos.list('produtos-lanchonete',record.id).length)try{business.photos.add('produtos-lanchonete',record.id,demoImage(name));}catch(error){console.error('Demonstração foto:',error.message);}};
 const category=name=>business.rows('categorias-produtos-lanchonete').find(c=>c.name===name)?.id||save('categorias-produtos-lanchonete',{name,status:'Ativo'})?.id||'';
 const item=(id,name,price)=>({id,name,price,available:true});
 const frutas=save('grupos-complementos',{name:'Frutas',kind:'Complementos',min:0,max:3,repeat:'Não',pricing:'maior',status:'Ativo',items:[item('fr-morango','Morango',2),item('fr-banana','Banana',1.5),item('fr-kiwi','Kiwi',3),item('fr-manga','Manga',2)]});
 const extras=save('grupos-complementos',{name:'Coberturas e extras',kind:'Complementos',min:0,max:5,repeat:'Sim',pricing:'maior',status:'Ativo',items:[item('ex-leite','Leite condensado',2),item('ex-granola','Granola',1.5),item('ex-pacoca','Paçoca',2),item('ex-creme','Creme de avelã',5),item('ex-leiteninho','Leite em pó',2.5)]});
 const sabores=save('grupos-complementos',{name:'Sabores de pizza',kind:'Sabores',min:1,max:3,repeat:'Não',pricing:'maior',status:'Ativo',items:[item('sb-mussarela','Mussarela',0),item('sb-calabresa','Calabresa',0),item('sb-frango','Frango com catupiry',6),item('sb-portuguesa','Portuguesa',6),item('sb-queijos','Quatro queijos',8)]});
 const borda=save('grupos-complementos',{name:'Borda recheada',kind:'Complementos',min:0,max:1,repeat:'Não',pricing:'maior',status:'Ativo',items:[item('bd-catupiry','Catupiry',8),item('bd-cheddar','Cheddar',8)]});
 const acai=frutas&&extras&&save('produtos-lanchonete',{name:'Açaí na tigela',categoryId:category('Açaí e sobremesas'),kind:'Montável',description:'Açaí cremoso batido na hora. Escolha o tamanho, as frutas e as coberturas.',stockControl:'Não',stock:0,minimum:0,status:'Ativo',
  variants:[{id:'acai-300',name:'300 ml',price:15,cost:5,active:true},{id:'acai-500',name:'500 ml',price:22,cost:7,active:true},{id:'acai-700',name:'700 ml',price:28,cost:9,active:true}],groups:[frutas.id,extras.id]});
 photo(acai,'acai.jpg');
 const pizza=sabores&&borda&&save('produtos-lanchonete',{name:'Pizza',categoryId:category('Pizzas'),kind:'Montável',description:'Massa de fermentação natural. Até 3 sabores na grande; cobra pelo sabor mais caro.',stockControl:'Não',stock:0,minimum:0,status:'Ativo',
  variants:[{id:'pz-p',name:'Pequena',price:39,cost:12,maxFlavors:1,active:true},{id:'pz-m',name:'Média',price:49,cost:15,maxFlavors:2,active:true},{id:'pz-g',name:'Grande',price:59,cost:18,maxFlavors:3,active:true}],groups:[sabores.id,borda.id]});
 photo(pizza,'pizza.jpg');
 // Comandas abertas para mostrar a grade de comandas e o fechamento com taxa de serviço.
 const today=dayIn(0),people=business.rows('clientes'),beer=business.rows('produtos-lanchonete').find(p=>p.name==='Cerveja long neck'),soda=business.rows('produtos-lanchonete').find(p=>p.name==='Refrigerante lata');
 if(acai&&beer)save('pedidos-lanchonete',{orderType:'Comanda',comanda:'12',customerId:people[1]?.id||'',date:today,status:'Aberto',notes:'Venda no PDV',serviceFee:5.3,discount:0,
  items:[{productId:acai.id,variantId:'acai-500',options:[{groupId:frutas.id,itemId:'fr-morango'},{groupId:extras.id,itemId:'ex-creme'}],quantity:1},{productId:beer.id,quantity:2}]});
 if(pizza&&soda)save('pedidos-lanchonete',{orderType:'Comanda',comanda:'7',customerId:people[4]?.id||'',date:today,status:'Aberto',notes:'Venda no PDV',serviceFee:9.3,discount:0,
  items:[{productId:pizza.id,variantId:'pz-g',options:[{groupId:sabores.id,itemId:'sb-calabresa'},{groupId:sabores.id,itemId:'sb-queijos'},{groupId:borda.id,itemId:'bd-catupiry'}],quantity:1},{productId:soda.id,quantity:3}]});
 if(!db.prepare("SELECT 1 FROM record_photos WHERE module='pdv' AND record_id='idle'").get())db.prepare('INSERT INTO record_photos VALUES(?,?,?,?,?,?,?)').run(randomUUID(),'pdv','idle',0,'image/jpeg',readFileSync(join(ASSETS,'capa.jpg')),new Date().toISOString());
}

// Página de reservas da demonstração: publicada, com capa, cores, regras e política de cancelamento.
export function demoPortal(name){return {published:true,title:name,description:'Beach tennis, futevôlei e pádel no coração da cidade. Reserve online em poucos cliques e pague como preferir.',address:'Avenida das Quadras, 1000 · Centro · São Paulo/SP',phone:'(11) 98888-7777',color:'#034996',duration:60,
 template:'vitrine',page:'claro',accent:'#4fb3ff',welcome:'Bem-vindo à Arena Demonstração! Escolha a quadra, o dia e o horário.',rules:'Chegue 10 minutos antes.\nUse calçado adequado ou jogue descalço na areia.\nCancelamentos gratuitos até 24 horas antes.',instagram:'arenademonstracao',whatsapp:'11988887777',showAddress:true,showPhone:true,daysAhead:30,maxSlots:3,
 payment:{mode:'escolha',holdMinutes:20,provider:'mercadopago'},cancel:{allowed:true,untilHours:24,refund:'integral',refundPercent:50,refundUntilHours:24,text:'Em caso de chuva, remarcamos sem custo.'}};}
