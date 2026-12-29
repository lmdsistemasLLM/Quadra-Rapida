// Cadastro de produto (simples, com tamanhos ou montável) e de grupos de complementos.
const uid=()=>crypto.randomUUID();
const num=v=>{const n=Number(String(v??'').replace(/\./g,'').replace(',','.'));return Number.isFinite(n)?n:0;};
const brl=n=>(Math.round(Number(n||0)*100)/100).toFixed(2).replace('.',',');

export function createCatalogUI({api,esc,money,icon,toast,refresh,pageHeader,go,all,get,canEdit,mountPhotos,dialog,apiBase}){
 // ---------- Grupo de complementos ----------
 function groupForm(row){
  const g={name:row.name||'',kind:row.kind||'Complementos',min:row.min??0,max:row.max??1,repeat:row.repeat==='Sim'||row.repeat===true,pricing:row.pricing||'maior',status:row.status||'Ativo',items:(row.items||[]).map(x=>({...x}))};
  if(!g.items.length)g.items=[{id:uid(),name:'',price:0,available:true}];
  return g;
 }
 function groupHtml(g,{modal=false,usedBy=[]}={}){
  const flavors=g.kind==='Sabores',removal=g.kind==='Retiradas',what=flavors?'sabor':removal?'ingrediente':'item';
  return `<form id="group-form" class="cv-form">${modal?`<div class="dialog-header"><h2>${icon('fas fa-layer-group')} Novo grupo de adicionais</h2><button type="button" class="icon" data-close aria-label="Fechar">×</button></div>`:''}
<section class="cv-card"><div class="cv-head"><span class="cv-num">1</span><h3>Grupo</h3></div>
<div class="cv-grid2"><label class="cv-f">Nome do grupo<input name="name" required maxlength="80" value="${esc(g.name)}" placeholder="${removal?'Ex.: Retirar do lanche':'Ex.: Frutas, Cobertura, Sabores'}"></label>
<div class="cv-f">Tipo<div class="cv-seg" role="radiogroup"><button type="button" data-gkind="Complementos" aria-pressed="${!flavors&&!removal}">${icon('fas fa-plus')} Complementos</button><button type="button" data-gkind="Sabores" aria-pressed="${flavors}">${icon('fas fa-pizza-slice')} Sabores</button><button type="button" data-gkind="Retiradas" aria-pressed="${removal}">${icon('fas fa-minus')} Retiradas</button></div></div></div>
<div class="cv-grid4">${removal?'':`<label class="cv-f">Mínimo de escolhas<input name="min" type="number" min="0" max="50" value="${esc(g.min)}"><small>0 = opcional</small></label><label class="cv-f">Máximo de escolhas<input name="max" type="number" min="1" max="50" value="${esc(g.max)}"><small>${flavors?'O tamanho pode limitar (ex.: G até 3)':'Quantas opções o cliente pode marcar'}</small></label>
`}${removal?'':flavors?`<label class="cv-f">Vários sabores cobram<select name="pricing"><option value="maior" ${g.pricing==='maior'?'selected':''}>Pelo sabor mais caro</option><option value="media" ${g.pricing==='media'?'selected':''}>Pela média dos sabores</option></select></label>`:`<label class="cv-f">Pode repetir o item<select name="repeat"><option value="Não">Não</option><option value="Sim" ${g.repeat?'selected':''}>Sim (ex.: 2× bacon)</option></select></label>`}
<label class="cv-f">Situação<select name="status"><option ${g.status==='Ativo'?'selected':''}>Ativo</option><option ${g.status==='Inativo'?'selected':''}>Inativo</option></select></label></div>
<p class="cv-hint">${removal?'<span class="cv-tag opt">Opcional</span> escreva os ingredientes que já vêm no produto. No PDV o atendente marca o que o cliente não quer, sem mudar o preço, e a cozinha recebe em destaque.':`${g.min>0?`<span class="cv-tag req">Obrigatório</span> o cliente escolhe ${g.min===g.max?g.min:`de ${g.min} a ${g.max}`}.`:`<span class="cv-tag opt">Opcional</span> o cliente escolhe até ${g.max}.`} ${flavors?'O preço de cada sabor soma ao preço do tamanho.':''}`}</p></section>
<section class="cv-card"><div class="cv-head"><span class="cv-num">2</span><h3>${flavors?'Sabores':removal?'Ingredientes que podem ser retirados':'Itens'}</h3><span class="cv-muted">${flavors?'Valor a mais do sabor (0 = sem acréscimo)':removal?'':'Preço 0 = grátis'}</span></div>
<div class="cv-items">${g.items.map((it,i)=>`<div class="cv-item${removal?' no-price':''}"><div class="cv-move"><button type="button" data-up="${i}" aria-label="Subir" ${i?'':'disabled'}>${icon('fas fa-chevron-up')}</button><button type="button" data-down="${i}" aria-label="Descer" ${i<g.items.length-1?'':'disabled'}>${icon('fas fa-chevron-down')}</button></div><input data-iname="${i}" value="${esc(it.name)}" placeholder="${flavors?'Ex.: Calabresa':removal?'Ex.: Cebola':'Ex.: Morango'}" aria-label="Nome do item ${i+1}" maxlength="80">${removal?'':`<label class="cv-money"><span>+ R$</span><input data-iprice="${i}" inputmode="decimal" value="${esc(brl(it.price))}" aria-label="Preço do item ${i+1}"></label>`}<button type="button" class="cv-avail ${it.available===false?'off':''}" data-iavail="${i}">${it.available===false?'Em falta':'Disponível'}</button><button type="button" class="cv-del" data-idel="${i}" aria-label="Remover item ${i+1}">${icon('fas fa-trash')}</button></div>`).join('')}</div>
<button type="button" class="cv-ghost" data-iadd>${icon('fas fa-plus')} Adicionar ${what}</button></section>
${usedBy.length?`<p class="cv-hint">${icon('fas fa-link')} Usado em: ${usedBy.map(p=>esc(p.name)).join(', ')}</p>`:''}
<div class="error" id="group-error" role="alert" hidden></div>
<div class="cv-actions">${modal?'<button type="button" class="cv-btn" data-close>Cancelar</button>':''}<button class="cv-btn pri" type="submit">${icon('fas fa-check')} ${row_id(g)?'Gravar alterações':'Gravar grupo'}</button></div></form>`;
 }
 const row_id=g=>!!g.id;
 function mountGroup(host,row,{modal=false,onSaved}={}){
  const g=groupForm(row);g.id=row.id;
  const usedBy=row.id?all('produtos-lanchonete').filter(p=>(p.groups||[]).includes(row.id)):[];
  const read=()=>{const form=host.querySelector('#group-form');const fd=new FormData(form);g.name=fd.get('name');if(fd.has('min')){g.min=Number(fd.get('min')||0);g.max=Number(fd.get('max')||1);}g.status=fd.get('status');if(fd.has('pricing'))g.pricing=fd.get('pricing');if(fd.has('repeat'))g.repeat=fd.get('repeat')==='Sim';
   host.querySelectorAll('[data-iname]').forEach(x=>g.items[x.dataset.iname].name=x.value);host.querySelectorAll('[data-iprice]').forEach(x=>g.items[x.dataset.iprice].price=num(x.value));};
  let drawing=false;const draw=()=>{if(drawing)return;drawing=true;try{host.innerHTML=groupHtml(g,{modal,usedBy});bind();}finally{drawing=false;}};
  function bind(){
   const form=host.querySelector('#group-form');
   form.querySelectorAll('[data-gkind]').forEach(b=>b.onclick=()=>{read();g.kind=b.dataset.gkind;if(g.kind==='Sabores'&&!row.id&&g.min===0)g.min=1;draw();});
   form.querySelectorAll('input[name=min],input[name=max]').forEach(x=>x.onchange=()=>{read();draw();});
   form.querySelector('[data-iadd]').onclick=()=>{read();g.items.push({id:uid(),name:'',price:0,available:true});draw();host.querySelectorAll('[data-iname]')[g.items.length-1]?.focus();};
   form.querySelectorAll('[data-idel]').forEach(b=>b.onclick=()=>{read();g.items.splice(Number(b.dataset.idel),1);if(!g.items.length)g.items.push({id:uid(),name:'',price:0,available:true});draw();});
   form.querySelectorAll('[data-iavail]').forEach(b=>b.onclick=()=>{read();const it=g.items[b.dataset.iavail];it.available=it.available===false;draw();});
   form.querySelectorAll('[data-up],[data-down]').forEach(b=>b.onclick=()=>{read();const i=Number(b.dataset.up??b.dataset.down),j=b.dataset.up!=null?i-1:i+1;[g.items[i],g.items[j]]=[g.items[j],g.items[i]];draw();});
   form.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>dialog.close());
   form.onsubmit=async e=>{e.preventDefault();read();const btn=e.submitter;btn.disabled=true;
    const body={name:g.name,kind:g.kind,min:g.min,max:g.max,repeat:g.repeat?'Sim':'Não',pricing:g.pricing,status:g.status,items:g.items.filter(x=>String(x.name).trim()).map(x=>({id:x.id,name:x.name,price:x.price,available:x.available!==false}))};
    try{const saved=await api('/records/grupos-complementos'+(row.id?'/'+row.id:''),{method:row.id?'PUT':'POST',body});await refresh();if(onSaved)onSaved(saved);else{toast('Grupo salvo.');go('grupos-complementos/listar');}}
    catch(error){const n=host.querySelector('#group-error');n.textContent=error.message;n.hidden=false;btn.disabled=false;}};
  }
  draw();
 }
 function groupPage(row){return pageHeader('grupos-complementos',row.id?'Alterar grupo de adicionais':'Novo grupo de adicionais')+'<div id="cv-group" class="cv-page cv-narrow"></div>';}

 // ---------- Produto ----------
 const groupSummary=g=>`${g.min>0?'<span class="cv-tag req">Obrigatório</span>':'<span class="cv-tag opt">Opcional</span>'}<span class="cv-tag">${g.kind==='Sabores'?'sabores':g.kind==='Retiradas'?'retiradas':g.min===g.max?`escolher ${g.max}`:`mín. ${g.min} · máx. ${g.max}`}</span>`;
 function productState(row){
  const kind=row.kind||'Simples';
  return{kind,name:row.name||'',categoryId:row.categoryId||'',supplierId:row.supplierId||'',description:row.description||'',barcode:row.barcode||'',value:row.value??'',cost:row.cost??'',stock:row.stock??0,minimum:row.minimum??0,stockControl:row.stockControl||(kind==='Simples'?'Sim':'Não'),sector:row.sector||'Nenhum',status:row.status||'Ativo',notes:row.notes||'',
   variants:(row.variants||[]).map(v=>({...v})),groups:[...(row.groups||[])],hidden:JSON.parse(JSON.stringify(row.hiddenItems||{}))};
 }
 function productHtml(p,row){
  const cats=all('categorias-produtos-lanchonete'),sups=all('fornecedores-lanchonete'),groups=all('grupos-complementos').filter(g=>g.status!=='Inativo').sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
  const hasFlavors=p.groups.some(id=>get('grupos-complementos',id)?.kind==='Sabores');
  const kinds=[['Simples','fas fa-bottle-water','Um preço só. Ex.: água, refrigerante, cerveja.'],['Tamanhos','fas fa-ruler','Cada tamanho ou sabor tem o seu preço. Ex.: suco 300/500 ml.'],['Montável','fas fa-bowl-food','Tamanho + complementos. Ex.: açaí, lanche, pizza com sabores.']];
  const activeVariants=p.variants.filter(v=>v.active!==false),from=activeVariants.length?Math.min(...activeVariants.map(v=>num(v.price))):num(p.value);
  return `<form id="record-form" class="cv-form"><div class="cv-pf"><div class="cv-main">
<section class="cv-card"><div class="cv-head"><span class="cv-num">1</span><h3>Dados do produto</h3></div>
<div class="cv-photo-slot"></div>
<div class="cv-grid2"><label class="cv-f">Nome do produto *<input name="name" required maxlength="120" value="${esc(p.name)}" placeholder="Ex.: Açaí na tigela"></label><label class="cv-f">Categoria<select name="categoryId"><option value="">Sem categoria</option>${cats.map(c=>`<option value="${esc(c.id)}" ${c.id===p.categoryId?'selected':''}>${esc(c.name)}</option>`).join('')}</select></label></div>
<label class="cv-f">Descrição <small>aparece no PDV</small><textarea name="description" maxlength="500" rows="2" placeholder="Ex.: Açaí cremoso batido na hora.">${esc(p.description)}</textarea></label>
<div class="cv-grid4 cv-grid5"><label class="cv-f">Código de barras / SKU<input name="barcode" value="${esc(p.barcode)}" maxlength="60"></label><label class="cv-f">Fornecedor<select name="supplierId"><option value="">Nenhum</option>${sups.map(c=>`<option value="${esc(c.id)}" ${c.id===p.supplierId?'selected':''}>${esc(c.name)}</option>`).join('')}</select></label><label class="cv-f">Controlar estoque<select name="stockControl"><option value="Sim" ${p.stockControl==='Sim'?'selected':''}>Sim</option><option value="Não" ${p.stockControl==='Não'?'selected':''}>Não (preparado na hora)</option></select></label><label class="cv-f">Situação<select name="status"><option ${p.status==='Ativo'?'selected':''}>Ativo</option><option ${p.status==='Inativo'?'selected':''}>Inativo</option></select></label><label class="cv-f" title="Itens deste produto saem na impressora da cozinha ou do bar assim que forem lançados">Setor de preparo<select name="sector">${['Nenhum','Cozinha','Bar'].map(x=>`<option ${p.sector===x?'selected':''}>${x}</option>`).join('')}</select></label></div>
${p.stockControl==='Sim'?`<div class="cv-grid4"><label class="cv-f">${row.id?'Estoque atual':'Estoque inicial'}<input name="stock" type="number" min="0" value="${esc(p.stock)}" ${row.id?'disabled title="Ajuste em Lanchonete › Estoque"':''}></label><label class="cv-f">Estoque mínimo<input name="minimum" type="number" min="0" value="${esc(p.minimum)}"></label></div>`:''}
</section>
<section class="cv-card"><div class="cv-head"><span class="cv-num">2</span><h3>Tipo de produto</h3></div><div class="cv-types">${kinds.map(([k,i,d])=>`<button type="button" class="cv-type" data-kind="${k}" aria-pressed="${p.kind===k}"><b>${icon(i)}${k==='Tamanhos'?'Com tamanhos / sabores':k}</b><span>${d}</span></button>`).join('')}</div></section>
${p.kind==='Simples'?`<section class="cv-card"><div class="cv-head"><span class="cv-num">3</span><h3>Preço</h3></div><div class="cv-grid4"><label class="cv-f">Preço de venda (R$) *<input name="value" inputmode="decimal" required value="${esc(p.value===''?'':brl(p.value))}"></label><label class="cv-f">Custo (R$)<input name="cost" inputmode="decimal" value="${esc(p.cost===''?'':brl(p.cost))}"></label></div></section>`:
`<section class="cv-card"><div class="cv-head"><span class="cv-num">3</span><h3>Tamanhos e preços</h3><span class="cv-muted">${p.kind==='Montável'?'Sem tamanhos? Deixe um só (ex.: Único).':''}</span></div>
<div class="cv-table-wrap"><table class="cv-var"><thead><tr><th></th><th>Tamanho / variação</th><th>Preço (R$)</th><th>Custo (R$)</th>${hasFlavors?'<th>Máx. sabores</th>':''}<th>Ativo</th><th></th></tr></thead><tbody>${p.variants.map((v,i)=>`<tr><td class="cv-move"><button type="button" data-vup="${i}" ${i?'':'disabled'} aria-label="Subir">${icon('fas fa-chevron-up')}</button><button type="button" data-vdown="${i}" ${i<p.variants.length-1?'':'disabled'} aria-label="Descer">${icon('fas fa-chevron-down')}</button></td><td><input data-vname="${i}" value="${esc(v.name)}" placeholder="Ex.: 500 ml" maxlength="60" aria-label="Tamanho ${i+1}"></td><td><input data-vprice="${i}" inputmode="decimal" value="${esc(v.price===''?'':brl(v.price))}" aria-label="Preço ${i+1}"></td><td><input data-vcost="${i}" inputmode="decimal" value="${esc(v.cost===''||v.cost==null?'':brl(v.cost))}" aria-label="Custo ${i+1}"></td>${hasFlavors?`<td><input data-vflav="${i}" type="number" min="0" max="8" value="${esc(v.maxFlavors||'')}" placeholder="—" aria-label="Máximo de sabores ${i+1}"></td>`:''}<td><button type="button" class="cv-switch ${v.active===false?'off':''}" data-vact="${i}" aria-label="Ativo"></button></td><td><button type="button" class="cv-del" data-vdel="${i}" aria-label="Remover tamanho ${i+1}">${icon('fas fa-trash')}</button></td></tr>`).join('')}</tbody></table></div>
<button type="button" class="cv-ghost" data-vadd>${icon('fas fa-plus')} Adicionar tamanho</button>${hasFlavors?'<p class="cv-hint">Pizza: em "Máx. sabores" diga quantos sabores cada tamanho aceita (ex.: P 1, M 2, G 3).</p>':''}</section>`}
<section class="cv-card cv-addons"><div class="cv-head"><span class="cv-num">4</span><h3>Adicionais e complementos</h3><span class="cv-muted">${p.kind==='Montável'?'Ao menos um grupo':'Opcional'}</span></div>
${groups.length||p.groups.length?`<p class="cv-hint">Marque os grupos já cadastrados que valem para este produto.</p><div class="cv-pick">${groups.concat(p.groups.filter(id=>!groups.some(g=>g.id===id)).map(id=>get('grupos-complementos',id)).filter(Boolean)).map(g=>`<button type="button" data-gpick="${esc(g.id)}" aria-pressed="${p.groups.includes(g.id)}"><i class="fas ${p.groups.includes(g.id)?'fa-check':'fa-plus'}" aria-hidden="true"></i><span><b>${esc(g.name)}</b><small>${(g.items||[]).slice(0,3).map(x=>esc(x.name)).join(', ')}${(g.items||[]).length>3?` e mais ${g.items.length-3}`:''}</small></span></button>`).join('')}</div>`:'<p class="cv-empty">Nenhum grupo cadastrado ainda. Crie o primeiro e use em todos os produtos.</p>'}
${p.groups.map((id,i)=>{const g=get('grupos-complementos',id);if(!g)return'';const off=p.hidden[id]||[];return `<div class="cv-grp"><div class="cv-grp-h"><div class="cv-move"><button type="button" data-gup="${i}" ${i?'':'disabled'} aria-label="Subir">${icon('fas fa-chevron-up')}</button><button type="button" data-gdown="${i}" ${i<p.groups.length-1?'':'disabled'} aria-label="Descer">${icon('fas fa-chevron-down')}</button></div><h4>${esc(g.name)}</h4>${groupSummary(g)}<span class="cv-sp"></span><button type="button" class="cv-icon" data-grem="${i}" title="Tirar do produto" aria-label="Tirar ${esc(g.name)} do produto">${icon('fas fa-xmark')}</button></div><div class="cv-grp-items">${(g.items||[]).map(it=>{const on=!off.includes(it.id);return `<button type="button" class="${on?'':'is-off'}" data-gitem="${esc(it.id)}" data-gid="${esc(id)}" aria-pressed="${on}">${esc(it.name)} <b>${Number(it.price)?'+ '+money(it.price):g.kind==='Retiradas'?'pode tirar':'grátis'}</b></button>`;}).join('')}</div></div>`;}).join('')}
${p.groups.length?'<p class="cv-hint">Toque em um item para tirar só deste produto. O cadastro do grupo e os outros produtos não mudam.</p>':''}
<div class="cv-row"><button type="button" class="cv-ghost" data-gnew>${icon('fas fa-plus')} Cadastrar novo grupo</button></div></section>
<div class="error" id="form-error" role="alert" hidden></div>
<div class="dialog-footer cv-actions"><a class="cv-btn" href="#produtos-lanchonete/listar">Cancelar</a><button type="submit" class="cv-btn pri">${icon('fas fa-check')} ${row.id?'Gravar alterações':'Gravar produto'}</button></div>
</div>
<aside class="cv-side"><div class="cv-card"><h4 class="cv-cap">Prévia no PDV</h4><div class="cv-pv"><div class="cv-pv-img" id="cv-pv-img">${icon('fas fa-image')}</div><div class="cv-pv-b"><b>${esc(p.name||'Nome do produto')}</b>${activeVariants.length?`<small>${activeVariants.map(v=>esc(v.name||'?')).join(' · ')}</small>`:''}<span class="cv-pv-pr">${activeVariants.length>1||(p.kind!=='Simples'&&p.groups.length)?'a partir de ':''}${money(from)}</span>${p.groups.length?`<span class="cv-row">${'<span class="cv-tag">'+p.groups.length+(p.groups.length>1?' grupos':' grupo')+'</span>'}${p.groups.some(id=>get('grupos-complementos',id)?.min>0)?'<span class="cv-tag req">tem obrigatório</span>':''}</span>`:''}</div></div></div>
<div class="cv-card cv-tip"><h4 class="cv-cap">Dica</h4><p><b>Açaí:</b> tipo Montável, tamanhos 300/500/700 ml e grupos Frutas (até 3), Cobertura (escolher 1) e Adicionais.</p><p><b>Pizza:</b> tamanhos P/M/G com "Máx. sabores" e um grupo do tipo <b>Sabores</b> (meio a meio cobra o mais caro ou a média) + grupo Borda.</p><p><b>Lanche:</b> um grupo Acréscimos (bacon, queijo) e um grupo do tipo <b>Retiradas</b> (cebola, tomate).</p></div></aside>
</div></form>`;
 }
 function mountProduct(host,row){
  const p=productState(row);
  const read=()=>{const form=host.querySelector('#record-form');if(!form)return;const fd=new FormData(form);for(const k of ['name','categoryId','supplierId','description','barcode','stockControl','sector','status'])if(fd.has(k))p[k]=fd.get(k);for(const k of ['value','cost'])if(fd.has(k))p[k]=fd.get(k)===''?'':num(fd.get(k));for(const k of ['stock','minimum'])if(fd.has(k))p[k]=Number(fd.get(k)||0);
   host.querySelectorAll('[data-vname]').forEach(x=>p.variants[x.dataset.vname].name=x.value);host.querySelectorAll('[data-vprice]').forEach(x=>p.variants[x.dataset.vprice].price=x.value===''?'':num(x.value));host.querySelectorAll('[data-vcost]').forEach(x=>p.variants[x.dataset.vcost].cost=x.value===''?'':num(x.value));host.querySelectorAll('[data-vflav]').forEach(x=>p.variants[x.dataset.vflav].maxFlavors=x.value===''?0:Number(x.value));};
  let photoBox=null;
  let drawing=false;const draw=()=>{if(drawing)return;drawing=true;try{drawNow();}finally{drawing=false;}};
  const drawNow=()=>{const keep=photoBox;host.innerHTML=productHtml(p,row);const slot=host.querySelector('.cv-photo-slot');
   if(keep){slot.replaceWith(keep);}else{mountPhotos(host,'produtos-lanchonete',row);photoBox=host.querySelector('.photo-box');if(photoBox)slot.replaceWith(photoBox);}
   bind();preview();};
  const preview=()=>{const box=host.querySelector('#cv-pv-img');const img=photoBox?.querySelector('img');if(box&&img)box.innerHTML=`<img src="${img.src}" alt="">`;};
  // Produto simples ou só com tamanhos que ganha adicionais vira Montável, mantendo o preço.
  function addGroup(id){if(p.kind==='Simples')p.variants=[{id:uid(),name:'Único',price:p.value,cost:p.cost,maxFlavors:0,active:true}];p.kind='Montável';p.groups.push(id);}
  function bind(){
   const form=host.querySelector('#record-form');
   form.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{read();if(b.dataset.kind==='Simples'){if(p.variants.length&&p.value==='')p.value=p.variants[0].price;p.groups=[];}p.kind=b.dataset.kind;if(p.kind!=='Simples'&&!p.variants.length)p.variants=[{id:uid(),name:p.kind==='Montável'?'Único':'',price:p.value===''?'':p.value,cost:p.cost,maxFlavors:0,active:true}];if(p.kind!=='Simples'&&!row.id)p.stockControl=p.kind==='Montável'?'Não':p.stockControl;draw();});
   form.querySelector('select[name=stockControl]').onchange=()=>{read();draw();};
   form.querySelector('[data-vadd]')?.addEventListener('click',()=>{read();p.variants.push({id:uid(),name:'',price:'',cost:'',maxFlavors:0,active:true});draw();host.querySelectorAll('[data-vname]')[p.variants.length-1]?.focus();});
   form.querySelectorAll('[data-vdel]').forEach(b=>b.onclick=()=>{read();p.variants.splice(Number(b.dataset.vdel),1);draw();});
   form.querySelectorAll('[data-vact]').forEach(b=>b.onclick=()=>{read();const v=p.variants[b.dataset.vact];v.active=v.active===false;draw();});
   form.querySelectorAll('[data-vup],[data-vdown]').forEach(b=>b.onclick=()=>{read();const i=Number(b.dataset.vup??b.dataset.vdown),j=b.dataset.vup!=null?i-1:i+1;[p.variants[i],p.variants[j]]=[p.variants[j],p.variants[i]];draw();});
   form.querySelectorAll('[data-gup],[data-gdown]').forEach(b=>b.onclick=()=>{read();const i=Number(b.dataset.gup??b.dataset.gdown),j=b.dataset.gup!=null?i-1:i+1;[p.groups[i],p.groups[j]]=[p.groups[j],p.groups[i]];draw();});
   form.querySelectorAll('[data-grem]').forEach(b=>b.onclick=()=>{read();p.groups.splice(Number(b.dataset.grem),1);draw();});
   form.querySelectorAll('[data-gpick]').forEach(b=>b.onclick=()=>{read();const id=b.dataset.gpick;if(p.groups.includes(id))p.groups=p.groups.filter(x=>x!==id);else addGroup(id);draw();});
   form.querySelectorAll('[data-gitem]').forEach(b=>b.onclick=()=>{read();const id=b.dataset.gid,off=p.hidden[id]||[],item=b.dataset.gitem,all=get('grupos-complementos',id)?.items||[];if(!off.includes(item)&&all.filter(x=>!off.includes(x.id)).length<2){toast('Deixe ao menos um item. Para não usar o grupo, desmarque ele.',true);return;}p.hidden[id]=off.includes(item)?off.filter(x=>x!==item):[...off,item];draw();});
   form.querySelector('[data-gnew]')?.addEventListener('click',()=>{read();dialog.classList.add('cv-dialog');dialog.innerHTML='<div id="cv-group-modal"></div>';mountGroup(dialog.querySelector('#cv-group-modal'),{},{modal:true,onSaved:saved=>{dialog.close();addGroup(saved.id);toast('Grupo criado e incluído no produto.');draw();}});dialog.addEventListener('close',()=>dialog.classList.remove('cv-dialog'),{once:true});dialog.showModal();});
   form.querySelectorAll('input[name=name],[data-vname],[data-vprice],input[name=value]').forEach(x=>x.addEventListener('input',()=>{read();const tmp=document.createElement('div');tmp.innerHTML=productHtml(p,row);host.querySelector('.cv-side').replaceWith(tmp.querySelector('.cv-side'));preview();}));
   form.onsubmit=async e=>{e.preventDefault();read();const btn=e.submitter;btn.disabled=true;
    const body={name:p.name,categoryId:p.categoryId,supplierId:p.supplierId,description:p.description,barcode:p.barcode,stockControl:p.stockControl,sector:p.sector,status:p.status,notes:p.notes,minimum:p.minimum,kind:p.kind,
     value:p.kind==='Simples'?p.value:0,cost:p.kind==='Simples'?p.cost||0:0,
     variants:p.kind==='Simples'?[]:p.variants.map(v=>({id:v.id,name:v.name,price:v.price===''?0:v.price,cost:v.cost===''||v.cost==null?0:v.cost,maxFlavors:v.maxFlavors||0,active:v.active!==false})),
     groups:p.kind==='Simples'?[]:p.groups,hiddenItems:p.kind==='Simples'?{}:p.hidden};
    if(!row.id)body.stock=p.stockControl==='Sim'?p.stock:0;
    try{const saved=await api('/records/produtos-lanchonete'+(row.id?'/'+row.id:''),{method:row.id?'PUT':'POST',body});
     if(!row.id&&saved?.id&&host.pendingPhotos?.length){for(const dataUrl of host.pendingPhotos){try{await api(`/photos/produtos-lanchonete/${saved.id}`,{method:'POST',body:{dataUrl}});}catch(error){toast('Produto salvo, mas uma foto não foi enviada: '+error.message,true);}}host.pendingPhotos.length=0;}
     await refresh();toast('Produto salvo.');go('produtos-lanchonete/listar');}
    catch(error){const n=host.querySelector('#form-error');n.textContent=error.message;n.hidden=false;n.scrollIntoView({block:'nearest'});btn.disabled=false;}};
  }
  draw();
  // A foto carrega depois: atualiza a prévia quando aparecer.
  if(photoBox)new MutationObserver(preview).observe(photoBox,{childList:true,subtree:true});
 }
 function productPage(row){return pageHeader('produtos-lanchonete',row.id?'Editar produto':'Novo produto')+'<div id="cv-product" class="cv-page"></div>';}
 return{
  render(view,route,mode,id){
   if(!canEdit()){view.innerHTML=pageHeader(route)+'<div class="notice">Seu acesso permite apenas consulta.</div>';return;}
   const row=mode==='editar'?get(route,id):{};
   if(mode==='editar'&&!row){view.innerHTML=pageHeader(route)+'<div class="notice">Registro não encontrado.</div>';return;}
   if(route==='grupos-complementos'){view.innerHTML=groupPage(row);mountGroup(view.querySelector('#cv-group'),row);}
   else{view.innerHTML=productPage(row);mountProduct(view.querySelector('#cv-product'),row);}
  }
 };
}
