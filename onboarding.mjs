// Cadastro completo do dono da arena: valida os dados do assistente, guarda o perfil no banco mestre
// e prepara o banco da arena (quadras, horários de funcionamento, tarifa avulsa e página de reservas).
import {moduleMap} from './modules.mjs';
import {fail,textField} from './platform-security.mjs';
import {findCity} from './geo.mjs';

export const weekDays=['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'];
export const states=['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
const courtField=key=>moduleMap.quadras.fields.find(field=>field.key===key);
export const sportOptions=courtField('sport').options;
export const floorOptions=courtField('floor').options;
const digits=value=>String(value??'').replace(/\D/g,'');
const time=value=>{const text=String(value??'');if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(text))throw fail('Use horários no formato HH:MM.');return text;};
const minutes=value=>Number(value.slice(0,2))*60+Number(value.slice(3));

export function validCpf(value){
 const n=digits(value);if(n.length!==11||/^(\d)\1{10}$/.test(n))return false;
 const check=size=>{let sum=0;for(let i=0;i<size;i++)sum+=Number(n[i])*(size+1-i);const rest=(sum*10)%11;return rest===10?0:rest;};
 return check(9)===Number(n[9])&&check(10)===Number(n[10]);
}
export function validCnpj(value){
 const n=digits(value);if(n.length!==14||/^(\d)\1{13}$/.test(n))return false;
 const check=size=>{const weights=size===12?[5,4,3,2,9,8,7,6,5,4,3,2]:[6,5,4,3,2,9,8,7,6,5,4,3,2];const sum=weights.reduce((total,weight,i)=>total+Number(n[i])*weight,0)%11;return sum<2?0:11-sum;};
 return check(12)===Number(n[12])&&check(13)===Number(n[13]);
}

// Retorna null quando o cadastro veio sem os dados do assistente (contas criadas pela API simples).
export function normalizeOnboarding(input,{plans=[]}={}){
 const raw=input?.profile;if(raw===undefined||raw===null)return null;
 if(typeof raw!=='object'||Array.isArray(raw))throw fail('Dados da arena inválidos.');
 const document=digits(raw.document);
 const documentType=document.length===11?'CPF':document.length===14?'CNPJ':'';
 if(!(documentType==='CPF'?validCpf(document):documentType==='CNPJ'&&validCnpj(document)))throw fail('Informe um CPF ou CNPJ válido.');
 const phone=digits(raw.phone);if(!/^[1-9]{2}9?\d{8}$/.test(phone))throw fail('Informe um celular/WhatsApp com DDD.');
 const cep=digits(raw.cep);if(cep.length!==8)throw fail('Informe um CEP com 8 dígitos.');
 const state=String(raw.state||'').toUpperCase();if(!states.includes(state))throw fail('Selecione a UF.');
 const profile={documentType,document,phone,cep,state,street:textField(raw.street,120),number:textField(raw.number,20),complement:textField(raw.complement||'',60,false),district:textField(raw.district,80),city:textField(raw.city,80)};
 const city=findCity(state,profile.city);if(!city)throw fail(`Cidade não encontrada em ${state}. Confira o nome do município.`);profile.city=city.name;
 const plan=raw.planId?plans.find(p=>p.id===String(raw.planId)&&p.published):null;
 if(raw.planId&&!plan)throw fail('O plano escolhido não está disponível.');
 const limit=plan?.court_limit||5;
 if(!Array.isArray(raw.courts)||!raw.courts.length)throw fail('Cadastre ao menos uma quadra.');
 if(raw.courts.length>limit)throw fail(`O ${plan?'plano escolhido':'cadastro inicial'} permite até ${limit} quadras.`);
 const courts=raw.courts.map((court,index)=>{
  const sport=String(court?.sport||''),floor=String(court?.floor||'');
  if(!sportOptions.includes(sport))throw fail(`Selecione o esporte da quadra ${index+1}.`);
  if(!floorOptions.includes(floor))throw fail(`Selecione o piso da quadra ${index+1}.`);
  return {name:textField(court.name||`Quadra ${index+1}`,60),sport,floor,covered:court.covered===true||court.covered==='Sim'?'Sim':'Não'};
 });
 if(new Set(courts.map(c=>c.name.toLowerCase())).size!==courts.length)throw fail('Use nomes diferentes para cada quadra.');
 if(!Array.isArray(raw.hours))throw fail('Informe o horário de funcionamento.');
 const hours=raw.hours.map(entry=>{
  const day=String(entry?.day||'');if(!weekDays.includes(day))throw fail('Dia de funcionamento inválido.');
  const start=time(entry.start),end=time(entry.end);if(minutes(end)-minutes(start)<60)throw fail(`${day}: o fechamento deve ser ao menos 1 hora depois da abertura.`);
  return {day,start,end};
 });
 if(!hours.length)throw fail('Marque ao menos um dia de funcionamento.');
 if(new Set(hours.map(h=>h.day)).size!==hours.length)throw fail('Cada dia deve aparecer uma única vez.');
 hours.sort((a,b)=>weekDays.indexOf(a.day)-weekDays.indexOf(b.day));
 const priceCents=Math.round(Number(raw.hourlyPrice)*100);
 if(!Number.isInteger(priceCents)||priceCents<100||priceCents>1000000)throw fail('Informe o valor por hora entre R$ 1,00 e R$ 10.000,00.');
 return {profile,courts,hours,priceCents,planId:plan?.id||null};
}

export const formatAddress=p=>p?`${p.street}, ${p.number}${p.complement?' - '+p.complement:''} · ${p.district} · ${p.city}/${p.state} · CEP ${p.cep.slice(0,5)}-${p.cep.slice(5)}`:'';

export function createOnboarding({db}){
 db.exec(`CREATE TABLE IF NOT EXISTS tenant_profiles(tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),document_type TEXT NOT NULL,document TEXT NOT NULL,phone TEXT NOT NULL,cep TEXT NOT NULL,street TEXT NOT NULL,number TEXT NOT NULL,complement TEXT NOT NULL DEFAULT '',district TEXT NOT NULL,city TEXT NOT NULL,state TEXT NOT NULL,sports TEXT NOT NULL,courts INTEGER NOT NULL,hourly_price_cents INTEGER NOT NULL,desired_plan_id TEXT,setup_status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`);
 const parse=row=>row&&{...row,sports:JSON.parse(row.sports)};
 return {
  saveProfile(tenantId,data){const stamp=new Date().toISOString(),p=data.profile;db.prepare(`INSERT INTO tenant_profiles VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?)`).run(tenantId,p.documentType,p.document,p.phone,p.cep,p.street,p.number,p.complement,p.district,p.city,p.state,JSON.stringify([...new Set(data.courts.map(c=>c.sport))]),data.courts.length,data.priceCents,data.planId,stamp,stamp);},
  profile:tenantId=>parse(db.prepare('SELECT * FROM tenant_profiles WHERE tenant_id=?').get(tenantId)),
  profiles:()=>new Map(db.prepare('SELECT * FROM tenant_profiles').all().map(row=>[row.tenant_id,parse(row)])),
  markSetup:(tenantId,status)=>db.prepare('UPDATE tenant_profiles SET setup_status=?,updated_at=? WHERE tenant_id=?').run(status,new Date().toISOString(),tenantId),
 };
}

// Grava a estrutura inicial no banco da própria arena. Só roda uma vez: se já existem quadras, nada é duplicado.
export function seedArena(business,data){
 if(business.rows('quadras').length)return {courts:0,hours:0,tariffs:0,skipped:true};
 const days=data.hours.map(h=>h.day);
 const opening=data.hours.reduce((min,h)=>h.start<min?h.start:min,'23:59'),closing=data.hours.reduce((max,h)=>h.end>max?h.end:max,'00:00');
 const courts=data.courts.map((court,index)=>business.saveRecord('quadras',{name:court.name,sport:court.sport,sports:[court.sport],floor:court.floor,covered:court.covered,position:index+1,online:'Sim',status:'Ativo'}));
 for(const h of data.hours)business.saveRecord('horarios',{name:'Funcionamento · '+h.day,day:h.day,start:h.start,end:h.end,status:'Ativo'});
 for(const court of courts)business.saveRecord('tarifas',{name:'Avulsa · '+court.name,courtId:court.id,value:data.priceCents/100,kind:'Avulsa',modality:'Avulsa',start:opening,end:closing,days,duration:'Todas',status:'Ativo'});
 return {courts:courts.length,hours:data.hours.length,tariffs:courts.length,skipped:false};
}
