// Tutorial visual: percorre os passos da página destacando os botões e campos na própria tela.
// Só mostra: enquanto ele está aberto nada é clicado nem gravado. Textos em help-content.mjs, alvos em TOUR.
import {helpFor,helpKey} from '/help-content.mjs';
import {TOUR} from '/help-targets.mjs';

const visible=n=>{if(!n)return false;const r=n.getBoundingClientRect();return r.width>1&&r.height>1&&getComputedStyle(n).visibility!=='hidden';};
const norm=v=>String(v||'').replace(/\s+/g,' ').trim().toLocaleLowerCase('pt-BR');
const CLICKABLE='button,a,label,summary,[role=tab],h1,h2,h3,h4,legend,th,b,small,span';
export function byText(text){
 const want=norm(text),list=[...document.querySelectorAll('#view :is('+CLICKABLE+')')].filter(visible);
 const rank=n=>n.matches('button,a,[role=tab],summary')?0:n.matches('label')?1:2,pick=ok=>list.filter(ok).sort((a,b)=>rank(a)-rank(b))[0];
 return pick(n=>norm(n.textContent)===want)||pick(n=>norm(n.textContent).startsWith(want)&&norm(n.textContent).length<want.length+25);
}
// Alvo: seletor CSS, "texto visível" entre aspas, :campo (nome do campo) ou @campo (o quadro onde ele está). " + " junta vários.
export function findTargets(spec){
 return String(spec||'').split(' + ').flatMap(s=>{
  s=s.trim();if(!s)return [];
  if(s[0]==='"')return [byText(s.slice(1,-1))];
  if(/^:[a-zA-Z_]+[0-9-]*$/.test(s)){const n=document.querySelector(`#view [name="${s.slice(1)}"]`);return [n?.closest('.field')||n?.closest('label')||n];}
  if(/^@[a-zA-Z_]+$/.test(s))return [document.querySelector(`#view [name="${s.slice(1)}"]`)?.closest('section,.cv-card,.finance-card,form')];
  // Vírgula é ordem de preferência: usa o primeiro que estiver na tela.
  return [s.split(', ').map(x=>[...document.querySelectorAll(x)].find(visible)).find(Boolean)];
 }).filter(visible);
}
// Quadros do tutorial: cada passo vira um ou mais quadros {text,step,loc,spec}. loc = tela da página ('' = lista).
export function tourFrames(state,{canEdit=true}={}){
 const h=helpFor(state),key=helpKey(state),targets=TOUR[key]||[],here=['cadastrar','editar'].includes(state.view)?state.view:'';let loc='';
 const frames=h.steps.flatMap((text,i)=>[].concat(targets[i]??null).map(raw=>{
  const [,where,spec]=String(raw??'').match(/^(?:([a-z/-]*)>>)?(.*)$/s);if(where!==undefined)loc=where;
  const frame={text,step:i+1,loc,spec};if(raw==null&&/\*\*(Cadastrar|Nova Agenda)\*\*/.test(text))loc='cadastrar';return frame;
 }));
 // Quem já está preenchendo um cadastro não sai dele, para não perder o que digitou.
 return{key,h,frames:here?frames.filter(f=>f.loc==='cadastrar').map(f=>({...f,loc:null})):frames.filter(f=>canEdit||!f.loc)};
}
export const frameTargets=f=>f.spec==='-'?[]:f.spec?findTargets(f.spec):(f.text.match(/\*\*(.+?)\*\*/g)||[]).map(x=>byText(x.slice(2,-2))).filter(Boolean).slice(0,1);

export function createTour({state,esc,icon,canEdit,openText,onEnd}){
 let box,list=[],at=0,home='',els=[],raf=0,moving=0,running=false;
 const rich=v=>esc(v).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>');
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const calm=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
 function start(){
  const {h,frames}=tourFrames(state,{canEdit:canEdit()});home=location.hash||'#dashboard';
  list=[{kind:'intro',title:h.title,text:h.what,loc:null},...frames,...(h.tips.length?[{kind:'tips',title:'Dicas',tips:h.tips,loc:null}]:[])];
  if(!box){
   box=document.createElement('dialog');box.id='help-tour';box.setAttribute('aria-labelledby','ht-text');
   box.innerHTML=`<svg class="ht-hole" aria-hidden="true"><path class="ht-dim" fill-rule="evenodd"></path><path class="ht-ring"></path></svg><span class="ht-hand" aria-hidden="true">${icon('fas fa-arrow-pointer')}</span><section class="ht-card"></section>`;
   document.body.append(box);
   box.addEventListener('cancel',e=>{e.preventDefault();end();});
   box.addEventListener('keydown',e=>{if(e.key==='ArrowRight')go(1);if(e.key==='ArrowLeft')go(-1);});
   box.addEventListener('click',e=>{const act=e.target.closest('[data-ht]')?.dataset.ht;if(act==='next')go(1);if(act==='back')go(-1);if(act==='end')end();if(act==='text'){end();openText();}});
  }
  at=0;running=true;box.showModal();void show();cancelAnimationFrame(raf);follow();
 }
 function end(){if(!running)return;running=false;cancelAnimationFrame(raf);box.close();if(location.hash!==home)location.hash=home;onEnd?.();}
 function go(step){const next=at+step;if(next<0)return;if(next>=list.length)return end();at=next;void show();}
 const address=loc=>{const base=home.slice(1).split('?')[0].split('/')[0],tab=home.match(/tab=([a-z-]+)/)?.[1]||state.tab;return loc==null||loc===''?home:'#'+(loc.includes('/')||loc.startsWith('cobrancas-')?loc:`${base}/${loc}${tab?'?tab='+tab:''}`);};
 async function show(){
  const f=list[at],turn=++moving,url=address(f.loc);
  if(location.hash!==url){location.hash=url;await wait(60);}
  if(turn!==moving||!running)return;
  let found=[];
  // Páginas que carregam do servidor demoram um pouco para aparecer.
  if(!f.kind&&f.spec!=='-')for(let i=0;i<12;i++){found=frameTargets(f);if(found.length||turn!==moving)break;await wait(100);}
  if(turn!==moving||!running)return;
  els=found;
  if(els.length){const r=union();const tall=r.height>innerHeight/2;if(r.top<80||r.bottom>innerHeight-220||r.left<0||r.right>innerWidth)els[0].scrollIntoView({block:tall?'start':'center',inline:'center',behavior:'instant'});if(tall&&els[0].getBoundingClientRect().top<80)scrollBy({top:-90,behavior:'instant'});}
  const last=at===list.length-1,steps=list.filter(x=>!x.kind).at(-1)?.step||0;
  const card=box.querySelector('.ht-card');
  card.innerHTML=`<header><small>${f.kind==='intro'?'Como usar':f.kind==='tips'?'Para terminar':`Passo ${f.step} de ${steps}`}</small><button type="button" data-ht="end" aria-label="Fechar tutorial">${icon('fas fa-xmark')}</button></header>
${f.title?`<h2>${esc(f.title)}</h2>`:''}<div id="ht-text" aria-live="polite">${f.tips?`<ul>${f.tips.map(x=>`<li>${rich(x)}</li>`).join('')}</ul>`:`<p>${rich(f.text)}</p>`}</div>
<div class="ht-bar" aria-hidden="true"><i style="width:${Math.round((at+1)/list.length*100)}%"></i></div>
<footer><button type="button" class="ht-link" data-ht="text">Ver em texto</button><span>${at?'<button type="button" class="ht-back" data-ht="back">Voltar</button>':''}<button type="button" class="ht-next" data-ht="next">${f.kind==='intro'?'Começar':last?'Concluir':'Próximo'}</button></span></footer>`;
  card.querySelector('.ht-next').focus({preventScroll:true});box.dataset.frame=String(at);box.dataset.found=String(els.length);
  const hand=box.querySelector('.ht-hand');hand.classList.remove('tap');void hand.offsetWidth;if(els.length&&!calm())hand.classList.add('tap');
  place();
 }
 function union(){const rs=els.filter(x=>x.isConnected).map(x=>x.getBoundingClientRect());if(!rs.length)return null;const left=Math.min(...rs.map(r=>r.left)),top=Math.min(...rs.map(r=>r.top)),right=Math.max(...rs.map(r=>r.right)),bottom=Math.max(...rs.map(r=>r.bottom));return{left,top,right,bottom,width:right-left,height:bottom-top};}
 // Um recorte por campo: o que está no meio e não faz parte do passo continua escuro.
 function drawHoles(W,H){
  const rects=els.filter(x=>x.isConnected).map(x=>x.getBoundingClientRect()).map(r=>{const x=Math.max(4,r.left-6),y=Math.max(4,r.top-6);return{x,y,w:Math.min(W-4,r.right+6)-x,h:Math.min(H-4,r.bottom+6)-y};}).filter(r=>r.w>0&&r.h>0);
  const path=rects.map(({x,y,w,h})=>{const k=Math.min(12,w/2,h/2);return `M${x+k} ${y}h${w-2*k}a${k} ${k} 0 0 1 ${k} ${k}v${h-2*k}a${k} ${k} 0 0 1 ${-k} ${k}h${2*k-w}a${k} ${k} 0 0 1 ${-k} ${-k}v${2*k-h}a${k} ${k} 0 0 1 ${k} ${-k}z`;}).join('');
  const dim=`M0 0H${W}V${H}H0z${path}`,node=box.querySelector('.ht-dim');if(node.getAttribute('d')===dim)return;node.setAttribute('d',dim);box.querySelector('.ht-ring').setAttribute('d',path);
 }
 function place(){
  const hand=box.querySelector('.ht-hand'),card=box.querySelector('.ht-card'),W=innerWidth,H=innerHeight,r=union(),w=card.offsetWidth,h=card.offsetHeight,gap=16;
  hand.hidden=!r;drawHoles(W,H);
  if(!r){Object.assign(card.style,{left:(W-w)/2+'px',top:Math.max(12,(H-h)/2)+'px'});return;}
  const l=Math.max(4,r.left-8),t=Math.max(4,r.top-8),rr=Math.min(W-4,r.right+8),b=Math.min(H-4,r.bottom+8);
  const f=els.find(x=>x.isConnected).getBoundingClientRect();
  Object.assign(hand.style,{left:Math.min(W-30,f.left+Math.min(f.width/2,140))+'px',top:Math.min(H-30,Math.max(8,f.top)+Math.min(f.height/2,40))+'px'});
  const clampX=x=>Math.min(Math.max(12,x),W-w-12);let x,y;
  if(b+gap+h<=H-8){y=b+gap;x=clampX(l);}
  else if(t-gap-h>=8){y=t-gap-h;x=clampX(l);}
  else if(rr+gap+w<=W-8){x=rr+gap;y=Math.min(Math.max(12,t),H-h-12);}
  else if(l-gap-w>=8){x=l-gap-w;y=Math.min(Math.max(12,t),H-h-12);}
  else{x=clampX(W-w-12);y=(t+b)/2>H/2?12:H-h-12;}
  Object.assign(card.style,{left:x+'px',top:y+'px'});
 }
 // A tela pode rolar, redimensionar ou ser redesenhada: o destaque acompanha.
 function follow(){if(!running)return;if(els.length&&!els.some(x=>x.isConnected)&&!list[at].kind)els=frameTargets(list[at]);place();raf=requestAnimationFrame(follow);}
 return{start,end,get running(){return running;}};
}
