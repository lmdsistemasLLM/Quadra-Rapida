// Botão de interrogação: começa pelo tutorial visual (help-tour.mjs). Este painel é a versão em texto: fica ao lado da tela, para a pessoa seguir
// os passos sem fechar, e troca sozinho quando ela muda de página.
import {createTour} from '/help-tour.mjs';
import {HELP,helpFor,helpHref} from '/help-content.mjs';

export function createHelpUI({state,esc,icon,allowed,canEdit}){
 let panel,current;const tour=createTour({state,esc,icon,canEdit,openText:()=>open(),onEnd:()=>document.querySelector('#help')?.focus()});
 const rich=v=>esc(v).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>');
 function draw(){
  const h=helpFor(state);if(h===current)return;current=h;
  const links=h.links.filter(k=>allowed(k.split(/[/?]/)[0]));
  panel.innerHTML=`<header><span class="hp-icon">${icon('fas fa-circle-question')}</span><div><small>Como usar</small><h2 id="hp-title" tabindex="-1">${esc(h.title)}</h2></div><button type="button" class="hp-close" aria-label="Fechar ajuda">${icon('fas fa-xmark')}</button></header>
<div class="hp-body"><button type="button" class="hp-tour">${icon('fas fa-arrow-pointer')} Mostrar na tela</button><p class="hp-what">${rich(h.what)}</p><h3>Passo a passo</h3><ol>${h.steps.map(x=>`<li><span>${rich(x)}</span></li>`).join('')}</ol>
${h.tips.length?`<h3>Dicas</h3><ul class="hp-tips">${h.tips.map(x=>`<li>${rich(x)}</li>`).join('')}</ul>`:''}
${links.length?`<h3>Veja também</h3><nav class="hp-links" aria-label="Páginas relacionadas">${links.map(k=>`<a href="${esc(helpHref(k))}">${esc(HELP[k].title)}</a>`).join('')}</nav>`:''}</div>`;
  panel.querySelector('.hp-close').onclick=close;panel.querySelector('.hp-tour').onclick=()=>{close();tour.start();};panel.querySelector('.hp-body').scrollTop=0;
 }
 function close(){if(!panel||panel.hidden)return;panel.hidden=true;document.querySelector('#help')?.setAttribute('aria-expanded','false');document.querySelector('#help')?.focus();}
 function open(){
  if(!panel){
   panel=document.createElement('aside');panel.id='help-panel';panel.setAttribute('aria-labelledby','hp-title');panel.hidden=true;document.body.append(panel);
   document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]'))close();});
  }
  draw();panel.hidden=false;document.querySelector('#help')?.setAttribute('aria-expanded','true');panel.querySelector('#hp-title').focus();
 }
 return{toggle(){panel&&!panel.hidden?close():tour.start();},sync(){if(panel&&!panel.hidden){if(state.user){draw();document.querySelector('#help')?.setAttribute('aria-expanded','true');}else close();}}};
}
