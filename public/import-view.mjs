// Importação de clientes de outros sistemas: lê CSV, reconhece as colunas, confere e importa sem duplicar.
export const CUSTOMER_FIELDS=[['name','Nome / Razão social'],['document','CPF / CNPJ'],['email','E-mail'],['phone','Celular / WhatsApp'],['telephone','Telefone'],['birth','Nascimento'],['zip','CEP'],['address','Endereço'],['number','Número'],['district','Bairro'],['city','Cidade'],['state','UF'],['notes','Observações'],['kind','Tipo de pessoa']];
const SYNONYMS={name:['nome','nome completo','cliente','nome do cliente','razao social','nome razao social','nome fantasia','aluno','jogador'],document:['cpf','cnpj','cpf cnpj','cpfcnpj','documento','doc','cpf ou cnpj'],email:['email','e mail','correio eletronico'],phone:['celular','whatsapp','whats','cel','telefone celular','fone celular','celular whatsapp','telefone 1','contato'],telephone:['telefone','fone','tel','telefone fixo','fixo','telefone 2'],birth:['nascimento','data de nascimento','data nascimento','dt nascimento','aniversario','data nasc','nasc'],zip:['cep'],address:['endereco','logradouro','rua','endereco completo'],number:['numero','n','no','num'],district:['bairro'],city:['cidade','municipio'],state:['uf','estado'],notes:['observacoes','observacao','obs','anotacoes'],kind:['tipo','tipo pessoa','tipo de pessoa','pessoa']};
export const headerKey=h=>String(h||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function guessMapping(header){
 const used=new Set();
 return header.map(h=>{const k=headerKey(h);for(const [field,names] of Object.entries(SYNONYMS))if(!used.has(field)&&names.includes(k)){used.add(field);return field;}return '';});
}
export function parseTable(text){
 const first=text.split(/\r?\n/)[0]||'',delimiter=first.includes('\t')?'\t':(first.split(';').length>=first.split(',').length?';':',');
 const rows=[];let row=[],value='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];
  if(c==='"'){if(quoted&&text[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}
  else if(!quoted&&c===delimiter){row.push(value);value='';}
  else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(value);if(row.some(x=>x.trim()))rows.push(row);row=[];value='';}
  else value+=c;}
 if(quoted)throw new Error('Arquivo inválido: aspas sem fechamento.');
 if(value||row.length){row.push(value);if(row.some(x=>x.trim()))rows.push(row);}
 return rows;
}
export async function readText(file){
 const bytes=new Uint8Array(await file.arrayBuffer());
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^﻿/,'');}
 catch{return new TextDecoder('windows-1252').decode(bytes);}// Excel brasileiro costuma salvar em ANSI
}

// Abas com conteúdo de uma planilha .xlsx ou de um CSV. O tipo sai do conteúdo: PK é .xlsx e D0CF é o Excel antigo.
export async function readSheets(file){
 const [a,b]=new Uint8Array(await file.slice(0,2).arrayBuffer()),xlsx=a===0x50&&b===0x4b;
 if(a===0xd0&&b===0xcf)throw new Error('Este é o formato antigo do Excel. Salve como .xlsx e envie de novo.');
 if(file.size>5000000)throw new Error('Use um arquivo de até 5 MB.');
 return(xlsx?await (await import('/xlsx-read.mjs')).readXlsx(await file.arrayBuffer()):[{rows:parseTable(await readText(file))}]).filter(s=>s.rows.length>1&&s.rows[0].length);
}

export function createImportUI({api,esc,toast,refresh,pageHeader,go,canEdit}){
 let table=null,mapping=[],checked=null;
 const ACTIONS={novo:['Novo','ok'],completado:['Completado','info'],existente:['Já existe','muted'],erro:['Erro','bad']};
 const page=()=>pageHeader('clientes','Importar clientes',[{label:'Lista de Clientes',icon:'fas fa-list',route:'clientes/listar'},{label:'Importar produtos',icon:'fas fa-box',route:'produtos-lanchonete/importacao'}])+`<section class="import-wizard">
<div class="iw-step"><span class="iw-num">1</span><div><h2>Escolha o arquivo</h2><p>Exporte os clientes do sistema antigo em <b>CSV</b> (no Excel: Arquivo › Salvar como › CSV). O Quadra Rápida reconhece as colunas mais comuns: nome, CPF/CNPJ, e-mail, celular, telefone, nascimento, endereço, cidade e UF.</p>
<div class="iw-row"><label class="iw-file"><input id="iw-file" type="file" accept=".csv,.txt,text/csv,text/plain"><i class="fas fa-file-arrow-up" aria-hidden="true"></i><span id="iw-file-name">Selecionar arquivo CSV</span></label><button type="button" id="iw-template" class="cc-btn"><i class="fas fa-download" aria-hidden="true"></i> Baixar modelo</button></div></div></div>
<div id="iw-map" class="iw-step" hidden></div>
<div id="iw-result" class="iw-step" hidden></div>
<div id="iw-error" class="error" role="alert" hidden></div>
</section>`;
 function showError(message){const n=document.querySelector('#iw-error');n.textContent=message;n.hidden=!message;}
 function records(){
  const [, ...body]=table;
  return body.map(row=>{const r={};mapping.forEach((field,i)=>{if(field&&row[i]!=null&&String(row[i]).trim())r[field]=r[field]?r[field]+' '+String(row[i]).trim():String(row[i]).trim();});return r;});
 }
 function drawMap(){
  const box=document.querySelector('#iw-map'),[header,...body]=table;box.hidden=false;
  box.innerHTML=`<span class="iw-num">2</span><div><h2>Confira as colunas</h2><p>${body.length} linha${body.length===1?'':'s'} encontrada${body.length===1?'':'s'}. Ajuste para onde vai cada coluna; use "Ignorar" no que não interessa.</p>
<div class="iw-table-wrap"><table class="iw-map-table iw-mapping"><thead><tr><th>Coluna do arquivo</th><th>Exemplo</th><th>Vai para</th></tr></thead><tbody>${header.map((h,i)=>`<tr><td><b>${esc(h||'(sem título)')}</b></td><td class="iw-sample">${esc(body.slice(0,2).map(r=>r[i]||'').filter(Boolean).join(' · ')||'—')}</td><td><select data-map="${i}" aria-label="Destino da coluna ${esc(h)}"><option value="">Ignorar</option>${CUSTOMER_FIELDS.map(([k,l])=>`<option value="${k}" ${mapping[i]===k?'selected':''}>${esc(l)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>
<label class="checkline iw-update"><input type="checkbox" id="iw-update" checked> Se o cliente já existir (mesmo CPF/CNPJ ou e-mail), completar os dados que estiverem em branco. Nada que já está cadastrado é apagado ou trocado.</label>
<div class="iw-row"><button type="button" id="iw-check" class="legacy-button"><i class="fas fa-magnifying-glass" aria-hidden="true"></i>&nbsp;Conferir antes de importar</button></div></div>`;
  box.querySelectorAll('[data-map]').forEach(s=>s.onchange=()=>{mapping[Number(s.dataset.map)]=s.value;checked=null;document.querySelector('#iw-result').hidden=true;});
  box.querySelector('#iw-update').onchange=()=>{checked=null;document.querySelector('#iw-result').hidden=true;};
  box.querySelector('#iw-check').onclick=e=>run(true,e.currentTarget);
 }
 async function send(list,dryRun,update){
  const totals={novo:0,completado:0,existente:0,erro:0},rows=[];
  for(let i=0;i<list.length;i+=500){
   const part=await api('/customers/import',{method:'POST',body:{records:list.slice(i,i+500),dryRun,update}});
   for(const k of Object.keys(totals))totals[k]+=part.totals[k]||0;
   rows.push(...part.rows.map(r=>({...r,line:r.line+i})));
  }
  return{totals,rows};
 }
 async function run(dryRun,button){
  showError('');
  if(!mapping.includes('name'))return showError('Indique qual coluna tem o nome do cliente.');
  const list=records();if(!list.length)return showError('O arquivo não tem linhas de clientes.');
  if(list.length>5000)return showError('Importe até 5.000 clientes por arquivo. Divida o arquivo em partes.');
  const update=document.querySelector('#iw-update').checked;
  button.disabled=true;
  try{
   const result=await send(list,dryRun,update);
   if(dryRun){checked=result;drawResult(result,true);}
   else{await refresh();drawResult(result,false);toast(`${result.totals.novo} cliente(s) importado(s)${result.totals.completado?`, ${result.totals.completado} completado(s)`:''}.`);}
  }catch(error){showError(error.message);}
  finally{button.disabled=false;}
 }
 function drawResult(result,preview){
  const box=document.querySelector('#iw-result'),t=result.totals,todo=t.novo+t.completado;box.hidden=false;
  const shown=result.rows.filter(r=>r.action!=='novo').slice(0,300);
  box.innerHTML=`<span class="iw-num">${preview?3:'✓'}</span><div><h2>${preview?'Resultado da conferência':'Importação concluída'}</h2>
<div class="iw-totals"><span class="ok"><b>${t.novo}</b> ${preview?'novos':'importados'}</span><span class="info"><b>${t.completado}</b> ${preview?'a completar':'completados'}</span><span class="muted"><b>${t.existente}</b> já existem</span><span class="bad"><b>${t.erro}</b> com erro</span></div>
${shown.length?`<div class="iw-table-wrap"><table class="iw-map-table"><thead><tr><th>Linha</th><th>Cliente</th><th>Situação</th><th>Detalhe</th></tr></thead><tbody>${shown.map(r=>`<tr><td>${r.line}</td><td>${esc(r.name||'—')}</td><td><span class="iw-tag ${ACTIONS[r.action][1]}">${ACTIONS[r.action][0]}</span></td><td>${esc(r.message||(r.action==='existente'?`Mesmo ${r.by} de ${r.match}`:r.fields?'Preenche: '+r.fields.map(f=>CUSTOMER_FIELDS.find(x=>x[0]===f)?.[1]||f).join(', '):''))}</td></tr>`).join('')}</tbody></table></div>`:''}
${preview?(t.erro?'<p class="iw-note">Linhas com erro não são importadas. Corrija no arquivo e envie de novo, ou importe as demais agora.</p>':'')+`<div class="iw-row">${todo&&canEdit()?`<button type="button" id="iw-go" class="legacy-button"><i class="fas fa-file-import" aria-hidden="true"></i>&nbsp;Importar ${t.novo} novo${t.novo===1?'':'s'}${t.completado?` e completar ${t.completado}`:''}</button>`:'<p class="iw-note">Nada novo para importar.</p>'}</div>`:`<div class="iw-row"><a class="legacy-button" href="#clientes/listar">Ver clientes</a></div>`}</div>`;
  box.querySelector('#iw-go')?.addEventListener('click',e=>run(false,e.currentTarget));
  box.scrollIntoView({behavior:'smooth',block:'start'});
 }
 return {
  page,
  bind(){
   table=null;mapping=[];checked=null;
   document.querySelector('#iw-template').onclick=()=>{const content='﻿nome;cpf_cnpj;email;celular;telefone;nascimento;cep;endereco;numero;bairro;cidade;uf;observacoes\r\nMaria da Silva;529.982.247-25;maria@exemplo.com;(11) 98888-7777;;15/03/1990;01310-100;Av. Paulista;1000;Bela Vista;São Paulo;SP;Joga às terças\r\n';const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='modelo-clientes.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
   document.querySelector('#iw-file').onchange=async e=>{
    showError('');document.querySelector('#iw-result').hidden=true;const file=e.target.files[0];if(!file)return;
    document.querySelector('#iw-file-name').textContent=file.name;
    try{if(file.size>3000000)throw new Error('Use um arquivo de até 3 MB.');const rows=parseTable(await readText(file));if(rows.length<2)throw new Error('O arquivo precisa da linha de títulos e ao menos um cliente.');table=rows;mapping=guessMapping(rows[0]);drawMap();}
    catch(error){document.querySelector('#iw-map').hidden=true;showError(error.message);}
   };
  }
 };
}
