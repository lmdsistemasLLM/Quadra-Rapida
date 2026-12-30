// Importação de produtos (CSV) com tamanhos, acréscimos, complementos, sabores e retiradas.
// buildProducts junta as linhas do arquivo em produtos (roda no navegador, em /product-import.mjs);
// importProducts grava no servidor, um produto por vez: o que tem erro não entra pela metade.
import {normalizeGroup,normalizeProduct} from './catalog.mjs';

export const PRODUCT_FIELDS=[['id','Código do sistema (id)'],['name','Nome do produto'],['category','Categoria'],['size','Tamanho'],['value','Preço de venda'],['cost','Custo'],['stock','Estoque'],['barcode','Código de barras / SKU'],['description','Descrição'],['sector','Setor de preparo'],['maxFlavors','Máx. de sabores do tamanho'],
 ['groups','Adicionais já cadastrados (nomes dos grupos)'],['addons','Acréscimos (lista)'],['complements','Complementos (lista)'],['removals','Retiradas (lista)'],['flavors','Sabores (lista)'],
 ['group','Grupo: nome'],['groupKind','Grupo: tipo'],['min','Grupo: mínimo'],['max','Grupo: máximo'],['repeat','Grupo: pode repetir'],['item','Item do grupo: nome'],['itemPrice','Item do grupo: preço']];
const LISTS={addons:['Acréscimos','Complementos'],complements:['Complementos','Complementos'],removals:['Retiradas','Retiradas'],flavors:['Sabores','Sabores']};
const SYNONYMS={
 id:['id','id do sistema'],
 name:['nome','produto','nome do produto','nome produto','item do cardapio','descricao do produto','titulo'],category:['categoria','grupo de produto','grupo de produtos','secao','departamento','familia'],
 size:['tamanho','variacao','variacoes','tamanho variacao','opcao de tamanho'],value:['valor','preco','preco de venda','preco venda','valor de venda','valor venda','preco unitario','valor unitario'],
 cost:['custo','preco de custo','preco custo','valor de custo','valor custo'],stock:['estoque','quantidade','qtd','saldo','estoque atual','quantidade em estoque','estoque inicial'],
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
// Com "|" na célula, só ele separa: nome de grupo pode ter vírgula.
const groupNames=v=>String(v??'').split(String(v).includes('|')?/\|/:/[;\n,]/).map(clean).filter(Boolean);
function kindOf(value,groupName){
 const k=nameKey(value)||nameKey(groupName);
 if(/retir|remov|^sem\b|tirar/.test(k))return 'Retiradas';
 return /sabor/.test(k)?'Sabores':'Complementos';
}

// rows: linhas já mapeadas para PRODUCT_FIELDS. Linha sem nome continua o produto de cima.
export function buildProducts(rows){
 const list=[],byName=new Map(),byId=new Map();let current=null;
 rows.forEach((raw,index)=>{
  const line=index+2,r={};for(const [k] of PRODUCT_FIELDS)r[k]=LISTS[k]||k==='groups'?String(raw?.[k]??'').trim():clean(raw?.[k]);
  if(!Object.values(r).some(Boolean))return;
  const extra=r.size||r.group||r.item||r.groups||Object.keys(LISTS).some(k=>r[k]);
  let p=current,created=false;
  if(r.name){
   p=byName.get(nameKey(r.name));
   // Com o id da planilha exportada, vale o id: nomes iguais com ids diferentes são produtos diferentes.
   if(r.id&&byId.has(r.id))p=byId.get(r.id);else if(p?.id&&r.id)p=null;
   // Mesmo nome com outro código de barras e sem tamanho nem grupo: são produtos diferentes.
   if(p&&!extra&&r.barcode&&p.barcode&&r.barcode!==p.barcode)p=null;
   else if(p&&!extra&&current!==p){list.push({line,name:r.name,repeated:p.line});return;}
   else if(p&&!extra){if(r.value===p.rawValue||!r.value)return list.push({line,name:r.name,repeated:p.line});}
   if(!p){p={line,id:'',name:r.name,category:'',barcode:'',description:'',sector:'',value:null,cost:null,stock:null,variants:[],groups:[],errors:[]};created=true;list.push(p);if(!byName.has(nameKey(r.name)))byName.set(nameKey(r.name),p);}
   if(r.id&&!p.id){p.id=r.id;byId.set(r.id,p);}
   current=p;
  }
  if(!p){list.push({line,name:'',errors:['Linha sem o nome do produto.']});return;}
  const bad=message=>{const m=line===p.line?message:`Linha ${line}: ${message}`;if(!p.errors.includes(m))p.errors.push(m);};
  if(r.id&&r.name&&nameKey(r.name)!==nameKey(p.name))bad(`o mesmo id está com dois nomes (${p.name} e ${r.name}). Em produto novo, deixe o id em branco.`);
  if(r.id&&p.category&&r.category&&nameKey(r.category)!==nameKey(p.category))bad('o produto está com duas categorias.');
  const number=(k,label)=>{const n=parseMoney(r[k]);if(Number.isNaN(n)||n<0){bad(`${label} inválido: ${r[k]}`);return null;}return n;};
  const whole=(k,label)=>{const key=nameKey(r[k]);if(k==='min'&&YES.includes(key)&&key!=='1')return 1;if(k==='min'&&NO.includes(key))return 0;const n=number(k,label);if(n!=null&&!Number.isInteger(n)){bad(`${label} precisa ser um número inteiro.`);return null;}return n;};
  for(const k of ['category','barcode','description','sector'])if(!p[k]&&r[k])p[k]=r[k];
  const value=number('value','Preço'),cost=number('cost','Custo'),stock=whole('stock','Estoque');
  if(p.stock==null)p.stock=stock;
  if(r.size){
   const v=p.variants.find(x=>nameKey(x.name)===nameKey(r.size)),flavors=whole('maxFlavors','Máximo de sabores');
   if(!v)p.variants.push({name:r.size,price:value,cost,maxFlavors:flavors||0,line});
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
  for(const n of groupNames(r.groups))group(n,'Complementos');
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
 const mapping=guessProductMapping(header).map((f,i)=>f==='value'?'itemPrice':nameKey(header[i])==='tipo'?'groupKind':f),groups=new Map(),out=[],ids=new Map();let last='',lastId='';
 const read=row=>{const r={};mapping.forEach((f,c)=>{const v=clean(row[c]);if(f&&v)r[f]=v;});return r;};
 for(const r of body.map(read))if(r.id&&r.group&&!ids.has(nameKey(r.group)))ids.set(nameKey(r.group),r.id);
 body.forEach((row,i)=>{
  const line=i+2,r=read(row);if(!r.group&&!r.item)return;
  if(r.group){last=r.group;lastId=r.id||ids.get(nameKey(r.group))||'';}else r.group=last;
  const id=r.id||lastId,key=id?'id:'+id:nameKey(r.group);delete r.id;
  if(!key){out.push({line,name:r.item,errors:['Linha sem o nome do grupo.']});return;}
  if(!groups.has(key)){groups.set(key,{line,id,rows:[]});out.push(groups.get(key));}
  groups.get(key).rows.push({line,r});
 });
 return out.map(g=>{
  if(!g.rows)return g;
  const names=[...new Set(g.rows.map(({r})=>nameKey(r.group)))],title=g.rows[0].r.group;
  if(names.length>1)return{line:g.line,id:g.id,name:title,items:[],errors:['O mesmo id está com dois nomes. Em grupo novo, deixe o id em branco.']};
  const [p]=buildProducts(g.rows.map(({r},i)=>({...r,name:i?'':r.group}))),built=p.groups[0],errors=p.errors.map(m=>m.replace(/^Linha (\d+): /,(_,n)=>`Linha ${g.rows[Number(n)-2].line}: `));
  if(!built.items.length)errors.push('Grupo sem itens.');
  return{line:g.line,id:g.id,...built,errors};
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
export function importProducts({products,groups:sheet=[],rows,save,transaction,update=false,overwrite=false}){
 update||=overwrite;
 const totals={novo:0,completado:0,existente:0,erro:0},result=[],push=(p,action,extra={})=>{totals[action]++;result.push({line:p.line,action,name:clean(p.name),...extra});};
 const byName=new Map(),byCode=new Map(),index=p=>{const n=nameKey(p.name);if(!byName.has(n))byName.set(n,p);if(clean(p.barcode))byCode.set(clean(p.barcode),p);};
 const byId=new Map(rows('produtos-lanchonete').map(p=>[p.id,p]));rows('produtos-lanchonete').forEach(p=>{index(byId.get(p.id));});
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
 // Atualização completa: o que veio preenchido e diferente troca o cadastro; em branco não muda e nada é apagado.
 const cents=v=>Math.round(Number(v||0)*100),differs=(a,b)=>b!=null&&cents(a)!==cents(b),price=v=>cents(v)/100;
 function productChanges(found,p,known){
  const next={...found},changes=[],set=(key,label,from,to)=>{next[key]=to;changes.push({label,from:from||'',to});};
  const name=clean(p.name),code=clean(p.barcode),about=clean(p.description);
  if(known&&name!==clean(found.name)){const other=byName.get(nameKey(name));if(other&&other.id!==found.id&&nameKey(name)!==nameKey(found.name))throw problem(`Já existe outro produto com o nome ${name}.`);set('name','Nome',found.name,name);}
  if(code&&code!==clean(found.barcode)){const other=byCode.get(code);if(other&&other.id!==found.id)throw problem(`O código de barras ${code} já é do produto ${other.name}.`);set('barcode','Código de barras',found.barcode,code);}
  if(about&&about!==clean(found.description))set('description','Descrição',found.description,about);
  const category=categories.find(c=>c.id===found.categoryId)?.name||'';
  if(clean(p.category)&&nameKey(p.category)!==nameKey(category))set('category','Categoria',category,clean(p.category));
  if(clean(p.sector)&&sectorOf(p.sector)!==(found.sector||'Nenhum'))set('sector','Setor',found.sector||'Nenhum',sectorOf(p.sector));
  const sizes=(found.variants||[]).map(v=>({...v})),incoming=Array.isArray(p.variants)?p.variants:[];let costs=false;
  const apply=(v,data,label)=>{
   if(differs(v.price,data.price)){changes.push({label:label||'Preço',from:price(v.price),to:price(data.price),money:true});v.price=price(data.price);}
   if(differs(v.cost,data.cost)){changes.push({label:label?`Custo de ${label}`:'Custo',from:price(v.cost),to:price(data.cost),money:true});v.cost=price(data.cost);costs=true;}
   if(data.maxFlavors&&data.maxFlavors!==(v.maxFlavors||0)){changes.push({label:label?`Máx. de sabores de ${label}`:'Máx. de sabores',from:String(v.maxFlavors||0),to:String(data.maxFlavors)});v.maxFlavors=data.maxFlavors;}
  };
  if(incoming.length)for(const x of incoming){
   const v=sizes.find(y=>nameKey(y.name)===nameKey(x.name));
   if(v)apply(v,x,v.name);
   else{if(x.price==null)throw problem('Há um tamanho sem preço.');sizes.push({name:clean(x.name),price:x.price,cost:x.cost||0,maxFlavors:x.maxFlavors||0});changes.push({label:`Novo tamanho ${clean(x.name)}`,from:'',to:price(x.price),money:true});}
  }else if(sizes.length===1)apply(sizes[0],{price:p.value,cost:p.cost,maxFlavors:p.maxFlavors});
  else if(sizes.length){if(p.value!=null||p.cost!=null)throw problem('Este produto tem tamanhos. Informe o tamanho de cada preço.');}
  else{
   if(differs(found.value,p.value)){changes.push({label:'Preço',from:price(found.value),to:price(p.value),money:true});next.value=price(p.value);}
   if(differs(found.cost,p.cost)){changes.push({label:'Custo',from:price(found.cost),to:price(p.cost),money:true});next.cost=price(p.cost);}
  }
  const have=(found.groups||[]).map(id=>groups.find(g=>g.id===id)).filter(Boolean),add=(Array.isArray(p.groups)?p.groups:[]).filter(g=>{
   if(have.some(x=>nameKey(x.name)===nameKey(g.name)))return false;
   // Só o nome: vale o grupo exato. Com itens no arquivo, o grupo já ligado ao produto é o mesmo.
   const exact=!g.items?.length&&groups.some(x=>nameKey(x.name)===nameKey(g.name));return exact||!have.some(x=>groupBase(x.name)===groupBase(g.name));});
  for(const g of add)changes.push({label:'Novo grupo',from:'',to:clean(g.name)});
  // Produto que era simples guarda o preço no tamanho "Único", como o cadastro faz.
  if(add.length&&!sizes.length)sizes.push({name:'Único',price:next.value||0,cost:next.cost||0,maxFlavors:p.maxFlavors||0});
  next.variants=sizes;if(costs)next.cost=0;// o cadastro recalcula o custo pelos tamanhos
  if(add.length)next.kind='Montável';else if(sizes.length&&(next.kind||'Simples')==='Simples')next.kind='Tamanhos';
  return{next,changes,add,sizes};
 }
 function groupChanges(found,input,missing){
  const next={...found,items:found.items.map(x=>({...x}))},changes=[],name=clean(input.name);
  if(clean(input.id)===found.id&&name!==clean(found.name)){changes.push({label:'Nome',from:found.name,to:name});next.name=name;}
  if(found.kind!=='Retiradas')for(const x of input.items){const y=next.items.find(i=>nameKey(i.name)===nameKey(x.name));if(y&&differs(y.price,x.price)){changes.push({label:y.name,from:price(y.price),to:price(x.price),money:true});y.price=price(x.price);}}
  for(const x of missing){next.items.push(x);changes.push(found.kind==='Retiradas'?{label:'Novo item',from:'',to:x.name}:{label:`Novo item ${x.name}`,from:'',to:price(x.price),money:true});}
  if(found.kind!=='Retiradas'){
   if(input.min!=null&&input.min!==found.min){changes.push({label:'Mínimo',from:String(found.min),to:String(input.min)});next.min=input.min;}
   if(input.max!=null&&input.max!==found.max){changes.push({label:'Máximo',from:String(found.max),to:String(input.max)});next.max=input.max;}
   // Grupo sem limite (máximo igual ao total de itens) continua sem limite.
   else if(missing.length&&found.kind==='Complementos'&&found.max===found.items.length&&found.max>1)next.max=Math.min(50,next.items.length);
  }
  return{next,changes};
 }
 // Aba de adicionais: cria os grupos novos e, nos que já existem, só inclui os itens que faltam.
 const groupTotals={novo:0,completado:0,existente:0,erro:0},groupRows=[];
 for(const input of sheet){
  const note=(action,message,changes)=>{groupTotals[action]++;groupRows.push({line:input.line,action,name:clean(input.name),message,...(changes?{changes}:{})});};
  if(input.errors?.length){note('erro',input.errors.join(' '));continue;}
  try{
   if(!Array.isArray(input.items)||!input.items.length)throw problem('Grupo sem itens.');
   const found=(clean(input.id)&&groups.find(g=>g.id===clean(input.id)))||groups.find(g=>nameKey(g.name)===nameKey(input.name));
   if(!found){const g=complete(input),saved=transaction(()=>save('grupos-complementos',{...g,repeat:g.repeat?'Sim':'Não',status:'Ativo'}));groups=[...groups,saved];note('novo',g.items.map(x=>x.name).join(', '));continue;}
   const twin=x=>found.items.find(y=>nameKey(y.name)===nameKey(x.name)),missing=input.items.filter(x=>!twin(x));
   if(overwrite){
    const {next,changes}=groupChanges(found,input,missing);if(!changes.length){note('existente','');continue;}
    if(next.name!==found.name&&groups.some(g=>g.id!==found.id&&nameKey(g.name)===nameKey(next.name)))throw problem('Já existe outro grupo com este nome.');
    const saved=transaction(()=>save('grupos-complementos',next,found.id));groups=groups.map(g=>g.id===saved.id?saved:g);note('completado','',changes);continue;
   }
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
   const known=clean(p.id)&&byId.get(clean(p.id));
   if(overwrite){
    const found=known||(clean(p.barcode)&&byCode.get(clean(p.barcode)))||byName.get(nameKey(name));
    if(found&&(known||!(clean(p.barcode)&&clean(found.barcode)&&clean(p.barcode)!==clean(found.barcode)))){
     const {next,changes,add,sizes}=productChanges(found,p,!!known);
     if(!changes.length){push(p,'existente',{match:found.name});continue;}
     const saved=transaction(()=>{
      if(next.category!=null){next.categoryId=categoryId(next.category);delete next.category;}
      if(add.length)next.groups=[...(found.groups||[]),...add.map(g=>groupId(g,name,sizes))];
      return save('produtos-lanchonete',next,found.id);
     });
     Object.assign(found,saved);index(found);push(p,'completado',{match:found.name,changes});continue;
    }
   }
   const found=known||(clean(p.barcode)&&byCode.get(clean(p.barcode)))||byName.get(nameKey(name));
   if(found&&(known||!(clean(p.barcode)&&clean(found.barcode)&&clean(p.barcode)!==clean(found.barcode)))){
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

// Planilha com os produtos e adicionais do sistema, no formato que a importação lê de volta.
export function productSheet({products,categories,groups}){
 const byText=(a,b)=>String(a).localeCompare(String(b),'pt-BR',{numeric:true}),category=id=>categories.find(c=>c.id===id)?.name||'',num=v=>Number(v)?Number(v):'';
 const rows=products.filter(p=>p.status!=='Inativo').sort((a,b)=>byText(category(a.categoryId),category(b.categoryId))||byText(a.name,b.name)).flatMap(p=>{
  const sizes=(p.variants||[]).filter(v=>v.active!==false),single=!sizes.length||sizes.length===1&&(p.variants||[]).length===1&&nameKey(sizes[0].name)==='unico';
  const names=(p.groups||[]).map(id=>groups.find(g=>g.id===id)?.name).filter(Boolean),linked=names.length===1&&/[,;]/.test(names[0])?names[0]+' |':names.join(' | ');
  return(sizes.length?sizes:[{price:p.value,cost:p.cost}]).map((v,i)=>[p.name,category(p.categoryId),single?'':v.name,Number(v.price||0),num(v.cost),'',i?'':p.barcode||'',i?'':p.description||'',i||!p.sector||p.sector==='Nenhum'?'':p.sector,i?'':linked,num(v.maxFlavors),p.id]);
 });
 const addons=groups.filter(g=>g.status!=='Inativo').sort((a,b)=>byText(a.name,b.name)).flatMap(g=>{const free=g.kind==='Retiradas';return(g.items||[]).map((x,i)=>[g.name,i?'':g.kind||'Complementos',i||free?'':Number(g.min||0),i||free?'':Number(g.max||1),x.name,free?'':Number(x.price||0),g.id]);});
 const col=(title,width,highlight)=>({title,width,...(highlight?{highlight}:{})});
 return[{name:'Produtos',columns:[col('nome',34),col('categoria',20),col('tamanho',14),col('valor',12,true),col('custo',12,true),col('estoque_inicial',15),col('codigo_barras',18),col('descricao',36),col('setor',12),col('grupos',40),col('max_sabores',13),col('id',38)],rows},
  {name:'Adicionais',columns:[col('grupo',32),col('tipo',16),col('minimo',10),col('maximo',10),col('item',30),col('valor_item',12,true),col('id',38)],rows:addons},
  {name:'Como alterar',columns:[col('Como alterar',115)],rows:[['1. Mude os preços na coluna valor (aba Produtos) e na coluna valor_item (aba Adicionais).'],['2. Célula em branco não muda nada no sistema. Apagar uma linha não apaga o produto.'],['3. Produto novo: escreva em uma linha nova e deixe a coluna id em branco. Para outro tamanho, repita o nome do produto.'],['4. estoque_inicial vale só para produto novo. O estoque dos outros muda em Lanchonete › Estoque.'],['5. Não altere a coluna id. É ela que liga a linha ao produto certo, mesmo quando você troca o nome.'],['6. Para trocar o nome de um tamanho ou de um item, ou tirar um grupo do produto, use o cadastro no sistema.'],['7. Salve e envie em Lanchonete › Produtos › Importação. Você vê o antes e o depois antes de gravar.']]}];
}
