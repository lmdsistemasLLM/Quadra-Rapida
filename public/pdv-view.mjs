// PDV da lanchonete: venda no balcão em poucos toques.
// Grava um pedido comum (pedidos-lanchonete); o servidor valida preço, estoque e lançamento no caixa.
export function createPdv({api,apiBase,esc,money,state,all,get,toast,refresh,pageHeader,go,canEdit}){
 const PAY=['Dinheiro','Pix','Cartão de débito','Cartão de crédito'];
 let cart=[],category='',search='',pay='Dinheiro',covers={},coversLoaded=false;
 const products=()=>all('produtos-lanchonete').filter(p=>p.status!=='Inativo').sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt-BR'));
 const qtyIn=id=>cart.find(x=>x.productId===id)?.quantity||0;
 const total=()=>cart.reduce((s,x)=>s+(Number(get('produtos-lanchonete',x.productId)?.value)||0)*x.quantity,0);
 const initials=name=>String(name||'?').split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase();
 function add(id,amount=1){
  const p=get('produtos-lanchonete',id);if(!p)return;
  const line=cart.find(x=>x.productId===id),next=(line?.quantity||0)+amount;
  if(amount>0&&next>Number(p.stock||0))return toast(`Estoque insuficiente de ${p.name} (${Number(p.stock||0)} disponível).`,true);
  if(next<=0)cart=cart.filter(x=>x.productId!==id);else if(line)line.quantity=next;else cart.push({productId:id,quantity:next});
  draw();
 }
 function grid(){
  const term=search.trim().toLowerCase();
  const list=products().filter(p=>(!category||p.categoryId===category)&&(!term||String(p.name).toLowerCase().includes(term)||String(p.barcode||'')===term));
  if(!list.length)return '<div class="pdv-empty">Nenhum produto encontrado. Cadastre produtos em Lanchonete › Produtos.</div>';
  return list.map(p=>{const stock=Number(p.stock||0),inCart=qtyIn(p.id),out=stock<=0;return `<button type="button" class="pdv-product${out?' is-out':''}" data-add="${esc(p.id)}" ${out?'disabled':''} aria-label="Adicionar ${esc(p.name)}">${covers[p.id]?`<img src="${esc(apiBase)}/photos/file/${esc(covers[p.id])}" alt="" loading="lazy">`:`<span class="pdv-initials">${esc(initials(p.name))}</span>`}<span class="pdv-name">${esc(p.name)}</span><span class="pdv-price">${money(p.value)}</span><span class="pdv-stock">${out?'Sem estoque':`Estoque: ${stock}`}</span>${inCart?`<span class="pdv-badge">${inCart}</span>`:''}</button>`;}).join('');
 }
 function cartHtml(){
  if(!cart.length)return '<div class="pdv-cart-empty"><i class="fas fa-basket-shopping" aria-hidden="true"></i><p>Toque nos produtos para montar a venda.</p></div>';
  return `<ul class="pdv-lines">${cart.map(x=>{const p=get('produtos-lanchonete',x.productId);return `<li><div><b>${esc(p?.name)}</b><small>${money(p?.value)} cada</small></div><div class="pdv-qty"><button type="button" data-minus="${esc(x.productId)}" aria-label="Diminuir ${esc(p?.name)}">−</button><span>${x.quantity}</span><button type="button" data-plus="${esc(x.productId)}" aria-label="Aumentar ${esc(p?.name)}">+</button></div><strong>${money((Number(p?.value)||0)*x.quantity)}</strong></li>`;}).join('')}</ul>`;
 }
 function draw(){
  const host=document.querySelector('#pdv');if(!host)return;
  host.querySelector('.pdv-grid').innerHTML=grid();
  host.querySelector('.pdv-cart-body').innerHTML=cartHtml();
  host.querySelector('#pdv-total').textContent=money(total());
  {const n=cart.reduce((s,x)=>s+x.quantity,0);host.querySelector('#pdv-count').textContent=n+(n===1?' item':' itens');}
  host.querySelectorAll('[data-sell]').forEach(b=>b.disabled=!cart.length||!canEdit());
  const bar=host.querySelector('#pdv-mobile-bar'),count=cart.reduce((s,x)=>s+x.quantity,0);bar.hidden=!count;host.querySelector('#pdv-mobile-count').textContent=count+(count===1?' item':' itens');host.querySelector('#pdv-mobile-total').textContent=money(total());
  change();
  host.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>add(b.dataset.add,1));
  host.querySelectorAll('[data-plus]').forEach(b=>b.onclick=()=>add(b.dataset.plus,1));
  host.querySelectorAll('[data-minus]').forEach(b=>b.onclick=()=>add(b.dataset.minus,-1));
 }
 function change(){
  const box=document.querySelector('#pdv-cash');if(!box)return;box.hidden=pay!=='Dinheiro';
  const given=Number(String(document.querySelector('#pdv-given')?.value||'').replace(/\./g,'').replace(',','.'))||0,diff=given-total();
  const out=document.querySelector('#pdv-change');out.textContent=given?(diff>=0?'Troco: '+money(diff):'Faltam '+money(-diff)):'';out.classList.toggle('is-short',given>0&&diff<0);
 }
 function page(){
  const cats=all('categorias-produtos-lanchonete').filter(c=>c.status!=='Inativo'&&products().some(p=>p.categoryId===c.id));
  const tables=all('mesas-lanchonete').filter(t=>t.status!=='Inativa'),clients=all('clientes').slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt-BR'));
  const actions=[{label:'Lista de Pedidos',icon:'fas fa-list',route:'pedidos-lanchonete/listar'}];
  return pageHeader('pedidos-lanchonete','PDV · Venda no balcão',actions)+`<section id="pdv" class="pdv">
<div class="pdv-catalog"><div class="pdv-tools"><label class="pdv-search"><i class="fas fa-search" aria-hidden="true"></i><input id="pdv-search" type="search" placeholder="Buscar produto ou código de barras" aria-label="Buscar produto ou código de barras" autocomplete="off"></label><div class="pdv-cats" role="tablist"><button type="button" role="tab" data-cat="" aria-selected="true">Todos</button>${cats.map(c=>`<button type="button" role="tab" data-cat="${esc(c.id)}" aria-selected="false">${esc(c.name)}</button>`).join('')}</div></div><div class="pdv-grid"></div></div>
<aside class="pdv-cart" aria-label="Venda atual"><div class="pdv-cart-head"><h2>Venda atual</h2><span id="pdv-count">0 itens</span></div><div class="pdv-cart-body"></div>
<div class="pdv-cart-foot"><div class="pdv-who"><label>Mesa / Comanda<select id="pdv-table"><option value="">Balcão</option>${tables.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}${t.status==='Ocupada'?' (ocupada)':''}</option>`).join('')}</select></label><label>Cliente<select id="pdv-client"><option value="">Não identificado</option>${clients.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label></div>
<div class="pdv-pay" role="radiogroup" aria-label="Forma de pagamento">${PAY.map(p=>`<button type="button" data-pay="${esc(p)}" aria-pressed="${p===pay}">${esc(p)}</button>`).join('')}</div>
<div id="pdv-cash" class="pdv-cash"><label>Valor recebido<input id="pdv-given" inputmode="decimal" placeholder="0,00" autocomplete="off"></label><span id="pdv-change"></span></div>
<div class="pdv-total"><span>Total</span><strong id="pdv-total">R$ 0,00</strong></div>
<div class="pdv-buttons"><button type="button" class="pdv-open" data-sell="Aberto" disabled>Deixar em aberto</button><button type="button" class="pdv-finish" data-sell="Recebido" disabled><i class="fas fa-check" aria-hidden="true"></i> Receber e finalizar</button></div>
<button type="button" id="pdv-clear" class="pdv-clear">Limpar venda</button></div></aside><button type="button" class="pdv-mobile-bar" id="pdv-mobile-bar" hidden><span id="pdv-mobile-count">0 itens</span><span>Ver venda <strong id="pdv-mobile-total">R$ 0,00</strong></span></button></section>`;
 }
 async function sell(status,button){
  if(!cart.length)return;button.disabled=true;
  const tableId=document.querySelector('#pdv-table').value,customerId=document.querySelector('#pdv-client').value;
  const body={tableId,customerId,date:new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}),items:cart.map(x=>({productId:x.productId,quantity:x.quantity})),status,notes:status==='Recebido'?'Venda no PDV · '+pay:'Venda no PDV · pagamento em aberto'};
  try{const value=total();await api('/records/pedidos-lanchonete',{method:'POST',body});cart=[];document.querySelector('#pdv-given').value='';await refresh();
   if(document.querySelector('#pdv')){document.querySelector('#pdv-client').value='';draw();}
   toast(status==='Recebido'?`Venda de ${money(value)} recebida (${pay}).`:`Pedido de ${money(value)} lançado em aberto. Receba depois pela Lista de Pedidos.`);
  }catch(error){toast(error.message,true);button.disabled=false;}
 }
 async function loadCovers(){
  try{covers=await api('/photos/produtos-lanchonete')||{};}catch{covers={};}
  coversLoaded=true;if(document.querySelector('#pdv'))draw();
 }
 return {
  page,
  bind(){
   const host=document.querySelector('#pdv');if(!host)return;
   draw();if(!coversLoaded)loadCovers();
   const input=host.querySelector('#pdv-search');input.value=search;
   input.oninput=()=>{search=input.value;draw();};
   input.onkeydown=e=>{if(e.key!=='Enter')return;e.preventDefault();const code=input.value.trim();const hit=products().find(p=>p.barcode&&String(p.barcode)===code)||(products().filter(p=>String(p.name).toLowerCase().includes(code.toLowerCase())).length===1?products().find(p=>String(p.name).toLowerCase().includes(code.toLowerCase())):null);if(hit){add(hit.id,1);input.value='';search='';draw();}};
   host.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{category=b.dataset.cat;host.querySelectorAll('[data-cat]').forEach(x=>x.setAttribute('aria-selected',String(x===b)));draw();});
   host.querySelectorAll('[data-pay]').forEach(b=>b.onclick=()=>{pay=b.dataset.pay;host.querySelectorAll('[data-pay]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));change();});
   host.querySelector('#pdv-given').oninput=change;
   host.querySelectorAll('[data-sell]').forEach(b=>b.onclick=()=>sell(b.dataset.sell,b));
   host.querySelector('#pdv-mobile-bar').onclick=()=>host.querySelector('.pdv-cart').scrollIntoView({behavior:'smooth',block:'start'});
   host.querySelector('#pdv-clear').onclick=()=>{cart=[];draw();};
  }
 };
}
