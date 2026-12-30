// Estoque › Planilha: baixa a planilha com o saldo, envia de volta, confere e grava.
import {readSheets} from '/import-view.mjs';
import {readStockRows} from '/stock-sheet.mjs';

export function createStockUI({api,apiBase,esc,toast,refresh,pageHeader,canEdit}){
 let list=[];
 const page=()=>pageHeader('estoque-lanchonete','Planilha do estoque',[{label:'Estoque',icon:'fas fa-list',route:'estoque-lanchonete/listar'}])+`<section class="import-wizard">
<div class="iw-step"><span class="iw-num">1</span><div><h2>Exporte a planilha</h2><p>Vem com todos os produtos ativos e o estoque atual. Escreva a quantidade contada na coluna <b>novo_estoque</b>. O que ficar em branco não muda.</p>
<div class="iw-row"><a id="st-export" class="legacy-button" href="${esc(apiBase)}/products/stock-sheet" download><i class="fas fa-file-arrow-down" aria-hidden="true"></i>&nbsp;Exportar planilha do Excel</a></div></div></div>
${canEdit()?`<div class="iw-step"><span class="iw-num">2</span><div><h2>Importe a planilha preenchida</h2><p>Você confere as mudanças antes de gravar. Cada uma fica registrada no Estoque como entrada ou saída.</p>
<div class="iw-row"><label class="iw-file"><input id="iw-file" type="file" accept=".xlsx,.csv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"><i class="fas fa-file-arrow-up" aria-hidden="true"></i><span id="iw-file-name">Selecionar planilha</span></label></div></div></div>`:''}
<div id="iw-result" class="iw-step" hidden></div>
<div id="iw-error" class="error" role="alert" hidden></div>
</section>`;
 function showError(message){const n=document.querySelector('#iw-error');n.textContent=message;n.hidden=!message;}
 async function run(dryRun){
  const totals={alterado:0,igual:0,erro:0},rows=[];
  for(let i=0;i<list.length;i+=500){const r=await api('/products/stock',{method:'POST',body:{records:list.slice(i,i+500),dryRun}});for(const k of Object.keys(totals))totals[k]+=r.totals[k];rows.push(...r.rows);}
  if(!dryRun){await refresh();toast(`Estoque atualizado em ${totals.alterado} produto(s).`);}
  draw({totals,rows},dryRun);
 }
 function draw({totals:t,rows},preview){
  const box=document.querySelector('#iw-result'),shown=[...rows].sort((a,b)=>(a.action==='erro'?0:1)-(b.action==='erro'?0:1)||a.line-b.line).slice(0,500);box.hidden=false;
  const change=r=>r.action==='erro'?'<span class="iw-tag bad">Erro</span>':r.to==null?'—':`${r.from==null?'—':r.from} <i class="fas fa-arrow-right" aria-label="para"></i> <b>${r.to}</b>`;
  box.innerHTML=`<span class="iw-num">${preview?3:'✓'}</span><div><h2>${preview?'Confira as mudanças':'Estoque atualizado'}</h2>
<div class="iw-totals"><span class="ok"><b>${t.alterado}</b> ${preview?'a alterar':'alterados'}</span><span class="muted"><b>${t.igual}</b> sem mudança</span><span class="bad"><b>${t.erro}</b> com erro</span></div>
${shown.length?`<div class="iw-table-wrap"><table class="iw-map-table"><thead><tr><th>Linha</th><th>Produto</th><th>Estoque</th><th>Detalhe</th></tr></thead><tbody>${shown.map(r=>`<tr><td>${r.line}</td><td>${esc(r.name||'—')}</td><td class="st-change">${change(r)}</td><td>${esc(r.message||'')}</td></tr>`).join('')}</tbody></table></div>`:''}
${rows.length>shown.length?`<p class="iw-note">Mostrando ${shown.length} de ${rows.length}.</p>`:''}
${preview?(t.erro?'<p class="iw-note">O que está com erro não é alterado. Corrija na planilha e envie de novo, ou grave o restante agora.</p>':'')+`<div class="iw-row">${t.alterado?`<button type="button" id="iw-go" class="legacy-button"><i class="fas fa-check" aria-hidden="true"></i>&nbsp;Atualizar ${t.alterado} produto${t.alterado===1?'':'s'}</button>`:'<p class="iw-note">Nada para mudar. Escreva a quantidade na coluna novo_estoque da planilha.</p>'}</div>`:'<div class="iw-row"><a class="legacy-button" href="#estoque-lanchonete/listar">Ver movimentos do estoque</a></div>'}</div>`;
  const go=box.querySelector('#iw-go');if(go)go.onclick=async()=>{showError('');go.disabled=true;try{await run(false);}catch(error){showError(error.message);go.disabled=false;}};
  box.scrollIntoView({behavior:'smooth',block:'start'});
 }
 return{page,bind(){
  list=[];const input=document.querySelector('#iw-file');if(!input)return;
  input.onchange=async()=>{
   const file=input.files[0];if(!file)return;showError('');document.querySelector('#iw-result').hidden=true;document.querySelector('#iw-file-name').textContent=file.name;
   try{
    const [sheet]=await readSheets(file);if(!sheet)throw new Error('A planilha está vazia.');
    const {rows}=readStockRows(sheet.rows);if(!rows.length)throw new Error('Nenhuma linha preenchida. Escreva a quantidade na coluna novo_estoque.');
    list=rows;await run(true);
   }catch(error){showError(error.message);}
   input.value='';
  };
 }};
}
