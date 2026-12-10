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
export function topUpDemo(business){
 let customers=business.rows('clientes');
 if(!customers.length)customers=CUSTOMERS.map((name,i)=>business.saveRecord('clientes',{name,kind:'Pessoa física',email:name.toLowerCase().normalize('NFD').replace(/[^a-z ]/g,'').replace(/ /g,'.')+'@exemplo.invalid',phone:'119'+String(80000000+i*1111111).slice(0,8),city:'São Paulo',state:'SP',status:'Ativo'}));
 const courts=business.rows('quadras'),tariffs=business.rows('tarifas');if(!courts.length)return 0;
 const taken=new Set(business.rows('agenda').map(b=>b.date));let created=0;
 for(let offset=-6;offset<=7;offset++){
  const date=dayIn(offset);if(taken.has(date))continue;
  courts.forEach((court,c)=>SLOTS.forEach(([start,end],s)=>{
   if((s+c+offset+14)%3===0)return;
   const customer=customers[(s*3+c+offset+20)%customers.length],monthly=s===5&&c===0;
   try{business.saveRecord('agenda',{courtId:court.id,customerId:customer.id,date,start,end,tariffId:tariffs.find(t=>t.courtId===court.id)?.id||'',value:monthly?100:120,kind:monthly?'Mensalista':'Avulsa',status:offset<0||(offset===0&&s<3)?'Recebido':(s+c)%4===0?'Recebido':'Pendente',notes:'Reserva fictícia da demonstração'});created++;}catch{}
  }));
 }
 return created;
}
