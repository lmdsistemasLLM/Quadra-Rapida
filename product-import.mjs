// Importação de produtos (CSV) com tamanhos, acréscimos, complementos, sabores e retiradas.
// buildProducts junta as linhas do arquivo em produtos (roda no navegador, em /product-import.mjs);
// importProducts grava no servidor, um produto por vez: o que tem erro não entra pela metade.
import {normalizeGroup,normalizeProduct} from './catalog.mjs';

export const PRODUCT_FIELDS=[['name','Nome do produto'],['category','Categoria'],['size','Tamanho'],['value','Preço de venda'],['cost','Custo'],['stock','Estoque'],['barcode','Código de barras / SKU'],['description','Descrição'],['sector','Setor de preparo'],['maxFlavors','Máx. de sabores do tamanho'],
 ['groups','Adicionais já cadastrados (nomes dos grupos)'],['addons','Acréscimos (lista)'],['complements','Complementos (lista)'],['removals','Retiradas (lista)'],['flavors','Sabores (lista)'],
 ['group','Grupo: nome'],['groupKind','Grupo: tipo'],['min','Grupo: mínimo'],['max','Grupo: máximo'],['repeat','Grupo: pode repetir'],['item','Item do grupo: nome'],['itemPrice','Item do grupo: preço']];
const LISTS={addons:['Acréscimos','Complementos'],complements:['Complementos','Complementos'],removals:['Retiradas','Retiradas'],flavors:['Sabores','Sabores']};
const SYNONYMS={
 name:['nome','produto','nome do produto','nome produto','item do cardapio','descricao do produto','titulo'],category:['categoria','grupo de produto','grupo de produtos','secao','departamento','familia'],
 size:['tamanho','variacao','variacoes','tamanho variacao','opcao de tamanho'],value:['valor','preco','preco de venda','preco venda','valor de venda','valor venda','preco unitario','valor unitario'],
 cost:['custo','preco de custo','preco custo','valor de custo','valor custo'],stock:['estoque','quantidade','qtd','saldo','estoque atual','quantidade em estoque'],
 barcode:['codigo barras','codigo de barras','ean','gtin','sku','codigo','cod barras','cod'],description:['descricao','detalhes','ingredientes'],sector:['setor','setor de preparo','impressora','local de preparo'],
 maxFlavors:['max sabores','maximo de sabores','maximo sabores','qtd sabores'],
 addons:['acrescimos','acrescimo','adicionais','adicional','extras','extra'],complements:['complementos','complemento','opcionais','opcoes'],removals:['retiradas','retirada','retirar','remover','sem','pode retirar','ingredientes removiveis'],flavors:['sabores'],
 groups:['grupos','grupos de adicionais','grupos de complementos','grupos do produto','adicionais do produto'],
 group:['grupo','nome do grupo','grupo de complementos','grupo de complemento','grupo complemento','grupo de adicionais','grupo de opcoes'],groupKind:['tipo grupo','tipo do grupo','tipo de grupo'],
 min:['minimo','min','minimo de escolhas','quantidade minima','qtd minima','obrigatorio'],max:['maximo','max','maximo de escolhas','quantidade maxima','qtd maxima'],repeat:['repetir','pode repetir'],
 item:['item','nome do item','nome do complemento','nome do adicional','item do grupo','opcao'],itemPrice:['valor item','valor do item','preco item','preco do item','preco do complemento','valor do complemento','preco adicional','preco do adicional','valor adicional','valor do adicional']};

const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
export const nameKey=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const YES=['sim','s','x','1','true','yes'],NO=['nao','n','0','false','no'];

export function guessProductMapping(header){
 const used=new Set();
 return header.map(h=>{const base=nameKey(h),keys=[base,base.replace(/ \d+$/,'')];
  for(const [field,names] of Object.entries(SYNONYMS))if((!used.has(field)||LISTS[field])&&keys.some(k=>names.includes(k))){used.add(field);return field;}
  return '';});
}

// "R$ 1.234,50", "4,5", "4.50" ou número. Vazio = null; o que não é número = NaN.
export function parseMoney(value){
 if(typeof value==='number')return value;
 const v=clean(value).replace(/^\+?\s*R\$\s*/i,'').replace(/\s/g,'');if(!v)return null;
 const n=v.includes(',')?v.replaceAll('.','').replace(',','.'):v;
 return /^-?\d+(\.\d+)?$/.test(n)?Number(n):NaN;
}
// "Bacon=4,00 | Queijo extra (R$ 3,00) | Ovo". Vírgula também separa, menos quando faz parte do preço.
export function parseList(value,{removal=false}={}){
 return String(value??'').split(/[|;\n]|,(?!\d)/).map(clean).filter(Boolean).map(part=>{
  if(removal)return{name:part.replace(/^(sem|retirar|remover|tirar)\s+/i,''),price:0};
  const m=part.match(/^(.+?)\s*[=:(+]\s*\+?\s*(?:R\$\s*)?(-?\d[\d.]*(?:,\d+)?)\s*\)?$/i)||part.match(/^(.+?)\s*R\$\s*(\d[\d.]*(?:,\d+)?)$/i)||part.match(/^(.+?)\s+(\d+[.,]\d{2})$/);
  return m?{name:m[1].replace(/[\s=:(+–-]+$/,''),price:parseMoney(m[2])}:{name:part,price:0};
 });
}
function kindOf(value,groupName){
 const k=nameKey(value)||nameKey(groupName);
 if(/retir|remov|^sem\b|tirar/.test(k))return 'Retiradas';
 return /sabor/.test(k)?'Sabores':'Complementos';
}

// rows: linhas já mapeadas para PRODUCT_FIELDS. Linha sem nome continua o produto de cima.
export function buildProducts(rows){
 const list=[],byName=new Map();let current=null;
 rows.forEach((raw,index)=>{
  const line=index+2,r={};for(const [k] of PRODUCT_FIELDS)r[k]=LISTS[k]||k==='groups'?String(raw?.[k]??'').trim():clean(raw?.[k]);
  if(!Object.values(r).some(Boolean))return;
  const extra=r.size||r.group||r.item||r.groups||Object.keys(LISTS).some(k=>r[k]);
  let p=current,created=false;
  if(r.name){
   p=byName.get(nameKey(r.name));
   // Mesmo nome com outro código de barras e sem tamanho nem grupo: são produtos diferentes.
   if(p&&!extra&&r.barcode&&p.barcode&&r.barcode!==p.barcode)p=null;
   else if(p&&!extra&&current!==p){list.push({line,name:r.name,repeated:p.line});return;}
   else if(p&&!extra){if(r.value===p.rawValue||!r.value)return list.push({line,name:r.name,repeated:p.line});}
   if(!p){p={line,name:r.name,category:'',barcode:'',description:'',sector:'',value:null,cost:null,stock:null,variants:[],groups:[],errors:[]};created=true;list.push(p);if(!byName.has(nameKey(r.name)))byName.set(nameKey(r.name),p);}
   current=p;
  }
  if(!p){list.push({line,name:'',errors:['Linha sem o nome do produto.']});return;}
  const bad=message=>{const m=line===p.line?message:`Linha ${line}: ${message}`;if(!p.errors.includes(m))p.errors.push(m);};
  const number=(k,label)=>{const n=parseMoney(r[k]);if(Number.isNaN(n)||n<0){bad(`${label} inválido: ${r[k]}`);return null;}return n;};
  const whole=(k,label)=>{const key=nameKey(r[k]);if(k==='min'&&YES.includes(key)&&key!=='1')return 1;if(k==='min'&&NO.includes(key))return 0;const n=number(k,label);if(n!=null&&!Number.isInteger(n)){bad(`${label} precisa ser um número inteiro.`);return null;}return n;};
  for(const k of ['category','barcode','description','sector'])if(!p[k]&&r[k])p[k]=r[k];
  const value=number('value','Preço'),cost=number('cost','Custo'),stock=whole('stock','Estoque');
  if(p.stock==null)p.stock=stock;
  if(r.size){
   const v=p.variants.find(x=>nameKey(x.name)===nameKey(r.size)),flavors=whole('maxFlavors','Máximo de sabores');
   if(!v)p.variants.push({name:r.size,price:value,cost:cost??0,maxFlavors:flavors||0,line});
   else{if(value!=null&&v.price!=null&&value!==v.price)bad(`o tamanho ${r.size} está com dois preços.`);v.price??=value;}
  }else{
   if(value!=null&&p.value!=null&&value!==p.value)bad('o produto está com dois preços. Se são tamanhos, use a coluna Tamanho.');
   p.value??=value;p.cost??=cost;if(created)p.rawValue=r.value;
   const flavors=whole('maxFlavors','Máximo de sabores');if(flavors)p.maxFlavors=flavors;
  }
  const group=(name,kind)=>{let g=p.groups.find(x=>nameKey(x.name)===nameKey(name));if(!g)p.groups.push(g={name,kind,min:null,max:null,repeat:false,items:[]});return g;};
  const add=(g,name,price)=>{
   if(!name)return;if(Number.isNaN(price)||price<0)return bad(`preço inválido em ${name}.`);
   const same=g.items.find(x=>nameKey(x.name)===nameKey(name));
   if(!same)g.items.push({name,price:g.kind==='Retiradas'?0:price||0});
   else if(g.kind!=='Retiradas'&&same.price!==(price||0))bad(`${name} está com dois preços em ${g.name}.`);
  };
  for(const [field,[name,kind]] of Object.entries(LISTS))if(r[field]){const g=group(name,kind);for(const it of parseList(r[field],{removal:kind==='Retiradas'}))add(g,it.name,it.price);}
  // Só o nome do grupo: usa o que está na aba de adicionais ou no cadastro.
  for(const it of parseList(r.groups))group(it.name,'Complementos');
  if(r.group||r.item){
   const kind=kindOf(r.groupKind,r.group),g=group(r.group||(kind==='Retiradas'?'Retiradas':kind==='Sabores'?'Sabores':'Complementos'),kind);
   if(r.groupKind)g.kind=kind;
   g.min??=whole('min','Mínimo');g.max??=whole('max','Máximo');if(YES.includes(nameKey(r.repeat)))g.repeat=true;
   if(r.item)add(g,kind==='Retiradas'?r.item.replace(/^(sem|retirar|remover|tirar)\s+/i,''):r.item,parseMoney(r.itemPrice)??0);
  }
 });
 for(const p of list){delete p.rawValue;for(const v of p.variants||[])if(v.price==null)p.errors.push(`O tamanho ${v.name} está sem preço.`);}
 return list;
}

// Aba (ou arquivo) só de adicionais: uma linha por item; linha sem o grupo continua o de cima.
export const isGroupTable=header=>{const m=guessProductMapping(header);return !m.includes('name')&&m.includes('group')&&m.includes('item');};
export function buildGroups([header,...body]){
 const mapping=guessProductMapping(header).map((f,i)=>f==='value'?'itemPrice':nameKey(header[i])==='tipo'?'groupKind':f),groups=new Map(),out=[];let last='';
 body.forEach((row,i)=>{
  const line=i+2,r={};mapping.forEach((f,c)=>{const v=clean(row[c]);if(f&&v)r[f]=v;});if(!r.group&&!r.item)return;
  last=r.group=r.group||last;const key=nameKey(r.group);
  if(!key){out.push({line,name:r.item,errors:['Linha sem o nome do grupo.']});return;}
  if(!groups.has(key)){groups.set(key,{line,rows:[]});out.push(groups.get(key));}
  groups.get(key).rows.push({line,r});
 });
 return out.map(g=>{
  if(!g.rows)return g;
  const [p]=buildProducts(g.rows.map(({r},i)=>({...r,name:i?'':r.group}))),built=p.groups[0],errors=p.errors.map(m=>m.replace(/^Linha (\d+): /,(_,n)=>`Linha ${g.rows[Number(n)-2].line}: `));
  if(!built.items.length)errors.push('Grupo sem itens.');
  return{line:g.line,...built,errors};
 });
}

const groupBase=name=>nameKey(String(name).split(' · ')[0]);
const signature=g=>JSON.stringify([g.kind,g.min,g.max,g.repeat==='Sim'||g.repeat===true,g.items.map(x=>[nameKey(x.name),Number(x.price)]).sort((a,b)=>a[0]<b[0]?-1:1)]);
const many=(n,one,more)=>`${n} ${n===1?one:more}`;
export function describeProduct(p){
 const parts=[];if(p.variants?.length)parts.push(many(p.variants.length,'tamanho','tamanhos'));
 for(const g of p.groups||[])parts.push(g.items.length?`${g.name} (${g.items.length})`:g.name);
 return parts.join(' · ');
}

// products: saída de buildProducts. save(key,data,id?) grava e valida; transaction aceita aninhamento (savepoint).
export function importProducts({products,groups:sheet=[],rows,save,transaction,update=false}){
 const totals={novo:0,completado:0,existente:0,erro:0},result=[],push=(p,action,extra={})=>{totals[action]++;result.push({line:p.line,action,name:clean(p.name),...extra});};
 const byName=new Map(),byCode=new Map(),index=p=>{const n=nameKey(p.name);if(!byName.has(n))byName.set(n,p);if(clean(p.barcode))byCode.set(clean(p.barcode),p);};
 rows('produtos-lanchonete').forEach(index);
 let categories=rows('categorias-produtos-lanchonete'),groups=rows('grupos-complementos');
 const problem=message=>Object.assign(new Error(message),{status:400});
 // Mínimo e máximo em branco: adicionais são opcionais e sem limite; sabores pedem ao menos um.
 const complete=(input,sizes=[])=>{const flavors=input.kind==='Sabores',top=Math.max(1,...sizes.map(v=>Number(v.maxFlavors)||0)),min=input.min??(flavors?1:0);return normalizeGroup({...input,name:clean(input.name),min,max:input.max??Math.max(min,flavors?top:Math.min(50,input.items.length))});};
 // Mesmo grupo (nome, itens e preços) é aproveitado; com itens diferentes, ganha o nome do produto para não confundir.
 function groupId(input,productName,sizes){
  const base=clean(input.name);if(!base)throw problem('Há um grupo sem nome.');
  if(!Array.isArray(input.items)||!input.items.length){
   const found=groups.find(g=>nameKey(g.name)===nameKey(base));if(!found)throw problem(`O grupo ${base} não tem itens e ainda não existe no cadastro.`);return found.id;
  }
  const g=complete(input,sizes);
  const same=groups.find(x=>x.status!=='Inativo'&&groupBase(x.name)===groupBase(base)&&signature(x)===signature(g));if(same)return same.id;
  const taken=n=>groups.some(x=>nameKey(x.name)===nameKey(n));let name=base;
  if(taken(name)){name=`${base} · ${productName}`.slice(0,80);for(let i=2;taken(name);i++)name=`${base} · ${productName}`.slice(0,76)+' '+i;}
  const saved=save('grupos-complementos',{...g,name,repeat:g.repeat?'Sim':'Não',status:'Ativo'});groups=[...groups,saved];return saved.id;
 }
 function categoryId(name){
  if(!clean(name))return '';
  const found=categories.find(c=>nameKey(c.name)===nameKey(name));if(found)return found.id;
  const saved=save('categorias-produtos-lanchonete',{name:clean(name),status:'Ativo'});categories=[...categories,saved];return saved.id;
 }
 const sectorOf=v=>{const k=nameKey(v);return k==='cozinha'?'Cozinha':k==='bar'?'Bar':'Nenhum';};
 // Aba de adicionais: cria os grupos novos e, nos que já existem, só inclui os itens que faltam.
 const groupTotals={novo:0,completado:0,existente:0,erro:0},groupRows=[];
 for(const input of sheet){
  const note=(action,message)=>{groupTotals[action]++;groupRows.push({line:input.line,action,name:clean(input.name),message});};
  if(input.errors?.length){note('erro',input.errors.join(' '));continue;}
  try{
   if(!Array.isArray(input.items)||!input.items.length)throw problem('Grupo sem itens.');
   const found=groups.find(g=>nameKey(g.name)===nameKey(input.name));
   if(!found){const g=complete(input),saved=transaction(()=>save('grupos-complementos',{...g,repeat:g.repeat?'Sim':'Não',status:'Ativo'}));groups=[...groups,saved];note('novo',g.items.map(x=>x.name).join(', '));continue;}
   const twin=x=>found.items.find(y=>nameKey(y.name)===nameKey(x.name)),missing=input.items.filter(x=>!twin(x));
   const kept=found.kind==='Retiradas'?[]:input.items.filter(x=>twin(x)&&Number(twin(x).price)!==Number(x.price)).map(x=>x.name),warn=kept.length?`Preço do cadastro mantido em ${kept.join(', ')}.`:'';
   if(!update||!missing.length){note('existente',warn);continue;}
   // Grupo sem limite (máximo igual ao total de itens) continua sem limite.
   const saved=transaction(()=>save('grupos-complementos',{...found,items:[...found.items,...missing],max:found.kind==='Complementos'&&found.max===found.items.length&&found.max>1?Math.min(50,found.max+missing.length):found.max},found.id));
   groups=groups.map(g=>g.id===saved.id?saved:g);note('completado',`Inclui: ${missing.map(x=>x.name).join(', ')}. ${warn}`.trim());
  }catch(e){if(!e.status||e.status>=500)throw e;note('erro',e.message);}
 }
 for(const p of products){
  if(p.repeated){push(p,'existente',{message:`Repetido no arquivo (linha ${p.repeated})`});continue;}
  if(p.errors?.length){push(p,'erro',{message:p.errors.join(' ')});continue;}
  const before={categories,groups};
  try{
   const name=clean(p.name);if(!name)throw problem('Nome em branco.');if(name.length>120)throw problem('Nome muito longo.');
   const variants=Array.isArray(p.variants)?p.variants:[],list=Array.isArray(p.groups)?p.groups:[];
   const found=(clean(p.barcode)&&byCode.get(clean(p.barcode)))||byName.get(nameKey(name));
   if(found&&!(clean(p.barcode)&&clean(found.barcode)&&clean(p.barcode)!==clean(found.barcode))){
    const have=new Set((found.groups||[]).map(id=>groups.find(g=>g.id===id)).filter(Boolean).map(g=>groupBase(g.name)));
    const add=list.filter(g=>!have.has(groupBase(g.name))),sizes=found.variants?.length?[]:variants,fields=[];
    const fill={category:!found.categoryId&&clean(p.category),barcode:!clean(found.barcode)&&clean(p.barcode),description:!clean(found.description)&&clean(p.description)};
    if(sizes.length)fields.push(many(sizes.length,'tamanho','tamanhos'));for(const g of add)fields.push(g.name);
    if(fill.category)fields.push('Categoria');if(fill.barcode)fields.push('Código de barras');if(fill.description)fields.push('Descrição');
    if(!update||!fields.length){push(p,'existente',{match:found.name});continue;}
    const saved=transaction(()=>{
     const next={...found};if(fill.category)next.categoryId=categoryId(p.category);if(fill.barcode)next.barcode=clean(p.barcode);if(fill.description)next.description=clean(p.description);
     if(sizes.length)next.variants=sizes;
     if(add.length)next.groups=[...(found.groups||[]),...add.map(g=>groupId(g,name,sizes.length?sizes:found.variants||[]))];
     // Produto que era simples guarda o preço no tamanho "Único", como o cadastro faz.
     if(add.length&&!next.variants?.length)next.variants=[{name:'Único',price:found.value||0,cost:found.cost||0,maxFlavors:p.maxFlavors||0}];
     if(add.length)next.kind='Montável';else if(sizes.length&&(next.kind||'Simples')==='Simples')next.kind='Tamanhos';
     return save('produtos-lanchonete',next,found.id);
    });
    Object.assign(found,saved);index(found);push(p,'completado',{match:found.name,fields});continue;
   }
   if(variants.some(v=>v?.price==null))throw problem('Há um tamanho sem preço.');
   if(!variants.length&&p.value==null)throw problem('Falta o preço de venda.');
   const saved=transaction(()=>{
    const sizes=variants.length?variants:list.length?[{name:'Único',price:p.value,cost:p.cost||0,maxFlavors:p.maxFlavors||0}]:[];
    const data={name,categoryId:categoryId(p.category),barcode:clean(p.barcode),description:clean(p.description),sector:sectorOf(p.sector),status:'Ativo',cost:p.cost??0,value:p.value??0,stock:p.stock??0,minimum:0,
     // Sem estoque no arquivo: o produto não controla estoque, para não travar a venda com saldo zero.
     stockControl:p.stock==null?'Não':'Sim',kind:list.length?'Montável':variants.length?'Tamanhos':'Simples',variants:sizes,groups:list.map(g=>groupId(g,name,sizes))};
    normalizeProduct(data);return save('produtos-lanchonete',data);
   });
   index(saved);push(p,'novo',{detail:describeProduct(p)});
  }catch(e){if(e.status&&e.status>=500||!e.status)throw e;({categories,groups}=before);push(p,'erro',{message:e.message});}
 }
 return{totals,rows:result,groups:{totals:groupTotals,rows:groupRows}};
}
