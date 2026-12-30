// Mesas › Gerar várias: escolhe o nome e a numeração, mostra o que será criado e grava de uma vez.
import {planTables} from '/catalog.mjs';

export function createTablesUI({api,esc,toast,refresh,go,pageHeader,canEdit,all}){
 const many=n=>`${n} ${n===1?'mesa':'mesas'}`;
 const page=()=>pageHeader('mesas-lanchonete','Gerar mesas')+(canEdit()?`<section class="import-wizard"><div class="iw-step"><span class="iw-num"><i class="fas fa-chair" aria-hidden="true"></i></span><form id="tb-form"><h2>Crie várias mesas de uma vez</h2><p>As que já existem não são repetidas.</p>
<div class="tb-form"><label>Nome<input name="prefix" maxlength="40" value="Mesa" autocomplete="off"></label><label>Do número<input name="from" type="number" inputmode="numeric" min="1" max="9999" value="1" required></label><label>Até o número<input name="to" type="number" inputmode="numeric" min="1" max="9999" value="20" required></label></div>
<label class="checkline iw-update"><input type="checkbox" name="zeros"> Usar zero à esquerda (Mesa 01, Mesa 02)</label>
<div id="tb-plan" aria-live="polite"></div><div class="error" id="tb-error" role="alert" hidden></div>
<div class="iw-row"><button type="submit" class="legacy-button" id="tb-go"></button></div>
<p class="iw-note" style="margin-top:14px">Comandas não precisam de cadastro: no PDV, escolha Comanda e digite o número ou o nome da pessoa.</p></form></div></section>`:'<div class="notice">Sua permissão permite apenas consulta.</div>');
 return{page,bind(){
  const form=document.querySelector('#tb-form');if(!form)return;
  const button=form.querySelector('#tb-go'),box=form.querySelector('#tb-plan'),error=form.querySelector('#tb-error');
  const input=()=>({prefix:form.prefix.value,from:Number(form.from.value),to:Number(form.to.value),zeros:form.zeros.checked});
  const fail=message=>{error.textContent=message;error.hidden=!message;};
  function draw(){
   try{
    const plan=planTables(input(),all('mesas-lanchonete').map(x=>x.name)),fresh=plan.filter(x=>!x.exists).length;fail('');
    box.innerHTML=`<div class="tb-list">${plan.map(x=>`<span class="${x.exists?'has':''}"${x.exists?' title="Já existe"':''}>${esc(x.name)}</span>`).join('')}</div>${plan.length>fresh?`<p class="iw-note">${many(plan.length-fresh)} já ${plan.length-fresh===1?'existe e não será repetida':'existem e não serão repetidas'}.</p>`:''}`;
    button.disabled=!fresh;button.innerHTML=fresh?`<i class="fas fa-check" aria-hidden="true"></i>&nbsp;Criar ${many(fresh)}`:'Todas já existem';
   }catch(e){box.innerHTML='';fail(e.message);button.disabled=true;button.textContent='Criar mesas';}
  }
  form.oninput=draw;draw();
  form.onsubmit=async e=>{
   e.preventDefault();button.disabled=true;
   try{const r=await api('/pdv/tables',{method:'POST',body:input()});await refresh();toast(`${many(r.created.length)} ${r.created.length===1?'criada':'criadas'}.`);go('mesas-lanchonete/listar');}
   catch(e){fail(e.message);button.disabled=false;}
  };
 }};
}
