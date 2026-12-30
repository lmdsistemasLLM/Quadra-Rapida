// Importação de produtos e adicionais (Excel ou CSV): escolhe o arquivo, confere e só então grava.
import {readSheets} from '/import-view.mjs';
import {PRODUCT_FIELDS,guessProductMapping,buildProducts,buildGroups,isGroupTable} from '/product-import.mjs';

const LISTS=['groups','addons','complements','removals','flavors'];
const ACTIONS={novo:['Novo','ok'],completado:['Atualizar','info'],existente:['Sem mudança','muted'],erro:['Erro','bad']};
const many=(n,one,more)=>`${n} ${n===1?one:more}`;

export function createProductImportUI({api,apiBase,esc,money,toast,refresh,pageHeader,canEdit}){
 let table=null,mapping=[],groups=[],exported=false;
 const page=()=>pageHeader('produtos-lanchonete','Planilha de produtos',[{label:'Lista de Produtos',icon:'fas fa-list',route:'produtos-lanchonete/listar'},{label:'Adicionais',icon:'fas fa-layer-group',route:'grupos-complementos/listar'}])+`<section class="import-wizard">
<div class="iw-step"><span class="iw-num">1</span><div><h2>Baixe a planilha</h2><p>A exportação já vem com os nomes, tamanhos, preços e adicionais cadastrados. Mude o que quiser e envie de volta. Se ainda não tem produtos, use o modelo.</p>
<div class="iw-row"><a id="iw-export" class="legacy-button" href="${esc(apiBase)}/products/sheet" download><i class="fas fa-file-arrow-down" aria-hidden="true"></i>&nbsp;Exportar meus produtos</a><a id="iw-template" class="cc-btn" href="/modelo-produtos.xlsx" download="modelo-produtos.xlsx"><i class="fas fa-download" aria-hidden="true"></i> Baixar modelo do Excel</a></div></div></div>
<div class="iw-step"><span class="iw-num">2</span><div><h2>Envie a planilha</h2><p>Aceita a planilha do Excel (<b>.xlsx</b>) e arquivo CSV. Você confere tudo antes de gravar.</p>
<div class="iw-row"><label class="iw-file"><input id="iw-file" type="file" accept=".xlsx,.csv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"><i class="fas fa-file-arrow-up" aria-hidden="true"></i><span id="iw-file-name">Selecionar planilha</span></label></div>
<details class="iw-help"><summary>Como preencher adicionais e retiradas</summary><ul>
<li><b>Aba Adicionais:</b> escreva cada grupo uma vez, com um item por linha. Ex.: grupo <code>Adicionais de lanche</code>, item <code>Bacon</code>, preço <code>4,00</code>.</li>
<li><b>Aba Produtos:</b> na coluna <b>grupos</b>, escreva só o nome dos grupos que o produto usa: <code>Adicionais de lanche | Retiradas de lanche</code>. Valem também os grupos já cadastrados no sistema.</li>
<li><b>Tamanhos:</b> repita o nome do produto em outra linha, com o tamanho e o preço dele.</li>
<li><b>Setor:</b> escreva Cozinha ou Bar para o pedido sair na impressora de preparo.</li>
<li><b>Estoque em branco:</b> o produto não controla estoque.</li></ul></details></div></div>
<div id="iw-map" class="iw-step" hidden></div>
<div id="iw-result" class="iw-step" hidden></div>
<div id="iw-error" class="error" role="alert" hidden></div>
</section>`;
 function showError(message){const n=document.querySelector('#iw-error');n.textContent=message;n.hidden=!message;}
 const products=()=>!table?[]:buildProducts(table.slice(1).map(row=>{const r={};mapping.forEach((field,i)=>{const v=String(row[i]??'').trim();if(field&&v)r[field]=r[field]?r[field]+(LISTS.includes(field)?' | ':' ')+v:v;});return r;}));
 const stale=()=>{document.querySelector('#iw-result').hidden=true;};
 function columnsHtml(){
  const [header,...rows]=table,body=rows.filter(r=>r.some(v=>String(v).trim()));
  return `<p>${many(body.length,'linha','linhas')} de produtos. Ajuste para onde vai cada coluna; use "Ignorar" no que não interessa.</p>
<div class="iw-table-wrap"><table class="iw-map-table iw-mapping"><thead><tr><th>Coluna do arquivo</th><th>Exemplo</th><th>Vai para</th></tr></thead><tbody>${header.map((h,i)=>`<tr><td><b>${esc(h||'(sem título)')}</b></td><td class="iw-sample">${esc(body.map(r=>r[i]||'').filter(Boolean).slice(0,2).join(' · ')||'—')}</td><td><select data-map="${i}" aria-label="Destino da coluna ${esc(h)}"><option value="">Ignorar</option>${PRODUCT_FIELDS.map(([k,l])=>`<option value="${k}" ${mapping[i]===k?'selected':''}>${esc(l)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>`;
 }
 function drawMap(){
  const box=document.querySelector('#iw-map');box.hidden=false;
  box.innerHTML=`<span class="iw-num">3</span><div><h2>${table?'Confira as colunas':'Confira os adicionais'}</h2>
${groups.length?`<p>${many(groups.length,'grupo','grupos')} de adicionais: <b>${groups.map(g=>esc(g.name)).join(', ')}</b>.</p>`:''}${table?columnsHtml():''}
<label class="checkline iw-update"><input type="checkbox" id="iw-update" checked> Se o produto ou o grupo já existir, incluir o que falta nele.</label>
<label class="checkline iw-update"><input type="checkbox" id="iw-overwrite" ${exported?'checked':''}> Atualizar também os preços e os dados que estiverem diferentes na planilha. Célula em branco não muda nada, e o estoque de quem já existe não muda por aqui.</label>
<div class="iw-row"><button type="button" id="iw-check" class="legacy-button"><i class="fas fa-magnifying-glass" aria-hidden="true"></i>&nbsp;Conferir antes de importar</button></div></div>`;
  box.querySelectorAll('[data-map]').forEach(s=>s.onchange=()=>{mapping[Number(s.dataset.map)]=s.value;stale();});
  const fill=box.querySelector('#iw-update'),over=box.querySelector('#iw-overwrite');
  fill.onchange=()=>{if(!fill.checked)over.checked=false;stale();};over.onchange=()=>{if(over.checked)fill.checked=true;stale();};
  box.querySelector('#iw-check').onclick=e=>run(true,e.currentTarget);
 }
 // O servidor aceita até 256 KB por envio: manda os produtos em lotes. Os grupos vão em todos,
 // porque a conferência de cada lote é desfeita; o resultado deles conta uma vez.
 async function send(list,dryRun,update,overwrite){
  const totals={novo:0,completado:0,existente:0,erro:0},rows=[],size=x=>new Blob([JSON.stringify(x)]).size,base=size(groups);let addons=null;
  if(base>150000)throw new Error('Há adicionais demais no arquivo. Divida em dois.');
  for(let i=0;i<list.length||!addons;){
   const part=[];let bytes=base;while(i<list.length&&part.length<200&&(!part.length||bytes+size(list[i])<200000)){bytes+=size(list[i]);part.push(list[i++]);}
   const result=await api('/products/import',{method:'POST',body:{records:part,groups,dryRun,update,overwrite}});
   for(const k of Object.keys(totals))totals[k]+=result.totals[k]||0;rows.push(...result.rows);addons||=result.groups;
  }
  return{totals,rows,groups:addons};
 }
 async function run(dryRun,button){
  showError('');
  if(table&&!mapping.includes('name'))return showError('Indique qual coluna tem o nome do produto.');
  const list=products();if(!list.length&&!groups.length)return showError('O arquivo não tem linhas de produtos.');
  if(list.length>3000)return showError('Importe até 3.000 produtos por arquivo. Divida o arquivo em partes.');
  const update=document.querySelector('#iw-update').checked,overwrite=document.querySelector('#iw-overwrite').checked;button.disabled=true;
  try{
   const result=await send(list,dryRun,update,overwrite);
   if(!dryRun)await refresh();
   drawResult(result,dryRun);
   if(!dryRun)toast('Importação concluída.');
  }catch(error){showError(error.message);}
  finally{button.disabled=false;}
 }
 const totalsHtml=(t,preview)=>`<div class="iw-totals"><span class="ok"><b>${t.novo}</b> ${preview?'novos':'importados'}</span><span class="info"><b>${t.completado}</b> ${preview?'a atualizar':'atualizados'}</span><span class="muted"><b>${t.existente}</b> sem mudança</span><span class="bad"><b>${t.erro}</b> com erro</span></div>`;
 const show=(c,v)=>c.money?money(v):v;
 const changesHtml=list=>`<ul class="iw-changes">${list.map(c=>`<li>${esc(c.label)}: ${c.from===''?'':`<s>${esc(show(c,c.from))}</s> <i class="fas fa-arrow-right" aria-label="para"></i> `}<b>${esc(show(c,c.to))}</b></li>`).join('')}</ul>`;
 const order=['erro','completado','novo','existente'];
 const tableHtml=(label,rows,detail)=>{const shown=[...rows].sort((a,b)=>order.indexOf(a.action)-order.indexOf(b.action)||a.line-b.line).slice(0,300);
  return `<div class="iw-table-wrap"><table class="iw-map-table"><thead><tr><th>Linha</th><th>${label}</th><th>Situação</th><th>Detalhe</th></tr></thead><tbody>${shown.map(r=>`<tr><td>${r.line}</td><td>${esc(r.name||'—')}</td><td><span class="iw-tag ${ACTIONS[r.action][1]}">${ACTIONS[r.action][0]}</span></td><td>${r.changes?changesHtml(r.changes):esc(detail(r))}</td></tr>`).join('')}</tbody></table></div>${rows.length>shown.length?`<p class="iw-note">Mostrando ${shown.length} de ${rows.length}.</p>`:''}`;};
 const productDetail=r=>r.message||(r.fields?'Inclui: '+r.fields.join(', '):r.detail||(r.action==='existente'?'Nada a incluir':'Produto simples'));
 function drawResult(result,preview){
  const box=document.querySelector('#iw-result'),t=result.totals,g=result.groups.totals,both=result.groups.rows.length&&result.rows.length;box.hidden=false;
  const todo=[g.novo+g.completado?many(g.novo+g.completado,'grupo','grupos'):'',t.novo+t.completado?many(t.novo+t.completado,'produto','produtos'):''].filter(Boolean).join(' e ');
  box.innerHTML=`<span class="iw-num">${preview?4:'✓'}</span><div><h2>${preview?'Confira antes de gravar':'Importação concluída'}</h2>
${result.groups.rows.length?`<h3 class="iw-sub">Adicionais</h3>${totalsHtml(g,preview)}${tableHtml('Grupo',result.groups.rows,r=>r.message||'Nada a incluir')}`:''}
${result.rows.length?`${both?'<h3 class="iw-sub">Produtos</h3>':''}${totalsHtml(t,preview)}${tableHtml('Produto',result.rows,productDetail)}`:''}
${preview?(t.erro+g.erro?'<p class="iw-note">O que está com erro não é importado. Corrija no arquivo e envie de novo, ou importe o restante agora.</p>':'')+`<div class="iw-row">${todo&&canEdit()?`<button type="button" id="iw-go" class="legacy-button"><i class="fas fa-file-import" aria-hidden="true"></i>&nbsp;Gravar ${todo}</button>`:'<p class="iw-note">Nada para mudar.</p>'}</div>`:`<div class="iw-row"><a class="legacy-button" href="#${result.rows.length?'produtos-lanchonete':'grupos-complementos'}/listar">Ver ${result.rows.length?'produtos':'adicionais'}</a></div>`}</div>`;
  box.querySelector('#iw-go')?.addEventListener('click',e=>run(false,e.currentTarget));
  box.scrollIntoView({behavior:'smooth',block:'start'});
 }
 async function load(file){
  const sheets=await readSheets(file);
  if(!sheets.length)throw new Error('O arquivo precisa da linha de títulos e ao menos um produto.');
  const addons=sheets.filter(s=>isGroupTable(s.rows[0])),others=sheets.filter(s=>!addons.includes(s));
  groups=addons.flatMap(s=>buildGroups(s.rows));
  table=(others.find(s=>guessProductMapping(s.rows[0]).includes('name'))||(addons.length?null:others[0]))?.rows||null;
  if(table&&groups.length&&!table.slice(1).some(r=>r.some(v=>String(v).trim())))table=null;
  if(!table&&!groups.length)throw new Error('Preencha a aba Produtos ou a aba Adicionais.');
  mapping=table?guessProductMapping(table[0]):[];
  exported=mapping.includes('id')||groups.some(g=>g.id);
 }
 return{page,bind(){
  table=null;mapping=[];groups=[];exported=false;
  document.querySelector('#iw-file').onchange=async e=>{
   showError('');stale();const file=e.target.files[0];if(!file)return;document.querySelector('#iw-file-name').textContent=file.name;
   try{await load(file);drawMap();}
   catch(error){document.querySelector('#iw-map').hidden=true;showError(error.message);}
   e.target.value='';// permite enviar o mesmo arquivo de novo depois de corrigir
  };
 }};
}
