// Aulas / Escolinha: horários das turmas (ocupam a quadra), chamada, aula cancelada e mensalidades geradas todo mês.
import {WEEK_DAYS,classDays,classSlots,classSchedule,enrollmentValue,lessonsOn,weekdayOf} from './modules.mjs';

const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
const mins=x=>Number(String(x).slice(0,2))*60+Number(String(x).slice(3,5));
const overlap=(a,b)=>mins(a.start)<mins(b.end)&&mins(a.end)>mins(b.start);
const br=d=>d.split('-').reverse().join('/');
const addDays=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const CLOSED=['Cancelado','Estornado'];
export const BILLING_KEY='aulas-mensalidades',AHEAD_DAYS=10;

export function createSchool({db,rows,get,put,fail,transaction,audit,save,enabled=()=>true}){
 const linkedCourts=courtId=>{const set=new Set([courtId]);for(const x of rows('bloqueios-quadras')){if(x.primaryCourtId===courtId)set.add(x.secondaryCourtId);if(x.secondaryCourtId===courtId)set.add(x.primaryCourtId);}return set;};
 // Aulas do dia que ocupam quadra (turma ativa, já iniciada e sem a aula cancelada).
 const busyOn=date=>enabled()?lessonsOn({classes:rows('escolinha'),lessons:rows('aulas'),date}).filter(x=>x.occupies&&!x.cancelled):[];
 const clash=(courts,date,start,end)=>busyOn(date).find(x=>courts.has(x.courtId)&&overlap(x,{start,end}))||null;
 const assertFree=(courts,date,start,end)=>{const x=clash(courts,date,start,end);if(x)throw fail(`Horário da turma ${x.name} (${x.start} às ${x.end}).`,409);};

 // Turma: dias, horário próprio de cada dia e conflito com outras turmas e reservas futuras.
 function validateClass(d,old){
  const picked=Array.isArray(d.days)&&d.days.length?d.days:typeof d.day==='string'&&WEEK_DAYS.includes(d.day)?[d.day]:[];
  d.days=WEEK_DAYS.filter(x=>picked.includes(x));if(!d.days.length&&!old)throw fail('Escolha pelo menos um dia da semana.');
  d.day=d.days[0]||'';
  const times={};
  if(d.times&&typeof d.times==='object'&&!Array.isArray(d.times))for(const day of d.days){const t=d.times[day];if(!t)continue;const start=String(t.start||''),end=String(t.end||'');
   if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(end))throw fail(`Informe o horário de ${day}.`);if(mins(start)>=mins(end))throw fail(`Em ${day}, o fim deve ser depois do início.`);
   if(start!==d.start||end!==d.end)times[day]={start,end};}
  d.times=times;
  const shape=x=>x?JSON.stringify([classSlots(x),x.courtId,x.from||'',(x.status||'Ativo')!=='Inativo',x.blockCourt!=='Não']):'';
  if(d.status==='Inativo'||d.blockCourt==='Não'||shape(d)===shape(old))return;
  const courts=linkedCourts(d.courtId),slots=classSlots(d);
  for(const c of rows('escolinha')){if(c.id===old?.id||c.status==='Inativo'||c.blockCourt==='Não'||!courts.has(c.courtId))continue;
   const hit=classSlots(c).find(a=>slots.some(b=>a.day===b.day&&overlap(a,b)));if(hit)throw fail(`A turma ${c.name} já usa esta quadra em ${hit.day}, das ${hit.start} às ${hit.end}.`,409);}
  const since=[today(),d.from||''].sort().at(-1),taken=rows('agenda').filter(b=>!CLOSED.includes(b.status)&&b.date>=since&&courts.has(b.courtId)&&slots.some(s=>s.day===weekdayOf(b.date)&&overlap(s,b))).sort((a,b)=>a.date.localeCompare(b.date));
  if(taken.length)throw fail(`${taken.length===1?'Existe 1 reserva':`Existem ${taken.length} reservas`} no horário da turma (${taken.slice(0,3).map(b=>br(b.date)+' '+b.start).join(', ')}${taken.length>3?'…':''}). Remarque ou cancele antes, ou marque que a turma não ocupa a quadra.`,409);
 }
 function validateEnrollment(d,old){
  if(!d.dueDay)d.dueDay=10;if(!Number.isInteger(d.dueDay)||d.dueDay<1||d.dueDay>31)throw fail('Dia do vencimento: de 1 a 31.');
  if(!old){const birth=get('clientes',d.customerId)?.birth;if(birth&&!d.guardianName){const limit=(Number(today().slice(0,4))-18)+today().slice(4);if(birth>limit)throw fail('O aluno é menor de idade. Informe o nome do responsável.');}}
  // A partir de quando a mensalidade é gerada: nunca cobra meses passados ao matricular, reativar ou deixar de ser isento.
  const billed=x=>x&&x.status!=='Inativo'&&x.billing!=='Isento';
  d.billFrom=!old?[today(),d.date].sort().at(-1):billed(d)&&!billed(old)?today():typeof old.billFrom==='string'?old.billFrom:'';
 }

 const billing=()=>{const raw=db.prepare('SELECT data FROM settings WHERE key=?').get(BILLING_KEY);if(raw)return JSON.parse(raw.data);const fresh={auto:true,since:today()};saveBilling(fresh);return fresh;};
 const saveBilling=x=>db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(BILLING_KEY,JSON.stringify(x));
 function setAuto(auto){const now=billing();if(now.auto!==auto)saveBilling({auto,since:auto?today():now.since});generate(true);return billing();}
 let lastRun='';
 // Cria as mensalidades que vencem nos próximos dias. Uma por aluno e mês: a que foi excluída não volta, e a lançada à mão conta.
 function generate(force=false){
  if(!enabled()||(!force&&lastRun===today()))return 0;
  const cfg=billing();if(!cfg.auto){lastRun=today();return 0;}
  const limit=addDays(today(),AHEAD_DAYS),manual=new Set(rows('mensalidades-aulas').map(x=>x.registrationId+'|'+String(x.dueDate||'').slice(0,7)));let created=0;
  for(const reg of rows('matriculas')){
   if(reg.status==='Inativo'||reg.billing==='Isento')continue;const c=get('escolinha',reg.classId);if(!c||c.status==='Inativo')continue;
   const value=enrollmentValue(reg,{turma:c,plan:get('planos-aulas',reg.planId)});if(!(value>0))continue;
   const from=[cfg.since,reg.billFrom||reg.date||'',c.from||''].sort().at(-1);
   for(let ym=from.slice(0,7);ym<=limit.slice(0,7);){
    const [y,m]=ym.split('-').map(Number),due=ym+'-'+String(Math.min(Number(reg.dueDay)||10,new Date(Date.UTC(y,m,0)).getUTCDate())).padStart(2,'0'),id=`mens-${reg.id}-${ym}`;
    if(due>=from&&due<=limit&&!manual.has(reg.id+'|'+ym)&&!db.prepare('SELECT 1 FROM records WHERE id=?').get(id)){save('mensalidades-aulas',{registrationId:reg.id,name:`Mensalidade ${ym} · ${c.name}`,value,dueDate:due,status:'Pendente'},id);created++;}
    ym=m===12?`${y+1}-01`:`${y}-${String(m+1).padStart(2,'0')}`;
   }
  }
  lastRun=today();return created;
 }
 // Turma reativada: não cobra os meses em que ficou parada.
 const classReactivated=classId=>{for(const reg of rows('matriculas'))if(reg.classId===classId&&reg.status!=='Inativo'){const {id,...data}=reg;put('matriculas',id,{...data,billFrom:today()});}};

 const lessonFor=(classId,date)=>{const c=get('escolinha',classId);if(!c)throw fail('Turma não encontrada.',404);if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date+'T12:00:00Z')))throw fail('Data inválida.');
  const row=rows('aulas').find(x=>x.classId===classId&&x.date===date),slot=classSlots(c).find(x=>x.day===weekdayOf(date));if(!row&&!slot)throw fail('Esta turma não tem aula neste dia.');
  return {c,row,start:row?.start||slot.start,end:row?.end||slot.end};};
 const write=(x,date,patch)=>{const {id,createdAt,...data}=x.row||{};return save('aulas',{classId:x.c.id,date,start:x.start,end:x.end,notes:'',...data,...patch},id);};
 function roll(input,user){return transaction(()=>{
  const date=String(input.date||''),x=lessonFor(String(input.classId||''),date);if(date>today())throw fail('A chamada só pode ser feita no dia da aula ou depois.');
  if(x.row?.status==='Cancelada')throw fail('Esta aula está cancelada.',409);
  if(!Array.isArray(input.marks)||input.marks.length>500)throw fail('Chamada inválida.');
  const known=rows('frequencias').filter(f=>f.date===date);
  for(const mark of input.marks){const reg=get('matriculas',String(mark?.registrationId||''));if(!reg||reg.classId!==x.c.id)throw fail('Aluno não pertence a esta turma.');if(!['Presente','Falta','Justificada'].includes(mark.status))throw fail('Presença inválida.');
   const old=known.find(f=>f.registrationId===reg.id);save('frequencias',{registrationId:reg.id,date,status:mark.status,notes:old?.notes||''},old?.id);}
  const lesson=write(x,date,{status:'Realizada',...(input.notes===undefined?{}:{notes:String(input.notes).slice(0,1000)})});audit(user.id,'roll','aulas',lesson.id);return {ok:true,lessonId:lesson.id};
 });}
 function lesson(input,user){return transaction(()=>{
  const date=String(input.date||''),x=lessonFor(String(input.classId||''),date),cancel=input.action==='cancel';if(!cancel&&input.action!=='restore')throw fail('Ação inválida.');
  if(cancel){if(x.row?.status==='Cancelada')throw fail('Esta aula já está cancelada.',409);if(rows('frequencias').some(f=>f.date===date&&get('matriculas',f.registrationId)?.classId===x.c.id))throw fail('A chamada desta aula já foi feita.',409);}
  else{if(x.row?.status!=='Cancelada')throw fail('Esta aula não está cancelada.',409);
   if(x.c.blockCourt!=='Não'){const courts=linkedCourts(x.c.courtId);if(rows('agenda').some(b=>!CLOSED.includes(b.status)&&b.date===date&&courts.has(b.courtId)&&overlap(b,x)))throw fail('A quadra já foi reservada neste horário.',409);}}
  const saved=write(x,date,{status:cancel?'Cancelada':'Prevista',notes:cancel?String(input.reason||'').trim().slice(0,300):''});audit(user.id,cancel?'cancel':'restore','aulas',saved.id);return {ok:true};
 });}
 return {busyOn,assertFree,linkedCourts,validateClass,validateEnrollment,generate,billing,setAuto,classReactivated,roll,lesson,classSchedule,classDays};
}
