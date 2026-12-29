// Gestão de Aulas: chamada da turma, frequência por aluno, mensalidade automática, formulários de turma e aluno e contrato.
import {WEEK_DAYS,classDays,classSchedule,classSlots,enrollmentValue,lessonsOn} from '/modules.mjs';
import {formatarDocumento,mascararDocumento} from '/document.mjs';

const ph=n=>`<i class="ph-light ph-${n}" aria-hidden="true"></i>`;
const phone=v=>{const d=String(v||'').replace(/\D/g,'');return d.length===10||d.length===11?`(${d.slice(0,2)}) ${d.slice(2,-4)}-${d.slice(-4)}`:String(v||'');};
const MARKS=[['Presente','check','ok'],['Falta','x','bad'],['Justificada','note','warn']];
export const CONTRACT_FIELDS=[['aluno','Nome do aluno'],['cpf','CPF do aluno'],['nascimento','Nascimento'],['telefone','Celular'],['email','E-mail'],['endereco','Endereço'],['responsavel','Responsável'],['cpf_responsavel','CPF do responsável'],['telefone_responsavel','Celular do responsável'],['turma','Turma'],['professor','Professor'],['horario','Dias e horário'],['quadra','Quadra'],['esporte','Esporte'],['plano','Plano'],['mensalidade','Mensalidade'],['vencimento','Dia do vencimento'],['inicio','Início'],['arena','Nome da arena'],['documento_arena','CPF/CNPJ da arena'],['cidade','Cidade da arena'],['data','Data de hoje']];

export function createSchoolUI({api,esc,money,toast,refresh,state,get,all,today,displayDate,canEdit,dialog,askConfirm,rerender,go}){
 const student=reg=>get('clientes',reg?.customerId),nameOf=reg=>student(reg)?.name||'Aluno',byName=(a,b)=>nameOf(a).localeCompare(nameOf(b),'pt-BR');
 const valueOf=reg=>enrollmentValue(reg,{turma:get('escolinha',reg.classId),plan:get('planos-aulas',reg.planId)});
 const shift=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
 const long=date=>{const t=new Date(date+'T12:00:00Z').toLocaleDateString('pt-BR',{timeZone:'UTC',weekday:'long',day:'2-digit',month:'long'});return t[0].toUpperCase()+t.slice(1);};
 const seats=c=>{const n=all('matriculas').filter(x=>x.classId===c.id&&x.status!=='Inativo').length;return c.capacity?`${n} de ${c.capacity}`:String(n);};
 const marksOn=(classId,date)=>new Map(all('frequencias').filter(f=>f.date===date&&get('matriculas',f.registrationId)?.classId===classId).map(f=>[f.registrationId,f.status]));

 // ---------- Chamada ----------
 // Aulas do dia pela grade das turmas, mais as que já têm registro nesse dia (turma que mudou de horário depois).
 function lessonsOf(date){
  const list=lessonsOn({classes:all('escolinha'),lessons:all('aulas'),date}),seen=new Set(list.map(x=>x.classId));
  for(const row of all('aulas'))if(row.date===date&&!seen.has(row.classId)){const c=get('escolinha',row.classId);if(c){seen.add(c.id);list.push({classId:c.id,name:c.name,courtId:c.courtId,teacher:c.teacher||'',start:row.start,end:row.end,cancelled:row.status==='Cancelada',lesson:row});}}
  return list.sort((a,b)=>a.start.localeCompare(b.start));
 }
 function rollPage(){
  const date=state.rollDate||=today(),list=lessonsOf(date),open=list.find(x=>x.classId===state.rollClass)||(list.length===1?list[0]:null);
  const card=x=>{const marks=marksOn(x.classId,date),on=[...marks.values()].filter(v=>v==='Presente').length;
   const chip=x.cancelled?'<span class="ch-pill gray">Cancelada</span>':marks.size?`<span class="ch-pill ok">${on} de ${marks.size} presentes</span>`:date>today()?'<span class="ch-pill gray">Ainda não aconteceu</span>':'<span class="ch-pill warn">Chamada pendente</span>';
   return `<button type="button" class="sc-lesson${open?.classId===x.classId?' on':''}" data-roll-class="${esc(x.classId)}" aria-pressed="${open?.classId===x.classId}"><span class="sc-time">${esc(x.start)}<small>${esc(x.end)}</small></span><span class="sc-what"><b>${esc(x.name)}</b><small>${esc([x.teacher||'Sem professor',get('quadras',x.courtId)?.name].filter(Boolean).join(' · '))}</small></span>${chip}</button>`;};
  return `<section class="sc-roll"><div class="sc-days"><button type="button" class="legacy-button icon" data-roll-day="-1" aria-label="Dia anterior">«</button><input type="date" id="roll-date" aria-label="Dia da chamada" value="${esc(date)}"><button type="button" class="legacy-button icon" data-roll-day="1" aria-label="Próximo dia">»</button>${date===today()?'':'<button type="button" class="legacy-button" data-roll-day="0">Hoje</button>'}<strong>${esc(long(date))}</strong></div>
  ${list.length?`<div class="sc-lessons">${list.map(card).join('')}</div>${open?rollForm(open,date):'<p class="sc-hint">Escolha a turma para fazer a chamada.</p>'}`:`<div class="reference-empty"><div><strong>Nenhuma aula neste dia.</strong><br>As aulas aparecem aqui sozinhas, pelos dias de cada turma.</div></div>`}</section>`;
 }
 function rollForm(x,date){
  if(x.cancelled)return `<div class="sc-panel"><div class="notice">Aula cancelada${x.lesson?.notes?': '+esc(x.lesson.notes):'.'} A quadra está livre para reservas neste horário.</div>${canEdit()?'<div class="sc-foot"><button type="button" class="cx-btn" data-lesson-action="restore">Desfazer cancelamento</button></div>':''}</div>`;
  const marks=marksOn(x.classId,date),regs=all('matriculas').filter(r=>r.classId===x.classId&&(marks.has(r.id)||(r.status!=='Inativo'&&(r.date||'')<=date))).sort(byName),future=date>today();
  const cancel=canEdit()&&!marks.size?`<button type="button" class="cx-btn red" data-lesson-action="cancel">${ph('calendar-x')} Cancelar aula</button>`:'';
  if(future||!regs.length)return `<div class="sc-panel"><div class="notice">${future?'A chamada fica disponível no dia da aula.':'Nenhum aluno matriculado nesta turma. <a href="#escolinha/cadastrar?tab=matriculas">Matricular aluno</a>'}</div>${cancel?`<div class="sc-foot">${cancel}</div>`:''}</div>`;
  return `<form class="sc-panel" id="roll-form"><div class="sc-head"><h2>${esc(x.name)}</h2><span id="roll-count"></span>${canEdit()?'<button type="button" class="cx-btn" id="roll-all">Todos presentes</button>':''}</div>
  <div class="sc-students">${regs.map(r=>{const now=marks.get(r.id)||'Presente';return `<fieldset class="sc-student" ${canEdit()?'':'disabled'}><legend>${esc(nameOf(r))}</legend><div class="sc-marks">${MARKS.map(([v,ic,tone])=>`<label class="${tone}"><input type="radio" name="m-${esc(r.id)}" value="${v}" ${now===v?'checked':''}><span>${ph(ic)} ${v}</span></label>`).join('')}</div></fieldset>`;}).join('')}</div>
  <label class="sc-notes">Observações da aula<textarea name="notes" maxlength="1000" ${canEdit()?'':'disabled'}>${esc(x.lesson?.notes||'')}</textarea></label>
  ${canEdit()?`<div class="sc-foot">${cancel}<button type="submit" class="cx-btn go">${ph('check-circle')} ${marks.size?'Salvar alterações':'Salvar chamada'}</button></div>`:''}</form>`;
 }
 function bindRoll(){
  const move=date=>{state.rollDate=date;state.rollClass='';rerender();};
  document.querySelectorAll('[data-roll-day]').forEach(b=>b.onclick=()=>move(b.dataset.rollDay==='0'?today():shift(state.rollDate,Number(b.dataset.rollDay))));
  document.querySelector('#roll-date').onchange=e=>{if(e.target.value)move(e.target.value);};
  document.querySelectorAll('[data-roll-class]').forEach(b=>b.onclick=()=>{state.rollClass=b.dataset.rollClass;rerender();document.querySelector('.sc-panel')?.scrollIntoView({block:'nearest'});});
  const current=()=>state.rollClass||document.querySelector('.sc-lesson.on')?.dataset.rollClass;
  const form=document.querySelector('#roll-form'),count=()=>{const n=v=>form.querySelectorAll(`input[value="${v}"]:checked`).length;document.querySelector('#roll-count').textContent=[['Presente','presente'],['Falta','falta'],['Justificada','justificada']].map(([v,l])=>`${n(v)} ${l}${n(v)===1?'':'s'}`).join(' · ');};
  if(form){count();form.addEventListener('change',count);form.querySelector('#roll-all')?.addEventListener('click',()=>{form.querySelectorAll('input[value="Presente"]').forEach(x=>x.checked=true);count();});
   form.onsubmit=async e=>{e.preventDefault();const button=e.submitter;if(button)button.disabled=true;const marks=[...form.querySelectorAll('input[type=radio]:checked')].map(x=>({registrationId:x.name.slice(2),status:x.value}));
    try{await api('/school/roll',{method:'POST',body:{classId:current(),date:state.rollDate,notes:form.elements.notes.value,marks}});state.rollClass=current();await refresh();rerender();toast('Chamada salva.');}catch(error){toast(error.message,true);if(button)button.disabled=false;}};}
  document.querySelector('[data-lesson-action]')?.addEventListener('click',async e=>{const action=e.currentTarget.dataset.lessonAction,classId=current();
   if(action==='cancel'&&!await askConfirm({title:'Cancelar esta aula?',message:'A quadra fica livre para reservas neste horário. Os alunos não são avisados pelo sistema.',confirm:'Cancelar aula',danger:true}))return;
   try{await api('/school/lesson',{method:'POST',body:{classId,date:state.rollDate,action}});state.rollClass=classId;await refresh();rerender();toast(action==='cancel'?'Aula cancelada.':'Aula de volta na agenda.');}catch(error){toast(error.message,true);}});
 }
 const openLesson=(classId,date)=>{state.rollDate=date;state.rollClass=classId;go('escolinha/listar?tab=aulas');};

 // ---------- Frequência por aluno ----------
 function attendancePage(){
  const month=state.freqMonth||=today().slice(0,7),cls=state.freqClass||'',list=all('frequencias').filter(f=>f.date?.startsWith(month));
  const rows=all('matriculas').filter(r=>!cls||r.classId===cls).map(r=>{const own=list.filter(f=>f.registrationId===r.id),n=v=>own.filter(f=>f.status===v).length;return {r,present:n('Presente'),missed:n('Falta'),excused:n('Justificada'),last:own.map(f=>f.date).sort().at(-1)||''};}).filter(x=>x.r.status!=='Inativo'||x.last).sort((a,b)=>byName(a.r,b.r));
  return `<section class="sc-attendance"><div class="reference-filters charge-filters"><div class="reference-filter"><label for="freq-month">Mês:</label><input type="month" id="freq-month" value="${esc(month)}"></div><div class="reference-filter"><label for="freq-class">Turma:</label><select id="freq-class"><option value="">Todas</option>${all('escolinha').map(c=>`<option value="${esc(c.id)}" ${c.id===cls?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div></div>
  <div class="tablewrap"><table class="reference-table"><thead><tr><th>Aluno</th><th>Turma</th><th>Presenças</th><th>Faltas</th><th>Justificadas</th><th>Frequência</th><th>Última chamada</th></tr></thead><tbody>${rows.map(x=>{const base=x.present+x.missed,p=base?Math.round(x.present/base*100):null;return `<tr><td>${esc(nameOf(x.r))}</td><td>${esc(get('escolinha',x.r.classId)?.name||'-')}</td><td>${x.present}</td><td>${x.missed}</td><td>${x.excused}</td><td>${p==null?'-':`<span class="ch-pill ${p>=75?'ok':p>=50?'warn':'bad'}">${p}%</span>`}</td><td>${x.last?esc(displayDate(x.last)):'-'}</td></tr>`;}).join('')||'<tr><td class="empty" colspan="7">Nenhum aluno matriculado.</td></tr>'}</tbody></table></div><p class="sc-hint">Falta justificada não conta na porcentagem. Para corrigir uma presença, abra o dia na aba Chamada.</p></section>`;
 }
 function bindAttendance(){document.querySelector('#freq-month').onchange=e=>{if(/^\d{4}-\d{2}$/.test(e.target.value)){state.freqMonth=e.target.value;rerender();}};document.querySelector('#freq-class').onchange=e=>{state.freqClass=e.target.value;rerender();};}

 // ---------- Mensalidade automática ----------
 function billingBar(){const on=state.settings?.['aulas-mensalidades']?.auto!==false,admin=state.user?.role==='Administrador';
  return `<div class="sc-billing ${on?'on':''}">${ph(on?'arrows-clockwise':'pause-circle')}<span><b>${on?'Mensalidades geradas sozinhas':'Geração automática desligada'}</b><small>${on?'Cada aluno ativo ganha a cobrança 10 dias antes do vencimento, com o valor da matrícula.':'As mensalidades precisam ser cadastradas uma por uma.'}</small></span>${admin?`<button type="button" class="cx-btn" id="billing-toggle">${on?'Desligar':'Ligar'}</button>`:''}</div>`;}
 function bindBilling(){document.querySelector('#billing-toggle')?.addEventListener('click',async e=>{const on=state.settings?.['aulas-mensalidades']?.auto!==false;e.currentTarget.disabled=true;try{await api('/school/billing',{method:'POST',body:{auto:!on}});await refresh();rerender();toast(on?'Geração automática desligada.':'Geração automática ligada.');}catch(error){toast(error.message,true);rerender();}});}

 // ---------- Formulário da turma: horário diferente em algum dia ----------
 function timesHtml(row){const times=row.times&&typeof row.times==='object'&&!Array.isArray(row.times)?row.times:{},on=Object.keys(times).length>0;
  return `<div class="field field-times full"><label class="checkline"><input type="checkbox" id="class-times-on" ${on?'checked':''}> Algum dia tem horário diferente</label><div class="sc-times" data-times='${esc(JSON.stringify(times))}'></div></div>`;}
 function bindClassForm(host){
  const box=host.querySelector('.sc-times'),toggle=host.querySelector('#class-times-on');if(!box)return;let saved=JSON.parse(box.dataset.times||'{}');
  const read=()=>{for(const line of box.querySelectorAll('[data-time-day]'))saved[line.dataset.timeDay]={start:line.querySelector('[data-t=start]').value,end:line.querySelector('[data-t=end]').value};};
  const draw=()=>{read();const days=[...host.querySelectorAll('[name=days]:checked')].map(x=>x.value),start=host.querySelector('[name=start]').value,end=host.querySelector('[name=end]').value;box.hidden=!toggle.checked;
   box.innerHTML=toggle.checked?(days.length?days.map(day=>{const t=saved[day]||{start,end};return `<div class="sc-time-row" data-time-day="${esc(day)}"><b>${esc(day)}</b><input type="time" data-t="start" aria-label="Início em ${esc(day)}" value="${esc(t.start)}" required><span>às</span><input type="time" data-t="end" aria-label="Fim em ${esc(day)}" value="${esc(t.end)}" required></div>`;}).join(''):'<small>Escolha os dias da semana primeiro.</small>'):'';};
  toggle.onchange=draw;host.querySelectorAll('[name=days]').forEach(x=>x.addEventListener('change',draw));draw();
 }
 // Lido do formulário aberto (gravar e "+ Novo").
 function classTimes(form){const out={};if(form.querySelector('#class-times-on')?.checked)for(const line of form.querySelectorAll('[data-time-day]'))out[line.dataset.timeDay]={start:line.querySelector('[data-t=start]').value,end:line.querySelector('[data-t=end]').value};return out;}

 // ---------- Formulário do aluno ----------
 function bindStudentForm(host,row){
  const el=n=>host.querySelector(`[name=${n}]`),value=el('value'),hint=document.createElement('small');value.closest('.field').append(hint);
  const base=()=>Number(get('planos-aulas',el('planId').value)?.value)||Number(get('escolinha',el('classId').value)?.value)||0;
  if(!row.value)value.value=base()||'';
  const sync=()=>{const free=host.querySelector('[name=billing]:checked')?.value==='Isento';for(const n of ['planId','value','dueDay'])el(n).closest('.field').hidden=free;const b=base();hint.textContent=b?`${el('planId').value?'Plano':'Turma'}: ${money(b)}. Mude se combinou outro valor.`:'';};
  for(const n of ['planId','classId'])el(n).addEventListener('change',()=>{value.value=base()||'';sync();});host.querySelectorAll('[name=billing]').forEach(x=>x.addEventListener('change',sync));
  const minor=()=>{const birth=get('clientes',el('customerId').value)?.birth,limit=(Number(today().slice(0,4))-18)+today().slice(4),young=!!birth&&birth>limit;el('guardianName').required=young&&!row.id;const note=host.querySelector('#guardian-note');note.hidden=!young;};
  el('customerId').addEventListener('change',minor);minor();sync();
  const doc=el('guardianDocument');doc.maxLength=18;doc.value=formatarDocumento(doc.value);doc.addEventListener('input',()=>{doc.value=mascararDocumento(doc.value);});
 }

 // ---------- Contrato ----------
 function contractData(reg){
  const c=student(reg)||{},t=get('escolinha',reg.classId)||{},co=state.settings?.['meus-dados']||{},v=valueOf(reg);
  return {aluno:c.name,cpf:formatarDocumento(c.document||''),nascimento:c.birth?displayDate(c.birth):'',telefone:phone(c.phone),email:c.email,endereco:[[c.address,c.number].filter(Boolean).join(', '),c.district,[c.city,c.state].filter(Boolean).join(' - ')].filter(Boolean).join(', '),responsavel:reg.guardianName,cpf_responsavel:formatarDocumento(reg.guardianDocument||''),telefone_responsavel:phone(reg.guardianPhone),turma:t.name,professor:t.teacher,horario:classSchedule(t),quadra:get('quadras',t.courtId)?.name,esporte:t.sport,plano:get('planos-aulas',reg.planId)?.name,mensalidade:reg.billing==='Isento'?'Isento':money(v),vencimento:reg.billing==='Isento'?'':`dia ${reg.dueDay||10}`,inicio:displayDate(reg.date),arena:co.name,documento_arena:co.document,cidade:[co.city,co.state].filter(Boolean).join(' - '),data:displayDate(today())};
 }
 const BLANK='______________________';
 function contractHtml(model,reg){
  const d=contractData(reg),text=String(model.content||''),fill=esc(text).replace(/\{([a-z_]+)\}/g,(m,k)=>CONTRACT_FIELDS.some(([x])=>x===k)?`<b>${esc(d[k]||BLANK)}</b>`:m);
  const line=(label,v)=>v?`<div><small>${label}</small><b>${esc(v)}</b></div>`:'';
  return `<article class="ct-page"><header><h1>${esc(model.name)}</h1><p>${esc([d.arena,d.documento_arena,d.cidade].filter(Boolean).join(' · '))}</p></header>
  <section class="ct-data">${line('Aluno',d.aluno)}${line('CPF',d.cpf)}${line('Nascimento',d.nascimento)}${line('Celular',d.telefone)}${line('Endereço',d.endereco)}${line('Responsável',d.responsavel)}${line('CPF do responsável',d.cpf_responsavel)}${line('Celular do responsável',d.telefone_responsavel)}${line('Turma',d.turma)}${line('Dias e horário',d.horario)}${line('Professor',d.professor)}${line('Plano',d.plano)}${line('Mensalidade',d.mensalidade)}${line('Vencimento',d.vencimento)}${line('Início',d.inicio)}</section>
  <div class="ct-text">${fill}</div><p class="ct-place">${esc(d.cidade||BLANK)}, ${esc(new Date(today()+'T12:00:00Z').toLocaleDateString('pt-BR',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'}))}</p>
  <div class="ct-signs"><div>${esc(d.responsavel||d.aluno||'')}<small>${d.responsavel?'Responsável pelo aluno':'Aluno'}</small></div><div>${esc(d.arena||'')}<small>Arena</small></div></div></article>`;
 }
 function openContract(id){
  const reg=get('matriculas',id),models=all('contratos-aulas').filter(x=>x.status!=='Inativo');if(!reg)return;
  if(!models.length){toast('Cadastre um modelo na aba Contratos primeiro.',true);go('escolinha/cadastrar?tab=contratos-aulas');return;}
  let model=models[0];
  const draw=()=>{dialog.classList.add('contract-dialog');dialog.innerHTML=`<div class="dialog-header"><h2>Contrato de ${esc(nameOf(reg))}</h2><button type="button" class="icon" data-ct-close aria-label="Fechar">×</button></div>${models.length>1?`<label class="ct-pick">Modelo <select id="ct-model">${models.map(m=>`<option value="${esc(m.id)}" ${m.id===model.id?'selected':''}>${esc(m.name)}</option>`).join('')}</select></label>`:''}<div class="ct-preview">${contractHtml(model,reg)}</div><div class="cx-foot"><button type="button" class="cx-btn" data-ct-close>Fechar</button><button type="button" class="cx-btn pri" id="ct-print">${ph('printer')} Imprimir ou salvar em PDF</button></div>`;
   dialog.querySelectorAll('[data-ct-close]').forEach(b=>b.onclick=()=>dialog.close());dialog.querySelector('#ct-model')?.addEventListener('change',e=>{model=get('contratos-aulas',e.target.value);draw();});dialog.querySelector('#ct-print').onclick=()=>printContract(contractHtml(model,reg));};
  draw();dialog.addEventListener('close',()=>dialog.classList.remove('contract-dialog'),{once:true});if(!dialog.open)dialog.showModal();
 }
 function printContract(html){
  document.querySelector('.contract-sheet')?.remove();const sheet=document.createElement('div');sheet.className='contract-sheet';sheet.innerHTML=html;document.body.append(sheet);document.body.classList.add('printing-contract');
  const done=()=>{document.body.classList.remove('printing-contract');sheet.remove();removeEventListener('afterprint',done);};addEventListener('afterprint',done);window.print();
 }
 // Modelo de contrato: botões que colocam os dados do aluno no texto.
 function bindContractForm(host){const area=host.querySelector('[name=content]');if(!area)return;const box=document.createElement('div');box.className='ct-fields';box.innerHTML=`<small>Clique para colocar no texto. Na impressão, cada campo vira o dado do aluno.</small><div>${CONTRACT_FIELDS.map(([k,l])=>`<button type="button" data-ct-field="${k}">${esc(l)}</button>`).join('')}</div>`;area.after(box);
  box.querySelectorAll('[data-ct-field]').forEach(b=>b.onclick=()=>{const at=area.selectionStart??area.value.length;area.setRangeText(`{${b.dataset.ctField}}`,at,area.selectionEnd??at,'end');area.focus();});}

 const views={aulas:[rollPage,bindRoll],frequencias:[attendancePage,bindAttendance]};
 return {views,openLesson,billingBar,bindBilling,seats,valueOf,timesHtml,classTimes,openContract,bindForm(host,key,row){if(key==='escolinha')bindClassForm(host);if(key==='matriculas')bindStudentForm(host,row);if(key==='contratos-aulas')bindContractForm(host);}};
}
