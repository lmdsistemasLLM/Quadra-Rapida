import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../server.mjs';

async function fixture(t){
 const server=await createApp({databasePath:':memory:'});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{await new Promise(done=>{server.close(done);server.closeAllConnections();});});
 const origin='http://127.0.0.1:'+server.address().port;let cookie='',csrf='';
 const request=async(path,body,method=body?'POST':'GET')=>{const res=await fetch(origin+'/api'+path,{method,headers:{'content-type':'application/json',cookie,'x-csrf-token':csrf,origin},body:body?JSON.stringify(body):undefined});const data=await res.json(),set=res.headers.get('set-cookie');if(set)cookie=set.split(';')[0];if(data.csrf)csrf=data.csrf;return {status:res.status,data};};
 await request('/setup',{name:'Gestor de teste',email:'gestor@example.com',password:'SenhaDeTeste-2026',demo:false});
 const save=(key,data,id)=>request('/records/'+key+(id?'/'+id:''),data,id?'PUT':'POST'),get=async(key,id)=>(await request('/records/'+key+'/'+id)).data;
 const court=(await save('quadras',{name:'Quadra 1',floor:'Areia',sport:'Beach Tennis',covered:'Sim',online:'Sim',status:'Ativo'})).data;
 const turma=(name,extra={})=>save('escolinha',{name,courtId:court.id,sport:'Futsal',day:'Segunda',start:'18:00',end:'19:00',value:100,status:'Ativo',...extra});
 return {save,get,request,turma};
}
test('turma escolhe o professor do cadastro e acompanha a troca de nome',async t=>{
 const f=await fixture(t),prof=(await f.save('professores',{name:'Ana Souza',sports:['Futsal'],document:'529.982.247-25',cref:'012345-G/SP'})).data;
 assert.deepEqual([prof.sports,prof.cref],[['Futsal'],'012345-G/SP']);
 assert.equal((await f.turma('Sem professor')).status,400);assert.equal((await f.turma('X',{teacherId:'nao-existe'})).status,400);
 const c=(await f.turma('Turma A',{teacherId:prof.id})).data;assert.equal(c.teacher,'Ana Souza');
 assert.equal((await f.save('professores',{...prof,name:'Ana Lima'},prof.id)).status,200);
 const after=await f.get('escolinha',c.id);assert.deepEqual([after.teacher,after.teacherId],['Ana Lima',prof.id]);
 assert.equal((await f.request('/records/professores/'+prof.id,null,'DELETE')).status,409,'professor com turma não é excluído');
});
test('turmas marcadas no professor passam para ele e as desmarcadas ficam sem professor',async t=>{
 const f=await fixture(t),ana=(await f.save('professores',{name:'Ana'})).data,bia=(await f.save('professores',{name:'Bia'})).data;
 const a=(await f.turma('A',{teacherId:ana.id})).data,b=(await f.turma('B',{teacherId:ana.id,day:'Terça'})).data;
 assert.equal((await f.save('professores',{...bia,classIds:[b.id]},bia.id)).status,200);
 assert.equal((await f.get('escolinha',b.id)).teacher,'Bia');assert.equal((await f.get('escolinha',a.id)).teacher,'Ana');
 assert.equal((await f.save('professores',{...ana,classIds:[]},ana.id)).status,200);
 const free=await f.get('escolinha',a.id);assert.deepEqual([free.teacher,free.teacherId],['','']);assert.equal((await f.get('escolinha',b.id)).teacher,'Bia');
 assert.equal((await f.save('escolinha',{...free,status:'Inativo'},a.id)).status,200,'turma sem professor ainda pode ser alterada');
 assert.equal((await f.save('professores',{...ana,classIds:['nao-existe']},ana.id)).status,400);
});
test('turma antiga com o nome digitado é ligada ao professor de mesmo nome',async t=>{
 const f=await fixture(t),old=(await f.turma('Antiga',{teacher:'  carla   mendes '})).data;assert.equal(old.teacherId,'');
 const prof=(await f.save('professores',{name:'Carla Mendes'})).data;
 assert.equal((await f.save('professores',{...prof,name:'Carla M. Reis'},prof.id)).status,200);
 const linked=await f.get('escolinha',old.id);assert.deepEqual([linked.teacher,linked.teacherId],['Carla M. Reis',prof.id]);
 const off=(await f.save('professores',{name:'Davi',status:'Inativo'})).data;assert.equal((await f.turma('Nova',{teacherId:off.id})).status,400,'professor inativo não recebe turma nova');
});
