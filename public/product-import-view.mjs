// Importação de produtos: escolhe o arquivo, confere as colunas, mostra o que vai entrar e só então grava.
import {parseTable,readText} from '/import-view.mjs';
import {PRODUCT_FIELDS,guessProductMapping,buildProducts} from '/product-import.mjs';

const LISTS=['addons','complements','removals','flavors'];
const ACTIONS={novo:['Novo','ok'],completado:['Completado','info'],existente:['Já existe','muted'],erro:['Erro','bad']};
const TEMPLATE=[
 'nome;categoria;tamanho;valor;custo;estoque;codigo_barras;descricao;setor;acrescimos;retiradas;grupo;tipo_grupo;minimo;maximo;item;valor_item;max_sabores',
 'Água mineral 500 ml;Bebidas;;5,00;2,00;20;;;;;;;;;;;;',
 'X-Burger;Lanches;;25,00;10,00;;;Pão, carne, queijo e salada;Cozinha;Bacon=4,00 | Queijo extra=3,00 | Ovo=2,50;Cebola | Tomate | Maionese;;;;;;;',
 'Suco natural;Bebidas;300 ml;8,00;;;;;;;;;;;;;;',
 'Suco natural;;500 ml;11,00;;;;;;;;;;;;;;',
 'Açaí;Sobremesas;300 ml;15,00;;;;;;;;Frutas;Complementos;0;3;Morango;2,00;',
 'Açaí;;500 ml;22,00;;;;;;;;Frutas;;;;Banana;0,00;',
 'Açaí;;;;;;;;;;;Cobertura;Complementos;1;1;Leite condensado;0,00;',
 'Açaí;;;;;;;;;;;Cobertura;;;;Creme de avelã;4,00;',
 'Pizza;Pizzas;Média;45,00;;;;;;;;Sabores;Sabores;1;2;Calabresa;0,00;1',
 'Pizza;;Grande;60,00;;;;;;;;Sabores;;;;Portuguesa;6,00;2'];

export function createProductImportUI({api,esc,toast,refresh,pageHeader,canEdit}){
 let table=null,mapping=[];
 const page=()=>pageHeader('produtos-lanchonete','Importar produtos',[{label:'Lista de Produtos',icon:'fas fa-list',route:'produtos-lanchonete/listar'},{label:'Grupos',icon:'fas fa-layer-group',route:'grupos-complementos/listar'}])+`<section class="import-wizard">
<div class="iw-step"><span class="iw-num">1</span><div><h2>Escolha o arquivo</h2><p>Use um arquivo <b>CSV</b> (no Excel: Arquivo › Salvar como › CSV). Ele pode trazer tamanhos, acréscimos, complementos, sabores e retiradas.</p>
<div class="iw-row"><label class="iw-file"><input id="iw-file" type="file" accept=".csv,.txt,text/csv,text/plain"><i class="fas fa-file-arrow-up" aria-hidden="true"></i><span id="iw-file-name">Selecionar arquivo CSV</span></label><button type="button" id="iw-template" class="cc-btn"><i class="fas fa-download" aria-hidden="true"></i> Baixar modelo com exemplos</button></div>
<details class="iw-help"><summary>Como preencher acréscimos e retiradas</summary><ul>
<li><b>Mais simples:</b> uma linha por produto. Em <b>acrescimos</b> escreva <code>Bacon=4,00 | Queijo extra=3,00</code> e em <b>retiradas</b> escreva <code>Cebola | Tomate</code>.</li>
<li><b>Tamanhos:</b> repita o nome do produto em outra linha, com o tamanho e o preço dele.</li>
<li><b>Grupos com regra</b> (ex.: escolher 1 cobertura): repita o produto com <b>grupo</b>, <b>minimo</b>, <b>maximo</b>, <b>item</b> e <b>valor_item</b>.</li>
<li><b>Setor:</b> escreva Cozinha ou Bar para o pedido sair na impressora de preparo.</li>
<li><b>Estoque em branco:</b> o produto não controla estoque.</li></ul></details></div></div>
<div id="iw-map" class="iw-step" hidden></div>
<div id="iw-result" class="iw-step" hidden></div>
<div id="iw-error" class="error" role="alert" hidden></div>
</section>`;
 function showError(message){const n=document.querySelector('#iw-error');n.textContent=message;n.hidden=!message;}
 const products=()=>buildProducts(table.slice(1).map(row=>{const r={};mapping.forEach((field,i)=>{const v=String(row[i]??'').trim();if(field&&v)r[field]=r[field]?r[field]+(LISTS.includes(field)?' | ':' ')+v:v;});return r;}));
 const stale=()=>{document.querySelector('#iw-result').hidden=true;};
 function drawMap(){
  const box=document.querySelector('#iw-map'),[header,...body]=table;box.hidden=false;
  box.innerHTML=`<span class="iw-num">2</span><div><h2>Confira as colunas</h2><p>${body.length} linha${body.length===1?'':'s'} no arquivo. Ajuste para onde vai cada coluna; use "Ignorar" no que não interessa.</p>
<div class="iw-table-wrap"><table class="iw-map-table iw-mapping"><thead><tr><th>Coluna do arquivo</th><th>Exemplo</th><th>Vai para</th></tr></thead><tbody>${header.map((h,i)=>`<tr><td><b>${esc(h||'(sem título)')}</b></td><td class="iw-sample">${esc(body.map(r=>r[i]||'').filter(Boolean).slice(0,2).join(' · ')||'—')}</td><td><select data-map="${i}" aria-label="Destino da coluna ${esc(h)}"><option value="">Ignorar</option>${PRODUCT_FIELDS.map(([k,l])=>`<option value="${k}" ${mapping[i]===k?'selected':''}>${esc(l)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>
<label class="checkline iw-update"><input type="checkbox" id="iw-update" checked> Se o produto já existir (mesmo código de barras ou nome), incluir os tamanhos, acréscimos, complementos e retiradas que faltam nele. O estoque e o que já está cadastrado não mudam; ao ganhar tamanhos, o produto passa a usar os preços deles.</label>
<div class="iw-row"><button type="button" id="iw-check" class="legacy-button"><i class="fas fa-magnifying-glass" aria-hidden="true"></i>&nbsp;Conferir antes de importar</button></div></div>`;
  box.querySelectorAll('[data-map]').forEach(s=>s.onchange=()=>{mapping[Number(s.dataset.map)]=s.value;stale();});
  box.querySelector('#iw-update').onchange=stale;
  box.querySelector('#iw-check').onclick=e=>run(true,e.currentTarget);
 }
 // O servidor aceita até 256 KB por envio: manda os produtos em lotes.
 async function send(list,dryRun,update){
  const totals={novo:0,completado:0,existente:0,erro:0},rows=[],size=x=>new Blob([JSON.stringify(x)]).size;
  for(let i=0;i<list.length;){
   const part=[];let bytes=0;while(i<list.length&&part.length<200&&(!part.length||bytes+size(list[i])<180000)){bytes+=size(list[i]);part.push(list[i++]);}
   const result=await api('/products/import',{method:'POST',body:{records:part,dryRun,update}});
   for(const k of Object.keys(totals))totals[k]+=result.totals[k]||0;rows.push(...result.rows);
  }
  return{totals,rows};
 }
 async function run(dryRun,button){
  showError('');
  if(!mapping.includes('name'))return showError('Indique qual coluna tem o nome do produto.');
  const list=products();if(!list.length)return showError('O arquivo não tem linhas de produtos.');
  if(list.length>3000)return showError('Importe até 3.000 produtos por arquivo. Divida o arquivo em partes.');
  const update=document.querySelector('#iw-update').checked;button.disabled=true;
  try{
   const result=await send(list,dryRun,update);
   if(!dryRun)await refresh();
   drawResult(result,dryRun);
   if(!dryRun)toast(`${result.totals.novo} produto(s) importado(s)${result.totals.completado?`, ${result.totals.completado} completado(s)`:''}.`);
  }catch(error){showError(error.message);}
  finally{button.disabled=false;}
 }
 function drawResult(result,preview){
  const box=document.querySelector('#iw-result'),t=result.totals,todo=t.novo+t.completado,order=['erro','completado','novo','existente'];box.hidden=false;
  const shown=[...result.rows].sort((a,b)=>order.indexOf(a.action)-order.indexOf(b.action)||a.line-b.line).slice(0,300);
  const detail=r=>r.message||(r.fields?'Inclui: '+r.fields.join(', '):r.detail||(r.action==='existente'?'Nada a incluir':'Produto simples'));
  box.innerHTML=`<span class="iw-num">${preview?3:'✓'}</span><div><h2>${preview?'Resultado da conferência':'Importação concluída'}</h2>
<div class="iw-totals"><span class="ok"><b>${t.novo}</b> ${preview?'novos':'importados'}</span><span class="info"><b>${t.completado}</b> ${preview?'a completar':'completados'}</span><span class="muted"><b>${t.existente}</b> já existem</span><span class="bad"><b>${t.erro}</b> com erro</span></div>
<div class="iw-table-wrap"><table class="iw-map-table"><thead><tr><th>Linha</th><th>Produto</th><th>Situação</th><th>Detalhe</th></tr></thead><tbody>${shown.map(r=>`<tr><td>${r.line}</td><td>${esc(r.name||'—')}</td><td><span class="iw-tag ${ACTIONS[r.action][1]}">${ACTIONS[r.action][0]}</span></td><td>${esc(detail(r))}</td></tr>`).join('')}</tbody></table></div>
${result.rows.length>shown.length?`<p class="iw-note">Mostrando ${shown.length} de ${result.rows.length} produtos.</p>`:''}
${preview?(t.erro?'<p class="iw-note">Produtos com erro não são importados. Corrija no arquivo e envie de novo, ou importe os demais agora.</p>':'')+`<div class="iw-row">${todo&&canEdit()?`<button type="button" id="iw-go" class="legacy-button"><i class="fas fa-file-import" aria-hidden="true"></i>&nbsp;Importar ${t.novo} novo${t.novo===1?'':'s'}${t.completado?` e completar ${t.completado}`:''}</button>`:'<p class="iw-note">Nada novo para importar.</p>'}</div>`:'<div class="iw-row"><a class="legacy-button" href="#produtos-lanchonete/listar">Ver produtos</a></div>'}</div>`;
  box.querySelector('#iw-go')?.addEventListener('click',e=>run(false,e.currentTarget));
  box.scrollIntoView({behavior:'smooth',block:'start'});
 }
 return{page,bind(){
  table=null;mapping=[];
  document.querySelector('#iw-template').onclick=()=>{const url=URL.createObjectURL(new Blob(['\uFEFF'+TEMPLATE.join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='modelo-produtos.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  document.querySelector('#iw-file').onchange=async e=>{
   showError('');stale();const file=e.target.files[0];if(!file)return;document.querySelector('#iw-file-name').textContent=file.name;
   try{if(/\.xlsx?$/i.test(file.name))throw new Error('Este é um arquivo do Excel. Salve como CSV e envie de novo.');if(file.size>3000000)throw new Error('Use um arquivo de até 3 MB.');const rows=parseTable(await readText(file));if(rows.length<2)throw new Error('O arquivo precisa da linha de títulos e ao menos um produto.');table=rows;mapping=guessProductMapping(rows[0]);drawMap();}
   catch(error){document.querySelector('#iw-map').hidden=true;showError(error.message);}
  };
 }};
}
