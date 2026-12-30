// Planilha do estoque: exporta os produtos com o saldo e importa a quantidade nova (coluna novo_estoque).
// Compartilhado com o navegador em /stock-sheet.mjs. Cada mudança vira uma entrada ou saída no Estoque.
import {nameKey,parseMoney} from './product-import.mjs';
const clean=v=>String(v??'').replace(/\s+/g,' ').trim();

export function stockSheet({products,categories}){
 const category=id=>categories.find(c=>c.id===id)?.name||'';
 const rows=products.filter(p=>p.status!=='Inativo').map(p=>[p.name,category(p.categoryId),p.barcode||'',p.stockControl==='Não'?'Não':'Sim',p.stockControl==='Não'?'':Number(p.stock||0),'',Number(p.minimum||0),p.id]);
 rows.sort((a,b)=>a[1].localeCompare(b[1],'pt-BR')||a[0].localeCompare(b[0],'pt-BR'));
 return[{name:'Estoque',columns:[{title:'produto',width:36},{title:'categoria',width:20},{title:'codigo_barras',width:18},{title:'controla_estoque',width:17},{title:'estoque_atual',width:14},{title:'novo_estoque',width:14,highlight:true},{title:'estoque_minimo',width:15,highlight:true},{title:'id',width:38}],rows},
  {name:'Como preencher',columns:[{title:'Como preencher',width:110}],rows:[['1. Escreva a quantidade contada na coluna novo_estoque. Em branco, o estoque do produto não muda.'],['2. estoque_minimo também pode ser alterado.'],['3. Produto que não controla estoque passa a controlar quando você preenche novo_estoque.'],['4. Não altere a coluna id: é ela que identifica o produto.'],['5. Salve e envie em Lanchonete › Estoque › Planilha.']]}];
}

const COLUMNS={id:['id'],name:['produto','nome','nome do produto'],barcode:['codigo barras','codigo de barras','ean','sku','codigo'],current:['estoque atual','saldo','saldo atual'],stock:['novo estoque','nova quantidade','contagem','quantidade contada'],minimum:['estoque minimo','minimo']};
// Devolve só as linhas com algo a aplicar. Planilha própria, sem novo_estoque, pode usar a coluna "estoque" ou "quantidade".
export function readStockRows([header,...body]){
 const keys=header.map(nameKey),at=Object.fromEntries(Object.entries(COLUMNS).map(([k,names])=>[k,keys.findIndex(x=>names.includes(x))]));
 if(at.stock<0)at.stock=keys.findIndex(x=>['estoque','quantidade','qtd'].includes(x));
 if(at.id<0&&at.name<0&&at.barcode<0)throw new Error('A planilha precisa da coluna produto, codigo_barras ou id. Baixe a planilha do estoque e use ela.');
 if(at.stock<0&&at.minimum<0)throw new Error('A planilha precisa da coluna novo_estoque.');
 const rows=[];
 body.forEach((row,i)=>{
  const r={line:i+2};for(const k of Object.keys(COLUMNS)){const v=at[k]<0?'':clean(row[at[k]]);if(v)r[k]=v;}
  if(!r.id&&!r.name&&!r.barcode)return;if(r.stock||r.minimum)rows.push(r);
 });
 return{rows};
}

// saveMovement e saveProduct gravam pelo cadastro (validação, saldo e auditoria); transaction aceita aninhamento.
export function importStock({records,products,date,saveMovement,saveProduct,transaction}){
 const totals={alterado:0,igual:0,erro:0},rows=[],used=new Map(),problem=m=>Object.assign(new Error(m),{status:400});
 const byId=new Map(products.map(p=>[p.id,p]));
 const whole=(v,label)=>{if(v==null||v==='')return null;const n=parseMoney(v);if(!Number.isInteger(n)||n<0||n>1e6)throw problem(`${label} precisa ser um número inteiro: ${v}`);return n;};
 const find=r=>{
  if(r.id){const p=byId.get(clean(r.id));if(p)return p;}
  const match=(list,what)=>{if(list.length>1)throw problem(`Há mais de um produto com ${what}. Use a planilha baixada aqui, com a coluna id.`);return list[0];};
  const code=clean(r.barcode),name=nameKey(r.name);
  const p=code&&match(products.filter(x=>clean(x.barcode)===code),'este código de barras')||name&&match(products.filter(x=>nameKey(x.name)===name),'este nome');
  if(!p)throw problem('Produto não encontrado no cadastro.');return p;
 };
 for(const r of records){
  let name=clean(r.name)||clean(r.barcode);
  try{
   const p=find(r);name=p.name;
   const next=whole(r.stock,'O novo estoque'),minimum=whole(r.minimum,'O estoque mínimo'),off=p.stockControl==='Não',from=Number(p.stock||0);
   const newMinimum=minimum!=null&&minimum!==Number(p.minimum||0),turnOn=next!=null&&off,delta=next==null?0:next-from;
   if(!delta&&!newMinimum&&!turnOn){totals.igual++;continue;}
   if(used.has(p.id))throw problem(`Produto repetido na planilha (linha ${used.get(p.id)}).`);used.set(p.id,r.line);
   transaction(()=>{
    if(turnOn||newMinimum)saveProduct({...p,...(turnOn?{stockControl:'Sim'}:{}),...(newMinimum?{minimum}:{})},p.id);
    if(delta)saveMovement({productId:p.id,kind:delta>0?'Entrada':'Saída',quantity:Math.abs(delta),date,notes:'Planilha de estoque'});
   });
   const notes=[],exported=r.current?parseMoney(r.current):null;
   if(turnOn)notes.push('Passa a controlar estoque.');if(newMinimum)notes.push(`Mínimo: ${minimum}.`);
   if(next!=null&&!off&&Number.isInteger(exported)&&exported!==from)notes.push(`Atenção: o estoque mudou de ${exported} para ${from} depois que a planilha foi baixada.`);
   totals.alterado++;rows.push({line:r.line,action:'alterado',name,from:off?null:from,to:next,message:notes.join(' ')});
  }catch(e){if(!e.status||e.status>=500)throw e;totals.erro++;rows.push({line:r.line,action:'erro',name,message:e.message});}
 }
 return{totals,rows};
}
