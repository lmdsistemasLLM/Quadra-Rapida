import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {classSchedule,weekdayOf} from '../modules.mjs';

const iso=n=>{const d=new Date(new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'})+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
async function fixture(t,flags={}){
 const server=await createApp({databasePath:':memory:',features:()=>flags});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{await new Promise(done=>{server.close(done);server.closeAllConnections();});});
 const origin='http://127.0.0.1:'+server.address().port;let cookie='',csrf='';
 const request=async(path,body,method=body?'POST':'GET')=>{const res=await fetch(origin+'/api'+path,{method,headers:{'content-type':'application/json',cookie,'x-csrf-token':csrf,origin},body:body?JSON.stringify(body):undefined});const data=await res.json(),set=res.headers.get('set-cookie');if(set)cookie=set.split(';')[0];if(data.csrf)csrf=data.csrf;return {status:res.status,data};};
 await request('/setup',{name:'Gestor de teste',email:'gestor@example.com',password:'SenhaDeTeste-2026',demo:false});
 const save=(key,data,id)=>request('/records/'+key+(id?'/'+id:''),data,id?'PUT':'POST'),list=async key=>(await request('/bootstrap')).data.records[key];
 const court=(await save('quadras',{name:'Quadra 1',floor:'Areia',sport:'Beach Tennis',covered:'Sim',online:'Sim',status:'Ativo'})).data;
 const prof=(await save('professores',{name:'Ana'})).data,aluno=(await save('clientes',{name:'Aluno Um'})).data;
 const turma=(extra={})=>save('escolinha',{name:'Turma A',teacherId:prof.id,courtId:court.id,sport:'Futsal',days:[weekdayOf(iso(3))],start:'18:00',end:'19:00',value:100,status:'Ativo',...extra});
 const book=(date,extra={})=>save('agenda',{courtId:court.id,customerId:aluno.id,date,start:'18:00',end:'19:00',value:80,kind:'Avulsa',...extra});
 return {server,save,request,list,court,prof,aluno,turma,book};
}
const dueIn=n=>Number(iso(n).slice(8));

test('turma aceita vários dias, com horário próprio em um deles',async t=>{
 const f=await fixture(t);assert.equal((await f.turma({days:[]})).status,400);
 const c=(await f.turma({days:['Sábado','Segunda','Quarta'],times:{'Sábado':{start:'09:00',end:'10:00'},Segunda:{start:'18:00',end:'19:00'}}})).data;
 assert.deepEqual([c.days,c.times],[['Segunda','Quarta','Sábado'],{'Sábado':{start:'09:00',end:'10:00'}}]);assert.equal(classSchedule(c),'Seg, Qua · 18:00 às 19:00 | Sábado · 09:00 às 10:00');
 assert.equal((await f.turma({name:'B',days:['Sexta'],times:{Sexta:{start:'20:00',end:'19:00'}}})).status,400);
 assert.equal(classSchedule({day:'Terça',start:'08:00',end:'09:00'}),'Terça · 08:00 às 09:00','turma antiga com um dia só');
});
test('turma ocupa a quadra: recusa reserva e outra turma, e respeita reservas já feitas',async t=>{
 const f=await fixture(t),c=(await f.turma()).data,date=iso(3);
 const no=await f.book(date);assert.equal(no.status,409);assert.match(no.data.error,/turma Turma A/);
 assert.equal((await f.book(iso(4))).status,201);const free=(await f.book(date,{start:'19:00',end:'20:00'})).data;assert.ok(free.id);
 assert.equal((await f.request(`/agenda/${free.id}/reschedule`,{date,courtId:f.court.id,start:'18:00'})).status,409);
 assert.equal((await f.turma({name:'B',start:'18:30',end:'19:30'})).status,409,'outra turma na mesma quadra e horário');
 const clash=await f.turma({name:'C',days:[weekdayOf(iso(4))]});assert.equal(clash.status,409);assert.match(clash.data.error,/Existe 1 reserva/);
 assert.equal((await f.turma({name:'C',days:[weekdayOf(iso(4))],blockCourt:'Não'})).status,201);
 assert.equal((await f.save('escolinha',{...c,status:'Inativo'},c.id)).status,200);assert.equal((await f.book(date)).status,201,'turma inativa libera a quadra');
});
test('com o módulo Aulas desligado a turma não prende a quadra',async t=>{
 const flags={},f=await fixture(t,flags);await f.turma();flags.aulas=false;assert.equal((await f.book(iso(3))).status,201);
});
test('aula cancelada libera a quadra e não volta se o horário foi reservado',async t=>{
 const f=await fixture(t),c=(await f.turma()).data,date=iso(3),act=action=>f.request('/school/lesson',{classId:c.id,date,action});
 assert.equal((await act('cancel')).status,200);assert.equal((await act('cancel')).status,409);
 const b=(await f.book(date)).data;assert.ok(b.id);assert.equal((await act('restore')).status,409);
 assert.equal((await f.request(`/agenda/${b.id}/cancel`,{action:'reter'})).status,200);assert.equal((await act('restore')).status,200);assert.equal((await f.book(date)).status,409);
});
test('chamada grava a turma inteira e pode ser corrigida',async t=>{
 const f=await fixture(t),c=(await f.turma({days:[weekdayOf(iso(0))]})).data,outro=(await f.save('clientes',{name:'Aluno Dois'})).data;
 const r1=(await f.save('matriculas',{classId:c.id,customerId:f.aluno.id,date:iso(-5)})).data,r2=(await f.save('matriculas',{classId:c.id,customerId:outro.id,date:iso(-5)})).data;
 const roll=(a,b,date=iso(0))=>f.request('/school/roll',{classId:c.id,date,notes:'ok',marks:[{registrationId:r1.id,status:a},{registrationId:r2.id,status:b}]});
 assert.equal((await roll('Presente','Falta')).status,200);assert.equal((await roll('Presente','Justificada')).status,200);
 const marks=await f.list('frequencias');assert.deepEqual(marks.map(x=>[x.registrationId,x.status]).sort(),[[r1.id,'Presente'],[r2.id,'Justificada']].sort());
 assert.deepEqual((await f.list('aulas')).map(x=>x.status),['Realizada']);
 assert.equal((await roll('Presente','Falta',iso(7))).status,400,'dia futuro');assert.equal((await roll('Presente','X')).status,400);assert.equal((await roll('Presente','Falta',iso(-1))).status,400,'dia sem aula');
 assert.equal((await f.request('/school/lesson',{classId:c.id,date:iso(0),action:'cancel'})).status,409);
});
test('mensalidade é gerada uma vez por mês, com o valor certo e sem cobrar o passado',async t=>{
 const f=await fixture(t),c=(await f.turma()).data,plan=(await f.save('planos-aulas',{name:'2x',value:250,lessons:2})).data;
 const people=[];for(const n of ['Plano','Combinado','Isento','Longe'])people.push((await f.save('clientes',{name:n})).data);
 const reg=(i,extra)=>f.save('matriculas',{classId:c.id,customerId:people[i].id,date:iso(-90),dueDay:dueIn(5),...extra});
 const a=(await reg(0,{planId:plan.id})).data,b=(await reg(1,{planId:plan.id,value:180})).data;await reg(2,{billing:'Isento'});await reg(3,{dueDay:dueIn(-3)===dueIn(5)?dueIn(-2):dueIn(-3)});
 let list=await f.list('mensalidades-aulas');assert.deepEqual(list.map(x=>[x.registrationId,x.value,x.dueDate,x.status]).sort(),[[a.id,250,iso(5),'Pendente'],[b.id,180,iso(5),'Pendente']].sort(),'só o vencimento que vem, nada dos meses passados');
 const mine=list.find(x=>x.registrationId===a.id);assert.equal((await f.request('/records/mensalidades-aulas/'+mine.id,null,'DELETE')).status,200);
 await f.save('matriculas',{...a,notes:'x'},a.id);list=await f.list('mensalidades-aulas');assert.deepEqual(list.map(x=>x.registrationId),[b.id],'a excluída não volta');
 assert.equal((await reg(3,{dueDay:40})).status,400);
});
test('mensalidade lançada à mão conta e a geração pode ser desligada',async t=>{
 const f=await fixture(t),c=(await f.turma()).data;assert.equal((await f.request('/school/billing',{auto:false})).data.auto,false);
 const r=(await f.save('matriculas',{classId:c.id,customerId:f.aluno.id,date:iso(0),dueDay:dueIn(4)})).data;assert.equal((await f.list('mensalidades-aulas')).length,0);
 await f.save('mensalidades-aulas',{registrationId:r.id,name:'Manual',value:90,dueDate:iso(4)});await f.request('/school/billing',{auto:true});
 assert.deepEqual((await f.list('mensalidades-aulas')).map(x=>x.name),['Manual']);
});
test('aluno menor de idade exige responsável',async t=>{
 const f=await fixture(t),c=(await f.turma()).data,kid=(await f.save('clientes',{name:'Criança',birth:iso(-3000)})).data,base={classId:c.id,customerId:kid.id,date:iso(0)};
 assert.match((await f.save('matriculas',base)).data.error,/menor de idade/);assert.equal((await f.save('matriculas',{...base,guardianName:'Mãe',guardianDocument:'111'})).status,400);
 assert.equal((await f.save('matriculas',{...base,guardianName:'Mãe',guardianDocument:'52998224725'})).status,201);
});
test('cobrança de reserva é recebida com a forma de pagamento e não duplica',async t=>{
 const f=await fixture(t),b=(await f.book(iso(2))).data,charge=(await f.save('cobrancas-agenda',{bookingId:b.id,name:'Reserva',value:80,dueDate:iso(2)})).data,path=`/records/cobrancas-agenda/${charge.id}/receive`;
 await f.request('/cash/open',{opening:0});assert.equal((await f.request(path,{method:'X'})).status,400);
 const paid=await f.request(path,{method:'Pix'});assert.equal(paid.status,200,JSON.stringify(paid.data));assert.deepEqual(paid.data.movements.map(m=>[m.method,m.amountCents]),[['Pix',8000]]);
 const row=(await f.list('agenda')).find(x=>x.id===b.id);assert.deepEqual([row.status,row.receivedChargeId],['Recebido',charge.id]);assert.equal((await f.request(`/agenda/${b.id}/receive`,{method:'Pix',amount:80})).status,409);
 assert.equal((await f.list('lancamentos')).filter(x=>x.status==='Recebido').reduce((n,x)=>n+x.value,0),80,'uma receita só');
 const p=(await f.book(iso(1))).data,c2=(await f.save('cobrancas-agenda',{bookingId:p.id,name:'Outra',value:80,dueDate:iso(1)})).data;await f.request(`/agenda/${p.id}/receive`,{method:'Pix',amount:30});
 assert.equal((await f.request(`/records/cobrancas-agenda/${c2.id}/receive`,{method:'Pix'})).status,409,'reserva com parte já recebida');
});
