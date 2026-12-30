// PDV da lanchonete em tela cheia: balcão, comanda, mesa ou viagem; produtos montáveis; tela "Caixa livre".
// Grava pedidos comuns (pedidos-lanchonete). O servidor recalcula preço, estoque, taxa, desconto e caixa.
import {receiptDoc,orderLabel,orderBanner} from '/print-doc.mjs';
import {groupRepeats,productGroup,removalLabel,priceLine,orderSubtotal,lineLabel,optionsLabel,PDV_DEFAULTS,ORDER_TYPES,PAYMENTS,tableOrder} from '/catalog.mjs';

const MODE_ICON={'Balcão':'fas fa-cash-register','Comanda':'fas fa-receipt','Mesa':'fas fa-chair','Viagem':'fas fa-bag-shopping'};
const PAY_ICON={'Dinheiro':'fas fa-money-bill-wave','Pix':'fas fa-qrcode','Cartão de débito':'far fa-credit-card','Cartão de crédito':'fas fa-credit-card'};
const round=n=>Math.round((Number(n)||0)*100)/100;
const num=v=>{const n=Number(String(v??'').replace(/\s/g,'').replace(/\.(?=\d{3}(\D|$))/g,'').replace(',','.'));return Number.isFinite(n)?n:0;};
const key=()=>globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2)+Date.now().toString(36);

export function createPdv({api,apiBase,esc,money,state,all,get,toast,refresh,go,canEdit,icon,dialog,shrinkImage,openCash,openHelp,printUI}){
 const cfg=()=>({...PDV_DEFAULTS,...(state.settings?.['pdv-config']||{})});
 const isAdmin=()=>state.user?.role==='Administrador';
 const group=id=>{const g=get('grupos-complementos',id);return g&&g.status!=='Inativo'?g:null;};
 const products=()=>all('produtos-lanchonete').filter(p=>p.status!=='Inativo').sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt-BR'));
 const openOrders=()=>all('pedidos-lanchonete').filter(x=>x.status==='Aberto');
 const initials=name=>String(name||'?').split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase();
 const needsBuilder=p=>p.kind&&p.kind!=='Simples'&&((p.variants||[]).filter(v=>v.active!==false).length>1||(p.groups||[]).length>0);
 const tracksStock=p=>p.stockControl!=='Não'&&!cfg().allowNegativeStock;
 let covers={},coversLoaded=false,idleTimer=0,clockTimer=0,s=fresh();

 function fresh(){const c=cfg();return{mode:c.mode,comanda:'',tableId:'',person:'',who:'',customerId:'',cart:[],openId:'',category:'',search:'',pay:'Dinheiro',disc:null,feeOn:['Comanda','Mesa'].includes(c.mode),given:'',add:null};}
 const open=()=>s.openId?get('pedidos-lanchonete',s.openId):null;
 const locked=()=>open()?.items||[];
 function totals(){
  const subtotal=orderSubtotal([...locked(),...s.cart.map(x=>({unitPrice:x.view.unitPrice,quantity:x.quantity}))]);
  const fee=s.feeOn&&['Comanda','Mesa'].includes(s.mode)?round(subtotal*cfg().serviceFee/100):0;
  const surcharge=s.add?(s.add.kind==='%'?round(subtotal*s.add.value/100):round(s.add.value)):0;
  let discount=s.disc?(s.disc.kind==='%'?round(subtotal*s.disc.value/100):round(s.disc.value)):0;discount=Math.min(discount,subtotal+fee+surcharge);
  return{subtotal,fee,surcharge,discount,total:round(subtotal+fee+surcharge-discount)};
 }
 const count=()=>s.cart.reduce((n,x)=>n+x.quantity,0)+locked().reduce((n,x)=>n+x.quantity,0);
 const inCart=id=>s.cart.filter(x=>x.productId===id).reduce((n,x)=>n+x.quantity,0);
 function bestSellers(){
  const since=new Date(Date.now()-30*864e5).toISOString().slice(0,10),score={};
  for(const o of all('pedidos-lanchonete'))if(o.status!=='Cancelado'&&String(o.date||'')>=since)for(const i of o.items||[])score[i.productId]=(score[i.productId]||0)+i.quantity;
  return Object.entries(score).sort((a,b)=>b[1]-a[1]).slice(0,10).map(([id])=>id);
 }
 const targetLabel=()=>s.mode==='Comanda'?(s.comanda?`Comanda ${s.comanda}`:'Escolher comanda'):s.mode==='Mesa'?(get('mesas-lanchonete',s.tableId)?.name||'Escolher mesa'):s.mode;
 const orderLabel=o=>(o.orderType==='Comanda'?`Comanda ${o.comanda}`:o.tableId?get('mesas-lanchonete',o.tableId)?.name||'Mesa':o.orderType||'Balcão')+(o.person?' · '+o.person:'');
 const sameName=(a,b)=>String(a||'').toLocaleLowerCase('pt-BR')===String(b||'').toLocaleLowerCase('pt-BR');

 // ---------- carrinho ----------
 function addLine(p,line){
  let view;try{view=priceLine(p,line,group);}catch(e){toast(e.message,true);return false;}
  const same=s.cart.find(x=>x.productId===p.id&&x.variantId===(line.variantId||'')&&JSON.stringify(x.options)===JSON.stringify(line.options||[])&&x.note===(line.note||'')&&(x.person||'')===s.who);
  const qty=(same?.quantity||0)+line.quantity;
  if(tracksStock(p)&&inCart(p.id)+line.quantity>Number(p.stock||0)){toast(`Estoque insuficiente de ${p.name} (${Number(p.stock||0)} disponível).`,true);return false;}
  if(same){same.quantity=qty;same.view={...same.view,quantity:qty};}else s.cart.push({key:key(),productId:p.id,variantId:line.variantId||'',options:line.options||[],note:line.note||'',person:s.who,quantity:line.quantity,view});
  return true;
 }
 function pick(id){
  const p=get('produtos-lanchonete',id);if(!p||!canEdit())return;
  if(needsBuilder(p))return builder(p);
  const v=(p.variants||[]).find(x=>x.active!==false);
  if(addLine(p,{variantId:v?.id||'',options:[],quantity:1}))draw();
 }
 function setQty(k,value){
  const x=s.cart.find(l=>l.key===k);if(!x)return;const q=Math.floor(num(value));const p=get('produtos-lanchonete',x.productId);
  if(!(q>=0&&q<=999)){toast('Quantidade de 0 a 999.',true);return draw();}
  if(q>x.quantity&&p&&tracksStock(p)&&inCart(p.id)-x.quantity+q>Number(p.stock||0)){toast(`Estoque insuficiente de ${p.name} (${Number(p.stock||0)} disponível).`,true);return draw();}
  x.quantity=q;if(!q)s.cart=s.cart.filter(l=>l!==x);else x.view={...x.view,quantity:q};draw();
 }
 function step(k,delta){
  const x=s.cart.find(l=>l.key===k);if(!x)return;const p=get('produtos-lanchonete',x.productId);
  if(delta>0&&p&&tracksStock(p)&&inCart(p.id)+delta>Number(p.stock||0))return toast(`Estoque insuficiente de ${p.name}.`,true);
  x.quantity+=delta;if(x.quantity<=0)s.cart=s.cart.filter(l=>l!==x);draw();
 }

 // ---------- desenho ----------
 function card(p){
  const c=cfg(),stock=Number(p.stock||0),out=tracksStock(p)&&stock<=0,n=inCart(p.id),photo=c.showPhotos&&covers[p.id];
  const from=(p.variants||[]).filter(v=>v.active!==false).length>1;
  return `<button type="button" class="pk-card${out?' is-out':''}" data-pick="${esc(p.id)}" ${out?'disabled':''} aria-label="${esc(p.name)}, ${from?'a partir de ':''}${esc(money(p.value))}">${c.showPhotos?(photo?`<img src="${esc(apiBase)}/photos/file/${esc(photo)}" alt="" loading="lazy">`:`<span class="pk-ini">${esc(initials(p.name))}</span>`):''}<span class="pk-name">${esc(p.name)}</span>${needsBuilder(p)?`<span class="pk-tag">${p.kind==='Montável'?'Monte do seu jeito':'Escolha o tamanho'}</span>`:''}<span class="pk-price">${from?'<small>a partir de</small> ':''}${money(p.value)}</span>${p.stockControl!=='Não'?`<span class="pk-stock">${out?'Sem estoque':`Estoque: ${stock}`}</span>`:''}${n?`<span class="pk-badge">${n}</span>`:''}</button>`;
 }
 function gridHtml(){
  const term=s.search.trim().toLowerCase();let list=products();
  if(s.category==='__top'){const top=bestSellers();list=top.map(id=>list.find(p=>p.id===id)).filter(Boolean);}
  else if(s.category)list=list.filter(p=>p.categoryId===s.category);
  if(term)list=list.filter(p=>String(p.name).toLowerCase().includes(term)||String(p.barcode||'')===term);
  if(!list.length)return `<div class="px-empty">${icon('fas fa-box-open')}<p>${s.category==='__top'&&!term?'Ainda não há vendas nos últimos 30 dias.':'Nenhum produto encontrado.'}</p>${isAdmin()?'<a href="#produtos-lanchonete/cadastrar">Cadastrar produto</a>':''}</div>`;
  return list.map(card).join('');
 }
 function catsHtml(){
  const cats=all('categorias-produtos-lanchonete').filter(c=>c.status!=='Inativo'&&products().some(p=>p.categoryId===c.id));
  const pill=(id,label,ic)=>`<button type="button" role="tab" data-cat="${esc(id)}" aria-selected="${s.category===id}">${ic?icon(ic):''}${esc(label)}</button>`;
  return pill('','Todos','fas fa-border-all')+pill('__top','Mais vendidos','fas fa-fire')+cats.map(c=>pill(c.id,c.name,'')).join('');
 }
 function lineHtml(x,lockedLine){
  const v=lockedLine?x:x.view,opts=optionsLabel(v);
  const editable=!lockedLine&&needsBuilder(get('produtos-lanchonete',x.productId)||{});
  return `<li class="${lockedLine?'is-locked':''}"><div class="px-line-info${editable?' is-edit':''}" ${editable?`data-edit="${esc(x.key)}" role="button" tabindex="0" title="Alterar escolhas"`:''}><b>${esc(lineLabel(v))}</b>${x.person?`<small class="px-who-tag">${icon('fas fa-user')} ${esc(x.person)}</small>`:''}${opts?`<small>${esc(opts)}</small>`:''}${v.note?`<small class="px-note">${icon('far fa-comment')} ${esc(v.note)}</small>`:''}<small>${money(v.unitPrice)} cada</small></div>${lockedLine?`<span class="px-sent" title="Já lançado">${icon('fas fa-check')} ${x.quantity}×</span>`:`<div class="px-qty"><button type="button" data-step="-1" data-key="${esc(x.key)}" aria-label="Diminuir ${esc(v.name)}">−</button><input class="px-qty-in" data-qty="${esc(x.key)}" inputmode="numeric" value="${x.quantity}" aria-label="Quantidade de ${esc(v.name)}" title="Digite a quantidade"><button type="button" data-step="1" data-key="${esc(x.key)}" aria-label="Aumentar ${esc(v.name)}">+</button></div>`}<strong>${money(v.unitPrice*x.quantity)}</strong></li>`;
 }
 function cartHtml(){
  const c=cfg(),t=totals(),o=open(),client=get('clientes',s.customerId),isTab=['Comanda','Mesa'].includes(s.mode);
  const hasNew=s.cart.length>0,any=hasNew||locked().length>0,editable=canEdit();
  const lines=any?`<ul class="px-lines">${locked().map(x=>lineHtml(x,true)).join('')}${o&&hasNew?'<li class="px-divider">Novos itens</li>':''}${s.cart.map(x=>lineHtml(x,false)).join('')}</ul>`:`<div class="px-cart-empty">${icon('fas fa-basket-shopping')}<p>Toque nos produtos ou passe o código de barras para começar.</p></div>`;
  const split=o&&!hasNew&&editable&&locked().reduce((n,x)=>n+x.quantity,0)>1?`<button type="button" class="px-launch px-split" data-act="split">${icon('fas fa-people-arrows')} Pagar parte</button>`:'';
  const launch=isTab&&hasNew&&editable?`<button type="button" class="px-launch" data-act="launch">${icon('fas fa-paper-plane')} Lançar na ${s.mode==='Mesa'?'mesa':'comanda'}</button>`:'';
  const finish=`<button type="button" class="px-finish" data-act="finish" ${any&&editable?'':'disabled'}>${icon('fas fa-check')} ${isTab?'Fechar e receber':'Receber'} <b>${money(t.total)}</b></button>`;
  return `<div class="px-cart-head"><div><h2>${o?esc(targetLabel()):'Venda atual'}</h2><span>${esc(s.mode)}${s.person?' · '+esc(s.person):''}${client?' · '+esc(client.name):''}${o?' · aberto':''}</span></div><div class="px-head-actions">${any?`<button type="button" class="px-print" data-act="conference" title="Imprimir conferência da conta (F6)" aria-label="Imprimir conferência da conta">${icon('fas fa-print')}<span>Conferência</span></button>`:''}<span class="px-count">${count()} ${count()===1?'item':'itens'}</span></div></div>
<div class="px-cart-body">${lines}</div>
<div class="px-cart-foot">
<dl class="px-sum"><div><dt>Subtotal</dt><dd>${money(t.subtotal)}</dd></div>${isTab?`<div><dt><label class="px-check"><input type="checkbox" data-act="fee" ${s.feeOn?'checked':''}> Taxa de serviço ${String(c.serviceFee).replace('.',',')}%</label></dt><dd>${money(t.fee)}</dd></div>`:''}<div><dt><button type="button" class="px-link" data-act="discount" ${editable?'':'disabled'}>${icon('fas fa-tag')} ${t.discount?'Desconto':'Dar desconto'}</button></dt><dd>${t.discount?'− '+money(t.discount):''}</dd></div><div><dt><button type="button" class="px-link" data-act="surcharge" ${editable?'':'disabled'}>${icon('fas fa-circle-plus')} ${t.surcharge?'Acréscimo'+(s.add?.reason?' · '+esc(s.add.reason):''):'Dar acréscimo'}</button></dt><dd>${t.surcharge?'+ '+money(t.surcharge):''}</dd></div><div class="px-total"><dt>Total</dt><dd>${money(t.total)}</dd></div></dl>
<div class="px-pay" role="radiogroup" aria-label="Forma de pagamento">${PAYMENTS.map(p=>`<button type="button" data-pay="${esc(p)}" aria-pressed="${p===s.pay}">${icon(PAY_ICON[p])}<span>${esc(p.replace('Cartão de ','').replace(/^./,m=>m.toUpperCase()))}</span></button>`).join('')}</div>
<div class="px-cash" ${s.pay==='Dinheiro'?'':'hidden'}><label>Valor recebido<input id="px-given" inputmode="decimal" placeholder="0,00" autocomplete="off" value="${esc(s.given)}"></label><span id="px-change"></span></div>
<div class="px-buttons">${launch}${split}${finish}</div>
${any?`<button type="button" class="px-clear" data-act="clear">${o?'Sair desta '+(s.mode==='Mesa'?'mesa':'comanda'):'Limpar venda'}</button>`:''}</div>`;
 }
 function topHtml(){
  const c=cfg(),client=get('clientes',s.customerId),busy=openOrders().length;
  const chip=(act,ic,label,on)=>`<button type="button" class="px-chip${on?' is-set':''}" data-act="${act}">${icon(ic)}<span>${esc(label)}</span>${icon('fas fa-chevron-down')}</button>`;
  return `<div class="px-modes" role="tablist" aria-label="Tipo de venda">${ORDER_TYPES.map(m=>`<button type="button" role="tab" data-mode="${esc(m)}" aria-selected="${m===s.mode}">${icon(MODE_ICON[m])}<span>${esc(m)}</span></button>`).join('')}</div>
<div class="px-chips">${s.mode==='Comanda'?chip('comanda','fas fa-receipt',s.comanda?`Comanda ${s.comanda}`:'Comanda',!!s.comanda):''}${s.mode==='Mesa'?chip('mesa','fas fa-chair',get('mesas-lanchonete',s.tableId)?.name||'Mesa',!!s.tableId):''}${['Comanda','Mesa'].includes(s.mode)?chip('pessoa','fas fa-user-tag',s.who||'Pessoa',!!s.who):''}${c.askCustomer!=='Não'?chip('cliente','fas fa-user',client?client.name:'Cliente',!!client):''}</div>
<div class="px-actions"><span class="px-who" title="Operador"><b id="px-topclock"></b><small>${esc(state.user?.name||'')}</small></span><button type="button" class="px-icon" data-act="orders" title="Comandas e mesas abertas" aria-label="Comandas e mesas abertas">${icon('fas fa-layer-group')}${busy?`<span class="px-dot">${busy}</span>`:''}</button><button type="button" class="px-icon" data-act="full" title="Tela cheia (F11)" aria-label="Tela cheia">${icon(document.fullscreenElement?'fas fa-compress':'fas fa-expand')}</button>${isAdmin()?`<button type="button" class="px-icon" data-act="config" title="Configurar PDV" aria-label="Configurar PDV">${icon('fas fa-gear')}</button>`:''}<button type="button" class="px-icon" data-act="help" title="Como usar o PDV" aria-label="Como usar o PDV">${icon('fas fa-circle-question')}</button><button type="button" class="px-icon" data-act="exit" title="Sair do PDV" aria-label="Sair do PDV">${icon('fas fa-right-from-bracket')}</button></div>`;
 }
 function draw(){
  const host=document.querySelector('#pdv');if(!host)return;const c=cfg();
  host.className=`px theme-${c.theme} size-${c.cardSize}`;
  host.querySelector('.px-bar').innerHTML=topHtml();
  host.querySelector('.px-cats').innerHTML=catsHtml();
  host.querySelector('.px-grid').innerHTML=gridHtml();
  host.querySelector('.px-cart').innerHTML=cartHtml();
  const t=totals(),n=count(),bar=host.querySelector('.px-mobile-bar');bar.hidden=!n;bar.innerHTML=`<span>${n} ${n===1?'item':'itens'}</span><span>Ver pedido <strong>${money(t.total)}</strong></span>`;
  change();topClock();
 }
 const topClock=()=>{const n=document.querySelector('#px-topclock');if(n)n.textContent=new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'});};
 let topTimer=0;
 function change(){
  const out=document.querySelector('#px-change');if(!out)return;
  const given=num(s.given),diff=round(given-totals().total);
  out.textContent=given?(diff>=0?'Troco: '+money(diff):'Faltam '+money(-diff)):'';out.classList.toggle('is-short',given>0&&diff<0);
 }

 // ---------- montar produto ----------
 function builder(p,edit){
  const variants=(p.variants||[]).filter(v=>v.active!==false),groups=(p.groups||[]).map(group).filter(Boolean).map(g=>productGroup(p,g)).filter(g=>g.items.length);
  const b={variantId:edit?.variantId||variants[0]?.id||'',picks:{},note:edit?.note||'',quantity:edit?.quantity||1};
  for(const o of edit?.options||[])(b.picks[o.groupId]||={})[o.itemId]=o.quantity||1;
  const limit=g=>{const v=variants.find(x=>x.id===b.variantId);return g.kind==='Sabores'&&v?.maxFlavors?{min:Math.min(g.min||1,v.maxFlavors),max:v.maxFlavors}:{min:g.min,max:g.max};};
  const taken=g=>Object.values(b.picks[g.id]||{}).reduce((n,q)=>n+(groupRepeats(g)?q:1),0);
  const options=()=>groups.flatMap(g=>Object.entries(b.picks[g.id]||{}).map(([itemId,q])=>({groupId:g.id,itemId,quantity:q})));
  const line=()=>({variantId:b.variantId,options:options(),note:b.note,quantity:b.quantity});
  const estimate=()=>{try{return priceLine(p,line(),id=>{const g=group(id);return g&&{...g,min:0,max:999};});}catch{return null;}};
  const rule=g=>{const{min,max}=limit(g);return min&&min===max?`Escolha ${max}`:min?`Escolha de ${min} a ${max}`:max===1?'Opcional · até 1':`Opcional · até ${max}`;};
  dialog.className='pb-dialog';
  const paint=()=>{
   const est=estimate();let error='';try{priceLine(p,line(),group);}catch(e){error=e.message.replace(p.name+': ','').replace(/^./,m=>m.toUpperCase());}
   dialog.innerHTML=`<form class="pb" method="dialog"><header class="pb-head">${covers[p.id]?`<img src="${esc(apiBase)}/photos/file/${esc(covers[p.id])}" alt="">`:`<span class="pk-ini">${esc(initials(p.name))}</span>`}<div><h2>${esc(p.name)}</h2>${p.description?`<p>${esc(p.description)}</p>`:''}</div><button type="button" class="pb-x" data-close aria-label="Fechar">×</button></header>
<div class="pb-body">${variants.length>1?`<section><h3>Tamanho <em>Obrigatório</em></h3><div class="pb-sizes">${variants.map(v=>`<button type="button" data-var="${esc(v.id)}" aria-pressed="${v.id===b.variantId}"><b>${esc(v.name)}</b><span>${money(v.price)}</span>${v.maxFlavors>1?`<small>até ${v.maxFlavors} sabores</small>`:''}</button>`).join('')}</div></section>`:''}
${groups.map(g=>{const{max}=limit(g),n=taken(g),full=n>=max;return `<section><h3>${esc(g.name)} <em class="${n>=limit(g).min?'ok':''}">${g.kind==='Retiradas'?'Marque o que tirar':esc(rule(g))}</em>${g.kind==='Retiradas'?'':`<span class="pb-count">${n}/${max}</span>`}</h3>${g.kind==='Sabores'&&max>1?`<p class="pb-hint">${g.pricing==='media'?'Cobra a média dos sabores escolhidos.':'Cobra pelo sabor mais caro.'}</p>`:''}<div class="pb-items">${g.items.map(it=>{const q=b.picks[g.id]?.[it.id]||0,off=it.available===false;return `<div class="pb-item${g.kind==='Retiradas'?' is-removal':''}${q?' is-on':''}${off?' is-off':''}"><button type="button" class="pb-pick" data-g="${esc(g.id)}" data-i="${esc(it.id)}" ${off||(!q&&full&&max>1)?'disabled':''} aria-pressed="${!!q}"><span class="pb-mark">${q?icon(g.kind==='Retiradas'?'fas fa-minus':'fas fa-check'):''}</span><span class="pb-name">${esc(g.kind==='Retiradas'?removalLabel(it.name):it.name)}${off?' <small>em falta</small>':''}</span><span class="pb-price">${it.price?'+ '+money(it.price):g.kind==='Retiradas'?'':'grátis'}</span></button>${groupRepeats(g)&&q?`<span class="pb-rep"><button type="button" data-rep="-1" data-g="${esc(g.id)}" data-i="${esc(it.id)}" aria-label="Menos">−</button><b>${q}</b><button type="button" data-rep="1" data-g="${esc(g.id)}" data-i="${esc(it.id)}" ${full?'disabled':''} aria-label="Mais">+</button></span>`:''}</div>`;}).join('')}</div></section>`;}).join('')}
<section><h3>Observação</h3><textarea id="pb-note" maxlength="140" rows="2" placeholder="Ex.: sem cebola, bem gelado…">${esc(b.note)}</textarea></section></div>
<footer class="pb-foot"><div class="px-qty pb-qty"><button type="button" data-q="-1" aria-label="Menos">−</button><span>${b.quantity}</span><button type="button" data-q="1" aria-label="Mais">+</button></div><div class="pb-total">${error?`<small class="pb-err">${esc(error)}</small>`:''}<button type="submit" class="px-finish" ${error?'disabled':''}>${edit?'Atualizar':'Adicionar'} <b>${money((est?.unitPrice||0)*b.quantity)}</b></button></div></footer></form>`;
   const f=dialog.querySelector('form');
   f.querySelectorAll('[data-close]').forEach(x=>x.onclick=()=>dialog.close());
   f.querySelectorAll('[data-var]').forEach(x=>x.onclick=()=>{b.variantId=x.dataset.var;for(const g of groups){const{max}=limit(g),ids=Object.keys(b.picks[g.id]||{});while(ids.length>max)delete b.picks[g.id][ids.pop()];}paint();});
   f.querySelectorAll('.pb-pick').forEach(x=>x.onclick=()=>{const g=groups.find(y=>y.id===x.dataset.g),m=(b.picks[g.id]||={}),{max}=limit(g);if(m[x.dataset.i])delete m[x.dataset.i];else{if(max===1)for(const k of Object.keys(m))delete m[k];if(taken(g)>=max)return;m[x.dataset.i]=1;}paint();});
   f.querySelectorAll('[data-rep]').forEach(x=>x.onclick=()=>{const g=groups.find(y=>y.id===x.dataset.g),m=b.picks[g.id];const d=Number(x.dataset.rep);if(d>0&&taken(g)>=limit(g).max)return;m[x.dataset.i]=(m[x.dataset.i]||0)+d;if(m[x.dataset.i]<=0)delete m[x.dataset.i];paint();});
   f.querySelectorAll('[data-q]').forEach(x=>x.onclick=()=>{b.quantity=Math.max(1,Math.min(99,b.quantity+Number(x.dataset.q)));paint();});
   f.querySelector('#pb-note').oninput=e=>{b.note=e.target.value;};
   f.onsubmit=e=>{e.preventDefault();if(edit)s.cart=s.cart.filter(x=>x!==edit);if(addLine(p,line())){dialog.close();draw();}else if(edit){s.cart.push(edit);}};
  };
  paint();if(!dialog.open)dialog.showModal();
 }

 // ---------- escolhas: comanda, mesa, cliente, pedidos abertos ----------
 function loadOrder(o){
  s.openId=o.id;s.mode=o.orderType||(o.tableId?'Mesa':'Balcão');s.comanda=o.comanda||'';s.tableId=o.tableId||'';s.person=o.person||'';s.who=o.person||'';
  s.customerId=o.customerId||s.customerId;s.disc=o.discount?{kind:'R$',value:o.discount}:null;s.add=o.surcharge?{kind:'R$',value:o.surcharge,reason:o.surchargeReason||''}:null;s.feeOn=Number(o.serviceFee)>0||!o.items?.length;
 }
 function sheet(title,body,cls=''){
  dialog.className='px-dialog '+cls;
  dialog.innerHTML=`<div class="px-sheet"><header><h2>${esc(title)}</h2><button type="button" class="pb-x" data-close aria-label="Fechar">×</button></header><div class="px-sheet-body">${body}</div></div>`;
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();if(!dialog.open)dialog.showModal();return dialog.querySelector('.px-sheet');
 }
 function comandaPicker(){
  // Sem grade de números automáticos: digita o número ou o nome; abaixo, só as comandas abertas.
  const open=openOrders().filter(o=>o.orderType==='Comanda'),find=k=>open.find(o=>sameName(o.comanda,k));
  const list=[...open].sort((a,b)=>{const na=/^\d+$/.test(a.comanda),nb=/^\d+$/.test(b.comanda);return na&&nb?Number(a.comanda)-Number(b.comanda):na?-1:nb?1:String(a.comanda).localeCompare(String(b.comanda),'pt-BR');});
  const box=sheet('Escolher comanda',`<form class="px-typed"><label>Número ou nome da pessoa<input name="n" maxlength="30" placeholder="Ex.: 12 ou João" autocomplete="off"></label><button type="submit" class="px-finish">Abrir</button></form><p class="px-sub">Comandas abertas</p>${list.length?`<div class="px-cells px-names">${list.map(o=>`<button type="button" data-n="${esc(o.comanda)}" class="is-busy${sameName(s.comanda,o.comanda)?' is-current':''}"><b>${esc(o.comanda)}</b><small>${money(o.value)}</small></button>`).join('')}</div>`:'<p class="px-hint">Nenhuma comanda aberta. Digite o número ou o nome para abrir.</p>'}`,'px-wide');
  const choose=k=>{k=String(k||'').replace(/\s+/g,' ').trim();if(/^\d+$/.test(k)){k=String(Number(k));if(k==='0'||Number(k)>999)return toast('Comanda por número vai de 1 a 999.',true);}else if(k.length<2)return toast('Digite o número da comanda ou o nome da pessoa.',true);
   const o=find(k);if(o)loadOrder(o);else{if(s.openId)s.openId='';s.comanda=k;s.mode='Comanda';s.person='';s.who='';}dialog.close();draw();};
  box.querySelectorAll('[data-n]').forEach(b=>b.onclick=()=>choose(b.dataset.n));
  const form=box.querySelector('.px-typed');form.onsubmit=e=>{e.preventDefault();choose(form.n.value);};setTimeout(()=>form.n.focus(),30);
 }
 function mesaPicker(){
  const tables=all('mesas-lanchonete').filter(t=>t.status!=='Inativa').sort(tableOrder);
  const busy=t=>openOrders().filter(o=>o.tableId===t.id);
  const box=sheet('Escolher mesa',tables.length?`<div class="px-legend"><span class="free">Livre</span><span class="busy">Ocupada</span></div><div class="px-cells px-tables">${tables.map(t=>{const list=busy(t),sum=list.reduce((v,o)=>v+Number(o.value||0),0);return `<button type="button" data-t="${esc(t.id)}" class="${list.length?'is-busy':''}${s.tableId===t.id?' is-current':''}">${icon('fas fa-chair')}<b>${esc(t.name)}</b>${list.length?`<small>${money(sum)}${list.length>1?` · ${list.length} pedidos`:''}</small>`:'<small>Livre</small>'}</button>`;}).join('')}</div>`:`<div class="px-empty"><p>Nenhuma mesa cadastrada.</p>${isAdmin()?'<a href="#mesas-lanchonete/cadastrar">Cadastrar mesas</a>':''}</div>`,'px-wide');
  const fresh=t=>{s.openId='';s.tableId=t.id;s.mode='Mesa';s.person='';s.who='';};
  box.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{const t=get('mesas-lanchonete',b.dataset.t),list=busy(t);if(!list.length){fresh(t);dialog.close();draw();return;}tableOrders(t,list,fresh);});
 }
 // Mesa com pedido aberto: escolher o pedido de alguém ou abrir outro pedido na mesma mesa.
 function tableOrders(t,list,fresh){
  const box=sheet(t.name,`<p class="px-hint">Cada pessoa pode ter o seu pedido nesta mesa e pagar separado.</p><ul class="px-open">${list.map((o,i)=>`<li><button type="button" data-o="${esc(o.id)}">${icon('fas fa-user')}<span><b>${esc(o.person||'Pedido '+(i+1))}</b><small>${(o.items||[]).reduce((n,x)=>n+x.quantity,0)} itens</small></span><strong>${money(o.value)}</strong></button></li>`).join('')}</ul><form class="px-typed"><label>Novo pedido nesta mesa<input name="person" maxlength="40" placeholder="Nome da pessoa (opcional)" autocomplete="off"></label><button type="submit" class="px-finish">${icon('fas fa-plus')} Abrir</button></form>`);
  box.querySelectorAll('[data-o]').forEach(b=>b.onclick=()=>{loadOrder(get('pedidos-lanchonete',b.dataset.o));dialog.close();draw();});
  const form=box.querySelector('.px-typed');form.onsubmit=e=>{e.preventDefault();const name=form.person.value.replace(/\s+/g,' ').trim();if(name&&list.some(o=>sameName(o.person,name)))return toast(`${name} já tem pedido aberto nesta mesa.`,true);fresh(t);s.person=name;s.who=name;dialog.close();draw();};
 }
 // Pessoas da comanda/mesa: escolhe de quem são os próximos itens (várias pessoas no mesmo pedido).
 function peopleOf(){return [...new Set([s.person,...locked().map(x=>x.person),...s.cart.map(x=>x.person),s.who].filter(Boolean))];}
 function personPicker(){
  const people=peopleOf(),sum=name=>[...locked(),...s.cart.map(x=>({...x.view,person:x.person,quantity:x.quantity}))].filter(x=>(x.person||'')===name).reduce((v,x)=>v+x.unitPrice*x.quantity,0);
  const box=sheet('De quem é o pedido',`<p class="px-hint">Escolha a pessoa antes de tocar nos produtos. Cada item fica com o nome de quem pediu e dá para pagar separado.</p><ul class="px-open px-people-list">${people.map(n=>`<li><button type="button" data-who="${esc(n)}" class="${n===s.who?'is-current':''}">${icon('fas fa-user')}<span><b>${esc(n)}</b><small>${n===s.who?'Itens novos vão para esta pessoa':'Tocar para lançar para esta pessoa'}</small></span><strong>${money(sum(n))}</strong></button></li>`).join('')}<li><button type="button" data-who="" class="${!s.who?'is-current':''}">${icon('fas fa-users')}<span><b>Sem nome</b><small>Itens da mesa / comanda toda</small></span>${sum('')?`<strong>${money(sum(''))}</strong>`:''}</button></li></ul><form class="px-typed"><label>Adicionar pessoa<input name="person" maxlength="40" placeholder="Ex.: Maria" autocomplete="off"></label><button type="submit" class="px-finish">${icon('fas fa-plus')} Adicionar</button></form>`);
  box.querySelectorAll('[data-who]').forEach(b=>b.onclick=()=>{s.who=b.dataset.who;dialog.close();draw();});
  const form=box.querySelector('form');setTimeout(()=>form.person.focus(),30);
  form.onsubmit=e=>{e.preventDefault();const name=form.person.value.replace(/\s+/g,' ').trim();if(name.length<2)return toast('Digite o nome da pessoa.',true);s.who=people.find(n=>sameName(n,name))||name;dialog.close();draw();toast(`Itens novos vão para ${s.who}.`);};
 }
 // Pagar parte: escolher itens já lançados (e quantas unidades) que alguém vai pagar agora.
 function splitPicker(){
  const o=open();if(!o)return;const t=totals(),sub=t.subtotal||1,pick=Object.fromEntries(o.items.map(x=>[x.id,0]));let pay=s.pay,person='';
  const part=()=>{const ps=o.items.reduce((v,x)=>v+x.unitPrice*pick[x.id],0),share=ps/sub;const fee=Math.round((Number(o.serviceFee)||0)*share*100)/100,disc=Math.round((Number(o.discount)||0)*share*100)/100,add=Math.round((Number(o.surcharge)||0)*share*100)/100;return{ps:round(ps),fee,disc,add,total:round(ps+fee+add-disc)};};
  const paint=()=>{const p=part(),units=Object.values(pick).reduce((a,b)=>a+b,0),all=o.items.every(x=>pick[x.id]===x.quantity);
   const people=[...new Set(o.items.map(x=>x.person).filter(Boolean))];
   box.querySelector('.px-split-body').innerHTML=`${people.length?`<div class="px-split-people"><span>Tudo de:</span>${people.map(n=>{const on=o.items.filter(x=>x.person===n).every(x=>pick[x.id]===x.quantity);return `<button type="button" data-sperson="${esc(n)}" aria-pressed="${on}">${icon('fas fa-user')} ${esc(n)}</button>`;}).join('')}</div>`:''}<ul class="px-lines px-split-lines">${o.items.map(x=>`<li class="${pick[x.id]?'is-on':''}"><div class="px-line-info"><b>${esc(lineLabel(x))}</b>${x.person?`<small class="px-who-tag">${icon('fas fa-user')} ${esc(x.person)}</small>`:''}${optionsLabel(x)?`<small>${esc(optionsLabel(x))}</small>`:''}<small>${x.quantity} lançado${x.quantity>1?'s':''} · ${money(x.unitPrice)} cada</small></div><div class="px-qty"><button type="button" data-sq="-1" data-id="${esc(x.id)}" aria-label="Menos ${esc(x.name)}" ${pick[x.id]?'':'disabled'}>−</button><span>${pick[x.id]}</span><button type="button" data-sq="1" data-id="${esc(x.id)}" aria-label="Mais ${esc(x.name)}" ${pick[x.id]>=x.quantity?'disabled':''}>+</button></div><button type="button" class="px-link" data-sall="${esc(x.id)}">${pick[x.id]===x.quantity?'Nenhum':'Todos'}</button></li>`).join('')}</ul>
<dl class="px-sum"><div><dt>Itens escolhidos</dt><dd>${money(p.ps)}</dd></div>${p.fee?`<div><dt>Taxa de serviço (proporcional)</dt><dd>${money(p.fee)}</dd></div>`:''}${p.add?`<div><dt>Acréscimo (proporcional)</dt><dd>+ ${money(p.add)}</dd></div>`:''}${p.disc?`<div><dt>Desconto (proporcional)</dt><dd>− ${money(p.disc)}</dd></div>`:''}<div class="px-total"><dt>Paga agora</dt><dd>${money(p.total)}</dd></div></dl>
${all?'<p class="px-hint is-warn">Isso é o pedido inteiro. Feche e use "Fechar e receber".</p>':''}`;
   box.querySelector('[data-split-go]').disabled=!units||all;box.querySelector('[data-split-go] b').textContent=money(p.total);};
  const box=sheet('Pagar parte',`<p class="px-hint">${esc(orderLabel(o))} · total ${money(t.total)}. Escolha o que esta pessoa vai pagar. O resto continua aberto.</p><div class="px-split-body"></div><label class="px-split-name">Quem está pagando<input name="person" maxlength="40" placeholder="Nome (opcional)" autocomplete="off"></label><div class="px-pay" role="radiogroup" aria-label="Forma de pagamento">${PAYMENTS.map(p=>`<button type="button" data-spay="${esc(p)}" aria-pressed="${p===pay}">${icon(PAY_ICON[p])}<span>${esc(p.replace('Cartão de ','').replace(/^./,m=>m.toUpperCase()))}</span></button>`).join('')}</div><div class="px-buttons"><button type="button" class="px-finish" data-split-go disabled>${icon('fas fa-check')} Receber <b></b></button></div>`,'px-wide');
  box.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;
   if(d.sq){const x=o.items.find(y=>y.id===d.id);pick[x.id]=Math.max(0,Math.min(x.quantity,pick[x.id]+Number(d.sq)));return paint();}
   if(d.sperson){const lines=o.items.filter(x=>x.person===d.sperson),on=lines.every(x=>pick[x.id]===x.quantity);for(const x of lines)pick[x.id]=on?0:x.quantity;const input=box.querySelector('[name=person]');if(!on&&!input.value)input.value=d.sperson;return paint();}
   if(d.sall){const x=o.items.find(y=>y.id===d.sall);pick[x.id]=pick[x.id]===x.quantity?0:x.quantity;return paint();}
   if(d.spay){pay=d.spay;box.querySelectorAll('[data-spay]').forEach(y=>y.setAttribute('aria-pressed',String(y===b)));return;}
   if(d.splitGo!==undefined){person=box.querySelector('[name=person]').value;b.disabled=true;const p=part();
    try{const r=await api(`/pedidos-lanchonete/${encodeURIComponent(o.id)}/pagar-parte`,{method:'POST',body:{items:Object.entries(pick).filter(([,q])=>q).map(([id,quantity])=>({id,quantity})),payment:pay,person}});
     dialog.close();await refresh();const left=get('pedidos-lanchonete',o.id);if(left&&left.status==='Aberto')loadOrder(left);draw();
     done({order:r.paid,totals:{subtotal:p.ps,fee:p.fee,surcharge:p.add,discount:p.disc,total:r.paid.value},pay,given:0,label:orderLabel(o)+(person?' · pago por '+person.trim():''),client:get('clientes',o.customerId)?.name||'',items:r.paid.items,title:'Parte paga',note:`Ficou em aberto ${money(left?.value||0)}.`});}
    catch(error){toast(error.message,true);b.disabled=false;if(/caixa está fechado/i.test(error.message)&&openCash){dialog.close();openCash();}}}
  });
  paint();
 }
 function clientePicker(){
  const box=sheet('Cliente',`<label class="px-find">${icon('fas fa-search')}<input id="px-cq" type="search" placeholder="Nome, telefone ou CPF" autocomplete="off" aria-label="Buscar cliente"></label><ul class="px-people"></ul>${s.customerId?'<button type="button" class="px-link" data-none>Venda sem cliente</button>':''}`);
  const list=box.querySelector('.px-people'),input=box.querySelector('#px-cq');
  const paint=()=>{const q=input.value.trim().toLowerCase(),digits=q.replace(/\D/g,'');const rows=all('clientes').filter(c=>c.status!=='Inativo'&&(!q||String(c.name).toLowerCase().includes(q)||(digits.length>=3&&(String(c.phone||'').replace(/\D/g,'').includes(digits)||String(c.document||'').replace(/\D/g,'').includes(digits))))).sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt-BR')).slice(0,30);
   list.innerHTML=rows.length?rows.map(c=>`<li><button type="button" data-c="${esc(c.id)}"><span class="avatar">${esc(initials(c.name))}</span><span><b>${esc(c.name)}</b><small>${esc(c.phone||'')}</small></span></button></li>`).join(''):'<li class="px-empty">Nenhum cliente encontrado.</li>';
   list.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>{s.customerId=b.dataset.c;dialog.close();draw();});};
  input.oninput=paint;paint();setTimeout(()=>input.focus(),30);
  box.querySelector('[data-none]')?.addEventListener('click',()=>{s.customerId='';dialog.close();draw();});
 }
 function ordersPicker(){
  const rows=openOrders().sort((a,b)=>(a.orderType||'').localeCompare(b.orderType||'')||Number(a.comanda||0)-Number(b.comanda||0));
  const label=orderLabel;
  const box=sheet('Comandas e mesas abertas',rows.length?`<ul class="px-open">${rows.map(o=>`<li><button type="button" data-o="${esc(o.id)}">${icon(MODE_ICON[o.orderType]||'fas fa-receipt')}<span><b>${esc(label(o))}</b><small>${(o.items||[]).reduce((n,x)=>n+x.quantity,0)} itens${o.customerId?' · '+esc(get('clientes',o.customerId)?.name||''):''}</small></span><strong>${money(o.value)}</strong></button></li>`).join('')}</ul>`:'<div class="px-empty"><p>Nenhuma comanda ou mesa aberta agora.</p></div>');
  box.querySelectorAll('[data-o]').forEach(b=>b.onclick=()=>{loadOrder(get('pedidos-lanchonete',b.dataset.o));dialog.close();draw();});
 }
 function surchargePicker(){
  const t=totals(),d=s.add||{kind:'R$',value:0,reason:''};
  const box=sheet('Acréscimo',`<form class="px-disc"><div class="px-seg" role="radiogroup"><label><input type="radio" name="kind" value="R$" ${d.kind!=='%'?'checked':''}><span>R$</span></label><label><input type="radio" name="kind" value="%" ${d.kind==='%'?'checked':''}><span>%</span></label></div><input name="value" inputmode="decimal" value="${d.value?String(d.value).replace('.',','):''}" placeholder="0,00" aria-label="Valor do acréscimo" autocomplete="off"><input name="reason" maxlength="80" value="${esc(d.reason||'')}" placeholder="Motivo (ex.: couvert, rolha, entrega)" aria-label="Motivo do acréscimo" autocomplete="off"><p class="px-hint">Subtotal ${money(t.subtotal)}. O acréscimo entra no total e aparece no cupom.</p><div class="px-buttons">${s.add?'<button type="button" class="px-launch" data-clear>Tirar acréscimo</button>':''}<button type="submit" class="px-finish">Aplicar</button></div></form>`);
  const f=box.querySelector('form');setTimeout(()=>f.value.focus(),30);
  box.querySelector('[data-clear]')?.addEventListener('click',()=>{s.add=null;dialog.close();draw();});
  f.onsubmit=e=>{e.preventDefault();const kind=f.kind.value,value=round(num(f.value.value));if(value<0||(kind==='%'&&value>100))return toast('Acréscimo inválido.',true);
   s.add=value?{kind,value,reason:f.reason.value.replace(/\s+/g,' ').trim()}:null;dialog.close();draw();};
 }
 function discountPicker(){
  const t=totals(),max=cfg().discountMax,d=s.disc||{kind:'R$',value:0};
  const box=sheet('Desconto',`<form class="px-disc"><div class="px-seg" role="radiogroup"><label><input type="radio" name="kind" value="R$" ${d.kind!=='%'?'checked':''}><span>R$</span></label><label><input type="radio" name="kind" value="%" ${d.kind==='%'?'checked':''}><span>%</span></label></div><input name="value" inputmode="decimal" value="${d.value?String(d.value).replace('.',','):''}" placeholder="0,00" aria-label="Valor do desconto" autocomplete="off"><p class="px-hint">Subtotal ${money(t.subtotal)}.${isAdmin()?'':` Seu limite é ${String(max).replace('.',',')}% (${money(t.subtotal*max/100)}).`}</p><div class="px-buttons">${s.disc?'<button type="button" class="px-launch" data-clear>Tirar desconto</button>':''}<button type="submit" class="px-finish">Aplicar</button></div></form>`);
  const f=box.querySelector('form');setTimeout(()=>f.value.focus(),30);
  box.querySelector('[data-clear]')?.addEventListener('click',()=>{s.disc=null;dialog.close();draw();});
  f.onsubmit=e=>{e.preventDefault();const kind=f.kind.value,value=round(num(f.value.value));if(value<0||(kind==='%'&&value>100))return toast('Desconto inválido.',true);
   const amount=kind==='%'?t.subtotal*value/100:value;if(!isAdmin()&&amount>round(t.subtotal*max/100)+.001)return toast(`Seu desconto máximo é ${String(max).replace('.',',')}%. Peça ao administrador.`,true);
   s.disc=value?{kind,value}:null;dialog.close();draw();};
 }

 // ---------- gravar ----------
 async function save(status,button){
  const c=cfg(),o=open(),t=totals();
  if(!s.cart.length&&!o)return;
  if(s.mode==='Comanda'&&!s.comanda&&(status==='Aberto'||c.requireTarget)){toast('Escolha a comanda.',true);return comandaPicker();}
  if(s.mode==='Mesa'&&!s.tableId){toast('Escolha a mesa.',true);return mesaPicker();}
  if(c.askCustomer==='Sempre'&&!s.customerId){toast('Informe o cliente.',true);return clientePicker();}
  if(status==='Recebido'&&s.pay==='Dinheiro'&&num(s.given)&&num(s.given)<t.total)return toast('Valor recebido menor que o total.',true);
  const type=s.mode==='Comanda'&&!s.comanda?'Balcão':s.mode;
  const items=[...locked().map(x=>({id:x.id,productId:x.productId,quantity:x.quantity,person:x.person||''})),...s.cart.map(x=>({id:x.key,productId:x.productId,variantId:x.variantId,options:x.options,note:x.note,person:x.person||'',quantity:x.quantity}))];
  const body={...(o||{}),orderType:type,comanda:type==='Comanda'?s.comanda:'',tableId:type==='Mesa'?s.tableId:'',customerId:s.customerId,person:['Comanda','Mesa'].includes(type)?s.person:'',date:o?.date||new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}),items,serviceFee:t.fee,discount:t.discount,surcharge:t.surcharge,surchargeReason:t.surcharge?s.add?.reason||'':'',payment:status==='Recebido'?s.pay:'',status,notes:o?.notes||'Venda no PDV'};
  delete body.id;delete body.value;
  button.disabled=true;
  try{
   const saved=await api(o?`/records/pedidos-lanchonete/${encodeURIComponent(o.id)}`:'/records/pedidos-lanchonete',{method:o?'PUT':'POST',body});
   const msg=status==='Recebido'?`Recebido ${money(t.total)} (${s.pay})${s.pay==='Dinheiro'&&num(s.given)>t.total?` · troco ${money(num(s.given)-t.total)}`:''}.`:`Lançado na ${type==='Mesa'?get('mesas-lanchonete',s.tableId)?.name||'mesa':'comanda '+s.comanda}.`;
   const receipt={id:saved?.id||o?.id||'',order:{...body,value:t.total},totals:t,pay:s.pay,given:num(s.given),label:(type==='Comanda'?`Comanda ${s.comanda}`:type==='Mesa'?get('mesas-lanchonete',s.tableId)?.name||'Mesa':type)+(s.person&&['Comanda','Mesa'].includes(type)?' · '+s.person:''),client:get('clientes',s.customerId)?.name||'',items:[...locked().map(x=>({...x})),...s.cart.map(x=>({...x.view,person:x.person,quantity:x.quantity}))]};
   s=fresh();await refresh();draw();
   if(status==='Recebido')done(receipt);else{toast(msg);arm();}
  }catch(error){toast(error.message,true);button.disabled=false;if(/caixa está fechado/i.test(error.message)&&openCash)openCash();}
 }

 // ---------- venda concluída e cupom ----------
 let doneTimer=0;
 function done(r){
  const el=document.querySelector('#px-done');if(!el)return;const change=r.pay==='Dinheiro'&&r.given>r.totals.total?round(r.given-r.totals.total):0;
  el.innerHTML=`<div class="px-done-card" role="dialog" aria-label="Venda concluída"><span class="px-done-check">${icon('fas fa-check')}</span><h2>${esc(r.title||'Venda concluída')}</h2><p>${esc(r.label)}${r.client?' · '+esc(r.client):''} · ${esc(r.pay)}</p><strong>${money(r.totals.total)}</strong>${change?`<div class="px-done-change">Troco <b>${money(change)}</b></div>`:''}${r.note?`<p class="px-done-note">${esc(r.note)}</p>`:''}<div class="px-buttons"><button type="button" class="px-launch" data-done="print">${icon('fas fa-print')} Imprimir cupom</button><button type="button" class="px-finish" data-done="new">${r.title?`${icon('fas fa-arrow-right')} Continuar`:`${icon('fas fa-plus')} Nova venda`} <small>(Enter)</small></button></div></div>`;
  el.hidden=false;el.querySelector('[data-done=new]').focus();
  el.querySelector('[data-done=print]').onclick=()=>printReceipt(r);
  el.querySelector('[data-done=new]').onclick=closeDone;
  clearTimeout(doneTimer);doneTimer=setTimeout(closeDone,15000);
  // Cupom automático (Configuração › Impressão): só quando há robô; sem robô não abre a janela do navegador sozinho.
  if(r.id&&printUI)printUI.settings().then(async c=>{if(c?.autoReceipt)printUI.printDoc(await receiptFor(r),{receipt:true,robotOnly:true,key:'cupom-'+r.id}).catch(()=>{});});
 }
 function closeDone(){clearTimeout(doneTimer);const el=document.querySelector('#px-done');if(el)el.hidden=true;document.querySelector('#px-search')?.focus();arm();}
 const brand=async()=>{if(printUI?.receiptInfo)return printUI.receiptInfo();const co=state.settings?.['meus-dados']||{};return{arena:co.name||'',document:co.document||''};};
 const receiptFor=async r=>receiptDoc({...await brand(),label:r.label,banner:orderBanner(r.order,get('mesas-lanchonete',r.order?.tableId)?.name||''),person:r.order?.person||'',by:state.user?.name||'',client:r.client,items:r.items,totals:r.totals,payment:r.pay,given:r.given});
 // Conferência: o que está na tela (itens lançados + novos), antes de fechar a conta. Não grava nada.
 async function printConference(){
  const items=[...locked().map(x=>({...x})),...s.cart.map(x=>({...x.view,quantity:x.quantity}))];if(!items.length)return;
  const type=s.mode==='Comanda'&&!s.comanda?'Balcão':s.mode;
  const order={orderType:type,comanda:s.comanda,person:['Comanda','Mesa'].includes(type)?s.person:''},table=get('mesas-lanchonete',s.tableId)?.name||'';
  printUI?.printDoc(receiptDoc({...await brand(),label:orderLabel(order,table),banner:orderBanner(order,table),person:order.person,by:state.user?.name||'',client:get('clientes',s.customerId)?.name||'',items,totals:totals(),check:true}),{receipt:true});
 }
 function printReceipt(r){
  clearTimeout(doneTimer);
  const go=printUI?receiptFor(r).then(doc=>printUI.printDoc(doc,{receipt:true})):Promise.resolve(false);
  go.finally(()=>{window.focus();document.querySelector('[data-done=new]')?.focus();doneTimer=setTimeout(closeDone,15000);});
 }

 // ---------- configurações ----------
 function config(){
  const c=cfg(),image=state.settings?.['pdv-idle-image'];
  const yes=(name,label,on,help='')=>`<label class="cf-toggle"><input type="checkbox" name="${name}" ${on?'checked':''}><span><b>${esc(label)}</b>${help?`<small>${esc(help)}</small>`:''}</span></label>`;
  const seg=(name,list,value)=>`<div class="px-seg">${list.map(([v,l])=>`<label><input type="radio" name="${name}" value="${esc(v)}" ${String(value)===String(v)?'checked':''}><span>${esc(l)}</span></label>`).join('')}</div>`;
  const box=sheet('Configurar PDV',`<form class="cf"><nav class="cf-tabs" role="tablist">${[['venda','Venda','fas fa-cash-register'],['visual','Aparência','fas fa-palette'],['comandas','Comandas e mesas','fas fa-receipt'],['livre','Caixa livre','fas fa-display']].map(([k,l,i],n)=>`<button type="button" role="tab" data-tab="${k}" aria-selected="${n===0}">${icon(i)}<span>${l}</span></button>`).join('')}</nav>
<section data-pane="venda"><div class="cf-field"><span>Tipo de venda ao abrir</span>${seg('mode',ORDER_TYPES.map(x=>[x,x]),c.mode)}</div><div class="cf-field"><span>Pedir cliente</span>${seg('askCustomer',[['Não','Não'],['Opcional','Opcional'],['Sempre','Sempre']],c.askCustomer)}</div><div class="cf-row"><label class="cf-field"><span>Taxa de serviço (%)</span><input name="serviceFee" inputmode="decimal" value="${String(c.serviceFee).replace('.',',')}"></label><label class="cf-field"><span>Desconto máximo do atendente (%)</span><input name="discountMax" inputmode="decimal" value="${String(c.discountMax).replace('.',',')}"></label></div>${yes('requireTarget','Exigir número da comanda',c.requireTarget,'No modo Comanda, não deixa receber sem informar o número.')}${yes('allowNegativeStock','Vender sem estoque',c.allowNegativeStock,'Permite vender mesmo quando o estoque chegar a zero.')}</section>
<section data-pane="visual" hidden><div class="cf-field"><span>Tema</span>${seg('theme',[['claro','Claro'],['escuro','Escuro'],['arena','Cores da arena']],c.theme)}</div><div class="cf-field"><span>Tamanho dos produtos</span>${seg('cardSize',[['P','Pequeno'],['M','Médio'],['G','Grande']],c.cardSize)}</div>${yes('showPhotos','Mostrar fotos dos produtos',c.showPhotos)}${yes('shortcuts','Atalhos do teclado',c.shortcuts,'F2 busca, F4 receber, F6 conferência, F8 comanda, Esc fecha janelas.')}</section>
<section data-pane="comandas" hidden><p class="cf-note">As mesas vêm do cadastro de mesas. ${isAdmin()?'<a href="#mesas-lanchonete/listar">Gerenciar mesas</a>':''}</p></section>
<section data-pane="livre" hidden><div class="cf-idle"><div class="cf-preview" style="${image?`background-image:url('${esc(apiBase)}/photos/file/${esc(image)}')`:''}"><span>${esc(c.idleTitle)}</span></div><div class="cf-idle-actions"><label class="px-launch cf-upload">${icon('fas fa-image')} ${image?'Trocar imagem':'Escolher imagem'}<input type="file" accept="image/png,image/jpeg,image/webp" data-idle hidden></label>${image?`<button type="button" class="px-link" data-idle-remove>Remover imagem</button>`:''}<small>Use uma imagem deitada (paisagem), como a logo ou uma foto da arena.</small></div></div><div class="cf-row"><label class="cf-field"><span>Texto da tela</span><input name="idleTitle" maxlength="40" value="${esc(c.idleTitle)}"></label><label class="cf-field"><span>Mostrar depois de (segundos)</span><input name="idleSeconds" inputmode="numeric" value="${c.idleSeconds}"><small>0 desliga a tela "Caixa livre".</small></label></div>${yes('idleOnOpen','Abrir o PDV já no "Caixa livre"',c.idleOnOpen,'Bom para o computador do caixa: abre com a tela de espera.')}${yes('autoFullscreen','Entrar em tela cheia no primeiro toque',c.autoFullscreen,'Esconde a barra do navegador e deixa só o PDV na tela.')}${yes('showFeatured','Mostrar destaques no "Caixa livre"',c.showFeatured,'Mostra os produtos mais vendidos com foto e preço.')}</section>
<footer class="cf-foot"><button type="button" class="px-launch" data-close2>Cancelar</button><button type="submit" class="px-finish">Salvar</button></footer></form>`,'px-wide cf-dialog');
  const f=box.querySelector('form');
  f.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{f.querySelectorAll('[data-tab]').forEach(x=>x.setAttribute('aria-selected',String(x===b)));f.querySelectorAll('[data-pane]').forEach(p=>p.hidden=p.dataset.pane!==b.dataset.tab);});
  f.querySelector('[data-close2]').onclick=()=>dialog.close();
  const keepTab=()=>f.querySelector('[data-tab][aria-selected=true]')?.dataset.tab;
  const reopen=tab=>{config();dialog.querySelector(`[data-tab="${tab}"]`)?.click();};
  f.querySelector('[data-idle]').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{const dataUrl=await shrinkImage(file,'photo');const r=await api('/pdv/idle-image',{method:'PUT',body:{dataUrl}});state.settings['pdv-idle-image']=r.image;toast('Imagem do "Caixa livre" atualizada.');reopen(keepTab());}catch(error){toast(error.message,true);}};
  f.querySelector('[data-idle-remove]')?.addEventListener('click',async()=>{try{await api('/pdv/idle-image',{method:'DELETE'});state.settings['pdv-idle-image']=null;toast('Imagem removida.');reopen(keepTab());}catch(error){toast(error.message,true);}});
  f.onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(f));for(const k of ['requireTarget','allowNegativeStock','showPhotos','shortcuts','autoFullscreen','idleOnOpen','showFeatured'])d[k]=!!f.elements[k].checked;d.serviceFee=num(d.serviceFee);d.discountMax=num(d.discountMax);d.idleSeconds=Number(d.idleSeconds);
   try{const saved=await api('/pdv/config',{method:'PUT',body:d});state.settings['pdv-config']=saved;dialog.close();if(!s.cart.length&&!s.openId)s.mode=saved.mode;draw();arm();toast('Configurações do PDV salvas.');}catch(error){toast(error.message,true);}};
 }

 // ---------- caixa livre ----------
 function idleHtml(){
  const c=cfg(),image=state.settings?.['pdv-idle-image'],arena=state.settings?.['meus-dados']?.name||'';
  const top=bestSellers(),list=products().filter(p=>covers[p.id]),featured=c.showFeatured?[...top.map(id=>list.find(p=>p.id===id)).filter(Boolean),...list.filter(p=>!top.includes(p.id))].slice(0,4):[];
  const day=new Date().toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',timeZone:'America/Sao_Paulo'}).replace(/^./,m=>m.toUpperCase());
  return `<div class="px-idle-bg" style="${image?`background-image:url('${esc(apiBase)}/photos/file/${esc(image)}')`:''}"></div>${arena?`<div class="px-idle-arena"><img src="/logo-mark.png" alt=""><span>${esc(arena)}</span></div>`:''}<div class="px-idle-card"><span class="px-idle-icon">${icon('fas fa-cash-register')}</span><h2>${esc(c.idleTitle)}</h2><p class="px-idle-clock" id="px-clock"></p><p class="px-idle-day">${esc(day)}</p><p class="px-idle-hint">${icon('far fa-hand-pointer')} Toque na tela ou passe o código do produto para começar</p></div>${featured.length?`<div class="px-idle-feat"><span>Destaques · toque para pedir</span><div>${featured.map(p=>`<button type="button" class="px-feat" data-pick="${esc(p.id)}" aria-label="Adicionar ${esc(p.name)} ao pedido"><img src="${esc(apiBase)}/photos/file/${esc(covers[p.id])}" alt=""><span><b>${esc(p.name)}</b><small>${(p.variants||[]).filter(v=>v.active!==false).length>1?'a partir de ':''}${money(p.value)}</small></span><i class="fas fa-plus" aria-hidden="true"></i></button>`).join('')}</div></div>`:''}`;
 }
 const idleEl=()=>document.querySelector('#px-idle');
 function showIdle(){
  const el=idleEl();if(!el||s.cart.length||s.openId||dialog.open)return arm();
  el.innerHTML=idleHtml();el.hidden=false;tickClock();
 }
 function tickClock(){const tick=()=>{const n=document.querySelector('#px-clock');if(!n)return clearInterval(clockTimer);n.textContent=new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'});};tick();clearInterval(clockTimer);clockTimer=setInterval(tick,10000);}
 function wake(){const el=idleEl();if(el&&!el.hidden){el.hidden=true;clearInterval(clockTimer);}arm();}
 function arm(){clearTimeout(idleTimer);const sec=cfg().idleSeconds;if(sec>0&&document.querySelector('#pdv'))idleTimer=setTimeout(showIdle,sec*1000);}

 // ---------- tela ----------
 function page(){
  return `<section id="pdv" class="px"><header class="px-top"><a class="px-brand" href="#pedidos-lanchonete/listar" title="Voltar aos pedidos"><img src="/logo-mark.png" alt=""><span>PDV</span></a><div class="px-bar"></div></header>
<div class="px-body"><div class="px-catalog"><div class="px-tools"><label class="px-search">${icon('fas fa-search')}<input id="px-search" type="search" placeholder="Buscar produto ou código de barras (F2)" aria-label="Buscar produto ou código de barras" autocomplete="off"></label><div class="px-cats" role="tablist" aria-label="Categorias"></div></div><div class="px-grid"></div></div><aside class="px-cart" aria-label="Pedido atual"></aside></div>
<button type="button" class="px-mobile-bar" hidden></button><div id="px-done" class="px-done" hidden></div><div id="px-idle" class="px-idle" hidden role="button" tabindex="0" aria-label="Começar nova venda"></div></section>`;
 }
 async function loadCovers(){try{covers=await api('/photos/produtos-lanchonete')||{};}catch{covers={};}coversLoaded=true;if(document.querySelector('#pdv')){draw();const el=idleEl();if(el&&!el.hidden)el.innerHTML=idleHtml(),tickClock();}}
 function toggleFull(){if(document.fullscreenElement)document.exitFullscreen?.();else document.documentElement.requestFullscreen?.().catch(()=>toast('O navegador não permitiu a tela cheia. Use F11.',true));}
 let keysBound=false;
 function onKey(e){
  if(!document.querySelector('#pdv')){document.removeEventListener('keydown',onKey);keysBound=false;return;}
  const d=document.querySelector('#px-done');if(d&&!d.hidden){if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();closeDone();}return;}
  const el=idleEl();if(el&&!el.hidden){wake();if(e.key.length===1&&!dialog.open){const input=document.querySelector('#px-search');input.focus();}return;}
  arm();if(!cfg().shortcuts||dialog.open)return;
  if(e.key==='F2'){e.preventDefault();document.querySelector('#px-search')?.focus();}
  else if(e.key==='F6'){e.preventDefault();document.querySelector('[data-act="conference"]')?.click();}
  else if(e.key==='F4'){e.preventDefault();document.querySelector('[data-act="finish"]:not([disabled])')?.click();}
  else if(e.key==='F8'){e.preventDefault();s.mode='Comanda';comandaPicker();}
 }
 return {
  page,
  // Abre um pedido aberto (vindo do "alterar" da lista) já carregado no PDV.
  openOrder(id){const o=get('pedidos-lanchonete',id);if(!o||o.status!=='Aberto')return toast('Este pedido não está mais aberto.',true);s=fresh();loadOrder(o);const el=idleEl();if(el&&!el.hidden)wake();draw();toast(`${orderLabel(o)} aberto no PDV.`);},
  bind(){
   const host=document.querySelector('#pdv');if(!host)return;
   s.search='';draw();if(!coversLoaded)loadCovers();
   const input=host.querySelector('#px-search');
   input.oninput=()=>{s.search=input.value;host.querySelector('.px-grid').innerHTML=gridHtml();};
   input.onkeydown=e=>{if(e.key!=='Enter')return;e.preventDefault();const code=input.value.trim(),low=code.toLowerCase();if(!code)return;const list=products(),byName=list.filter(p=>String(p.name).toLowerCase().includes(low));const hit=list.find(p=>p.barcode&&String(p.barcode)===code)||(byName.length===1?byName[0]:null);if(hit){input.value='';s.search='';pick(hit.id);if(!dialog.open)draw();}};
   host.addEventListener('click',e=>{
    const t=e.target.closest('button,[data-act],[data-edit],input');if(!t)return;const d=t.dataset;
    if(d.edit){const x=s.cart.find(l=>l.key===d.edit);if(x)builder(get('produtos-lanchonete',x.productId),x);return;}
    if(d.pick)return pick(d.pick);
    if(d.cat!==undefined){s.category=d.cat;host.querySelector('.px-cats').innerHTML=catsHtml();host.querySelector('.px-grid').innerHTML=gridHtml();return;}
    if(d.mode){if(s.openId&&d.mode!==s.mode)return toast('Termine ou saia desta comanda/mesa antes de trocar o tipo de venda.',true);s.mode=d.mode;s.feeOn=['Comanda','Mesa'].includes(d.mode);draw();if(d.mode==='Comanda'&&!s.comanda)comandaPicker();if(d.mode==='Mesa'&&!s.tableId)mesaPicker();return;}
    if(d.step)return step(d.key,Number(d.step));
    if(d.pay){s.pay=d.pay;host.querySelectorAll('[data-pay]').forEach(x=>x.setAttribute('aria-pressed',String(x===t)));host.querySelector('.px-cash').hidden=s.pay!=='Dinheiro';return;}
    switch(d.act){
     case 'pessoa':return personPicker();case 'split':return splitPicker();case 'comanda':return comandaPicker();case 'mesa':return mesaPicker();case 'cliente':return clientePicker();case 'orders':return ordersPicker();
     case 'discount':return discountPicker();case 'surcharge':return surchargePicker();case 'config':return config();case 'help':return openHelp();case 'full':return toggleFull();
     case 'exit':if(document.fullscreenElement)document.exitFullscreen?.();return go('pedidos-lanchonete/listar');
     case 'fee':s.feeOn=t.checked;draw();return;
     case 'launch':return save('Aberto',t);case 'finish':return save('Recebido',t);
     case 'conference':return printConference();
     case 'clear':s=fresh();draw();return;
    }
   });
   host.addEventListener('input',e=>{if(e.target.id==='px-given'){s.given=e.target.value;change();}});
   host.addEventListener('change',e=>{if(e.target.dataset?.qty)setQty(e.target.dataset.qty,e.target.value);});
   host.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.dataset?.qty){e.preventDefault();e.target.blur();}});
   host.addEventListener('focusin',e=>{if(e.target.dataset?.qty)e.target.select();});
   host.querySelector('.px-mobile-bar').onclick=()=>host.querySelector('.px-cart').scrollIntoView({behavior:'smooth',block:'start'});
   const idle=host.querySelector('#px-idle');idle.onclick=wake;
   ['pointerdown','touchstart'].forEach(ev=>host.addEventListener(ev,()=>{if(idle.hidden)arm();},{passive:true}));
   if(!keysBound){document.addEventListener('keydown',onKey);keysBound=true;}
   clearInterval(topTimer);topTimer=setInterval(()=>{if(!document.querySelector('#pdv'))return clearInterval(topTimer);topClock();},15000);
   document.onfullscreenchange=()=>{if(document.querySelector('#pdv'))host.querySelector('.px-bar').innerHTML=topHtml();};
   if(cfg().autoFullscreen&&!document.fullscreenElement)host.addEventListener('pointerdown',()=>{if(!document.fullscreenElement)document.documentElement.requestFullscreen?.().catch(()=>{});},{once:true});
   if(cfg().idleOnOpen&&!s.cart.length&&!s.openId)showIdle();else arm();
  }
 };
}
