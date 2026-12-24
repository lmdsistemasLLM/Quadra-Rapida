// Configuração › Domínio próprio: digitar o domínio, copiar o registro do DNS e acompanhar até ficar no ar.
import {askConfirm} from '/confirm-dialog.mjs';

const CHIP={aguardando:['warn','Aguardando propagação'],ativando:['warn','Ativando o HTTPS'],ativo:['ok','Ativo'],corrigir:['bad','Precisa corrigir']};
const when=v=>new Date(v).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).replace(', ',' às ');

function steps(d){
 const dns=d.status==='corrigir'?['bad',d.problem==='ausente'?'Registro não encontrado':'Aponta para outro lugar']:d.status==='aguardando'?['now',d.checkedAt?'Ainda não encontrado':'Aguardando']:['ok','Encontrado'];
 const https=d.status==='ativo'?['ok','Ativado']:d.status==='ativando'?['now','Ativando']:['','Automático'];
 const live=d.status==='ativo'?['ok',d.activeAt?'Desde '+when(d.activeAt):'No ar']:['','Automático'];
 return `<ol class="dm-steps">${[['Registro no DNS',dns],['HTTPS (cadeado)',https],['Página no ar',live]].map(([title,[state,text]])=>`<li class="${state}"><b>${title}</b>${text}</li>`).join('')}</ol>`;
}

export async function renderDomain(route,view,{api,esc,toast,pageHeader,state}){
 const admin=state.user?.role==='Administrador';
 if(!admin){view.innerHTML=pageHeader(route,'Domínio próprio')+'<section class="pr-page"><div class="pr-card"><p style="margin:0">Só o administrador da arena pode configurar o domínio.</p></div></section>';return;}
 const copy=value=>`<button type="button" class="pr-link" data-copy="${esc(value)}">Copiar</button>`;
 const line=(label,value,{copyable=true,wrong=false}={})=>`<div><span>${label}</span><code class="${wrong?'wrong':''}">${esc(value)}</code>${copyable?copy(value):'<i></i>'}</div>`;
 const record=r=>`<div class="dm-record">${line('Tipo',r.type,{copyable:false})}${line('Nome',r.name)}${line('Valor ou destino',r.value)}</div>`;
 const current=location.origin+'/reservar/'+location.pathname.split('/')[2];

 const help=d=>`<details class="dm-help"><summary>Onde crio esse registro?</summary>
  <p>No site onde o DNS do domínio é administrado. Costuma ser onde você comprou o domínio ou onde está o seu site.</p>
  <ul><li><b>Registro.br:</b> abra o domínio, entre em DNS e depois em Configurar zona DNS (ou Editar zona). Se aparecerem servidores de outra empresa, crie o registro nessa empresa.</li>
  <li><b>Hostinger, GoDaddy, Locaweb e outros:</b> procure por Zona DNS, Editor de DNS ou Gerenciar DNS.</li>
  <li><b>Cloudflare:</b> crie em DNS › Registros e deixe a nuvem cinza (Somente DNS).</li></ul>
  ${d.apex?`<p>O nome <b>@</b> significa o próprio domínio. Alguns sites pedem para deixar esse campo vazio. Para o <b>www</b> também funcionar, crie um registro CNAME com o nome <b>www</b> e o destino <b>${esc(d.target)}</b>.</p>`:''}</details>`;
 const footer=d=>`<div class="dm-foot"><div class="pr-actions"><button type="button" class="legacy-button" id="dm-check">Verificar agora</button><button type="button" class="pr-link danger" id="dm-remove">Remover domínio</button></div>${d.checkedAt?`<small>Última verificação: ${when(d.checkedAt)}</small>`:''}</div>`;
 const recordsCard=(d,title,text)=>`<div class="pr-card"><h2>${title}</h2><p>${text}</p>${d.records.length?d.records.map(record).join(''):'<p class="pr-error">Não conseguimos consultar o destino agora. Atualize a página em alguns minutos.</p>'}<p class="pr-muted">Costuma levar de minutos a algumas horas. Pode fechar esta página: o aviso chega nas Notificações quando o domínio estiver no ar.</p>${help(d)}${footer(d)}</div>`;

 function body(d){
  if(!d.ready&&!d.domain)return '<div class="pr-card"><h2>Ainda não disponível</h2><p style="margin:0">O endereço da plataforma ainda está sendo definido. Assim que ele estiver pronto, você poderá ligar o seu domínio aqui.</p></div>';
  if(!d.domain)return `<form class="pr-card" id="dm-form"><h2>Use o endereço da sua arena</h2><p>Seus jogadores reservam em um endereço seu. O endereço atual continua funcionando.</p>
   <div class="dm-field"><label for="dm-domain">Seu domínio</label><input id="dm-domain" name="domain" required maxlength="253" autocomplete="off" autocapitalize="none" spellcheck="false" inputmode="url" placeholder="reservas.suaarena.com.br"><small>Você já precisa ter o domínio registrado. Se ele já tem um site, use um começo diferente, como <b>reservas.</b>, para o site continuar no ar.</small></div>
   <div class="pr-actions"><button class="legacy-button">Continuar</button></div></form>
   <div class="pr-card"><h2>Endereço atual</h2><p class="dm-url">${esc(current)}</p></div>`;
  const [tone,label]=CHIP[d.status],head=`<div class="pr-card"><div class="dm-top"><p class="dm-host">${esc(d.domain)}</p><span class="pr-chip ${tone}">${label}</span></div>${steps(d)}`;
  if(d.status==='ativo')return head+`<div class="dm-foot"><div class="pr-actions"><a class="legacy-button" href="https://${esc(d.domain)}" target="_blank" rel="noopener noreferrer">Abrir página</a><button type="button" class="legacy-button ghost" data-copy="https://${esc(d.domain)}">Copiar endereço</button></div><button type="button" class="pr-link danger" id="dm-remove">Remover domínio</button></div></div>
   <div class="pr-card"><h2>O que usa este endereço</h2><p>Página de reservas, e-mails para os jogadores, convites para dividir o valor e volta do pagamento.</p><p class="pr-muted" style="margin:0">O endereço antigo também abre a página. Não apague o registro no DNS, senão o domínio para de funcionar.</p></div>`;
  if(d.status==='ativando')return head+`</div><div class="pr-card"><h2>O registro está certo</h2><p>Agora o sistema está ativando o HTTPS, o cadeado de site seguro. Costuma levar poucos minutos e não é preciso fazer nada.</p><p class="pr-muted">Se passar de uma hora, fale com o suporte da Quadra Rápida.</p>${footer(d)}</div>`;
  if(d.status==='corrigir'&&d.problem==='ipv6')return head+`</div><div class="pr-card"><h2>Falta apagar um registro antigo</h2><p>Existe um registro do tipo <b>AAAA</b> com este mesmo nome, que leva parte das visitas para outro lugar. Apague só ele e clique em Verificar agora.</p><div class="dm-record">${line('Apagar',d.found,{copyable:false,wrong:true})}</div>${footer(d)}</div>`;
  if(d.status==='corrigir'&&d.problem==='destino')return head+`</div><div class="pr-card"><h2>O registro existe, mas o destino está diferente</h2><p>Edite o registro <b>${esc(d.records[0]?.name||'')}</b>. Ele precisa ser do tipo <b>${esc(d.records[0]?.type||'')}</b> e ter o destino abaixo. Depois clique em Verificar agora.</p><div class="dm-record">${line('Está assim',d.found,{copyable:false,wrong:true})}${d.records.map(r=>line('Precisa ficar assim',r.value)).join('')}</div><p class="pr-muted">Acabou de corrigir? A mudança pode levar algumas horas para aparecer.</p>${help(d)}${footer(d)}</div>`;
  if(d.status==='corrigir')return head+'</div>'+recordsCard(d,'O registro sumiu do DNS','O domínio já funcionou, mas o registro abaixo não foi mais encontrado. Crie de novo onde você cuida do domínio.');
  return head+'</div>'+recordsCard(d,'Crie este registro onde você cuida do domínio',d.apex?'Não troque os name servers. Se o domínio já tem um site neste endereço, ele deixa de abrir quando você trocar o registro A. O e-mail continua como está.':'Não troque os name servers nem apague outros registros. Seu e-mail e seu site continuam como estão.');
 }

 function paint(d){
  view.innerHTML=pageHeader(route,'Domínio próprio')+`<section class="pr-page dm-page">${body(d)}</section>`;
  const run=(button,task)=>async()=>{button.disabled=true;try{await task();}catch(error){toast(error.message,true);}finally{button.disabled=false;}};
  const form=view.querySelector('#dm-form');if(form)form.onsubmit=e=>{e.preventDefault();void run(e.submitter||form.querySelector('button'),async()=>paint(await api('/domain',{method:'PUT',body:{domain:form.elements.domain.value}})))();};
  const check=view.querySelector('#dm-check');if(check)check.onclick=run(check,async()=>{check.textContent='Verificando…';let next;try{next=await api('/domain/check',{method:'POST',body:{}});}catch(error){check.textContent='Verificar agora';throw error;}paint(next);toast({ativo:'Domínio no ar!',ativando:'Registro encontrado. O HTTPS está sendo ativado.',corrigir:'O registro ainda precisa de ajuste.'}[next.status]||'O registro ainda não apareceu. O sistema continua verificando sozinho.');});
  const remove=view.querySelector('#dm-remove');if(remove)remove.onclick=run(remove,async()=>{if(!await askConfirm({title:'Remover domínio',message:`${d.domain} deixa de abrir a sua página de reservas.\nOs links voltam a usar o endereço da Quadra Rápida.`,confirm:'Remover',danger:true}))return;paint(await api('/domain',{method:'DELETE'}));toast('Domínio removido.');});
  view.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.copy);toast('Copiado.');}catch{toast('Não foi possível copiar. Selecione o texto e copie.',true);}});
 }
 paint(await api('/domain'));
}
