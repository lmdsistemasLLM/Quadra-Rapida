// Catálogo da lanchonete: produtos simples, com tamanhos ou montáveis (grupos de complementos e sabores).
// Usado pelo servidor (valida e calcula o preço que vale) e pelo navegador (mostra o preço enquanto monta).
export const PRODUCT_KINDS=['Simples','Tamanhos','Montável'];
export const GROUP_KINDS=['Complementos','Sabores','Retiradas'];
export const ORDER_TYPES=['Balcão','Comanda','Mesa','Viagem'];
export const PAYMENTS=['Dinheiro','Pix','Cartão de débito','Cartão de crédito'];
const cents=n=>Math.round(Number(n||0)*100);
const money=n=>Math.round(Number(n||0)*100)/100;
const text=(v,max=120)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
const uid=()=>globalThis.crypto?.randomUUID?globalThis.crypto.randomUUID():Math.random().toString(36).slice(2)+Date.now().toString(36);
const safeId=v=>/^[a-zA-Z0-9-]{1,64}$/.test(String(v||''))?String(v):uid();
const err=message=>Object.assign(new Error(message),{status:400});
const priceOf=(v,label)=>{const n=Number(String(v??0).toString().replace(',','.'));if(!Number.isFinite(n)||n<0||n>100000)throw err('Preço inválido em '+label+'.');return money(n);};
const yes=v=>v===true||v==='true'||v==='on'||v==='Sim';
// O cadastro guarda repeat como 'Sim'/'Não'; a string 'Não' não pode contar como verdadeira.
export const groupRepeats=g=>!['Sabores','Retiradas'].includes(g?.kind)&&yes(g?.repeat);
// Retirada: o item é um ingrediente que vem no produto e o cliente pede para tirar. Não muda o preço.
export const removalLabel=name=>/^sem\s/i.test(name)?name:'Sem '+name.replace(/^./,c=>c.toLowerCase());

// Grupo: {name,kind,min,max,repeat,pricing,items:[{id,name,price,available}]}
export function normalizeGroup(input){
 const name=text(input.name,80);if(!name)throw err('Dê um nome ao grupo.');
 const kind=GROUP_KINDS.includes(input.kind)?input.kind:'Complementos';
 const removal=kind==='Retiradas',items=Array.isArray(input.items)?input.items:[];
 const min=removal?0:Number(input.min??0),max=removal?Math.max(1,Math.min(50,items.length)):Number(input.max??1);
 if(!Number.isInteger(min)||min<0||min>50)throw err('Mínimo de escolhas inválido.');
 if(!Number.isInteger(max)||max<1||max>50)throw err('Máximo de escolhas inválido.');
 if(min>max)throw err('O mínimo não pode ser maior que o máximo.');
 if(!items.length)throw err('Adicione ao menos um item ao grupo.');if(items.length>100)throw err('Use até 100 itens por grupo.');
 const seen=new Set();
 const list=items.map(x=>{const id=safeId(x.id);if(seen.has(id))throw err('Item repetido no grupo.');seen.add(id);const n=text(x.name,80);if(!n)throw err('Há um item sem nome no grupo.');return{id,name:n,price:removal?0:priceOf(x.price,n),available:x.available!==false&&x.available!=='false'};});
 return{name,kind,min,max,repeat:kind==='Complementos'&&yes(input.repeat),pricing:input.pricing==='media'?'media':'maior',items:list};
}

// O produto pode usar só parte dos itens de um grupo: hiddenItems guarda os que não valem para ele ({grupo:[itens]}).
export function productGroup(product,group){
 const off=product?.hiddenItems?.[group.id];if(!off?.length)return group;
 const items=group.items.filter(x=>!off.includes(x.id));
 return{...group,items,min:Math.min(group.min,items.length)};
}

// Produto: kind, variants [{id,name,price,cost,maxFlavors,active}], groups [groupId], stockControl, description.
export function normalizeProduct(d,{groupExists=()=>true}={}){
 const kind=PRODUCT_KINDS.includes(d.kind)?d.kind:'Simples';
 const out={kind,description:text(d.description,500),stockControl:d.stockControl==='Não'?'Não':'Sim'};
 const variants=kind==='Simples'?[]:(Array.isArray(d.variants)?d.variants:[]);
 if(variants.length>30)throw err('Use até 30 tamanhos.');
 const seen=new Set();
 out.variants=variants.map(v=>{const id=safeId(v.id);if(seen.has(id))throw err('Tamanho repetido.');seen.add(id);const n=text(v.name,60);if(!n)throw err('Há um tamanho sem nome.');const flavors=v.maxFlavors===''||v.maxFlavors==null?0:Number(v.maxFlavors);if(!Number.isInteger(flavors)||flavors<0||flavors>8)throw err('Máximo de sabores deve ser de 0 a 8.');return{id,name:n,price:priceOf(v.price,n),cost:priceOf(v.cost,n),maxFlavors:flavors,active:v.active!==false&&v.active!=='false'};});
 if(kind==='Tamanhos'&&out.variants.filter(v=>v.active).length<1)throw err('Cadastre ao menos um tamanho ativo.');
 const groups=kind==='Simples'?[]:[...new Set(Array.isArray(d.groups)?d.groups.map(String):[])];
 if(groups.length>12)throw err('Use até 12 grupos por produto.');
 for(const g of groups)if(!groupExists(g))throw err('Grupo de complementos não encontrado.');
 if(kind==='Montável'&&!groups.length)throw err('Produto montável precisa de ao menos um grupo de complementos.');
 out.groups=groups;
 const hidden=d.hiddenItems&&typeof d.hiddenItems==='object'&&!Array.isArray(d.hiddenItems)?d.hiddenItems:{};
 out.hiddenItems=Object.fromEntries(groups.filter(g=>Array.isArray(hidden[g])&&hidden[g].length).map(g=>[g,[...new Set(hidden[g].map(String))].slice(0,100)]));
 const active=out.variants.filter(v=>v.active);
 if(active.length)out.value=Math.min(...active.map(v=>v.price));
 if(active.length&&!Number(d.cost))out.cost=Math.min(...active.map(v=>v.cost));
 return out;
}

// Calcula uma linha do pedido a partir do cadastro (nunca do preço enviado pelo navegador).
// line: {productId,variantId,options:[{groupId,itemId,quantity}],note,quantity}
export function priceLine(product,line,getGroup){
 if(!product)throw err('Produto inválido.');
 const kind=product.kind||'Simples';
 let base=money(product.value),variant=null;
 const variants=(product.variants||[]).filter(v=>v.active!==false);
 if(kind!=='Simples'&&variants.length){
  variant=variants.find(v=>v.id===line.variantId);
  if(!variant)throw err('Escolha o tamanho de '+product.name+'.');
  base=money(variant.price);
 }
 const chosen=Array.isArray(line.options)?line.options:[];
 if(chosen.length>200)throw err('Complementos demais.');
 const options=[];let extra=0;
 for(const gid of product.groups||[]){
  const found=getGroup(gid);if(!found)continue;const group=productGroup(product,{...found,id:gid});if(!group.items.length)continue;
  const picks=chosen.filter(o=>o.groupId===gid);
  let max=group.max,min=group.min;
  if(group.kind==='Sabores'&&variant?.maxFlavors){max=variant.maxFlavors;min=Math.min(min||1,max);}
  const repeat=groupRepeats(group);
  const total=picks.reduce((s,o)=>s+(repeat?Math.max(1,Number(o.quantity)||1):1),0);
  if(new Set(picks.map(o=>o.itemId)).size!==picks.length)throw err(`Item repetido em ${group.name}.`);
  if(total<min)throw err(`${product.name}: escolha ${min===1?'1 opção':'ao menos '+min} em ${group.name}.`);
  if(total>max)throw err(`${product.name}: escolha até ${max} em ${group.name}.`);
  const items=picks.map(o=>{const it=group.items.find(x=>x.id===o.itemId);if(!it)throw err(`Opção inválida em ${group.name}.`);if(it.available===false)throw err(`${it.name} está em falta.`);const q=repeat?Math.max(1,Math.min(10,Number(o.quantity)||1)):1;return{groupId:gid,groupName:group.name,itemId:it.id,name:group.kind==='Retiradas'?removalLabel(it.name):it.name,price:group.kind==='Retiradas'?0:money(it.price),quantity:q,...(group.kind==='Retiradas'?{removed:true}:{})};});
  if(group.kind==='Sabores'&&items.length){
   const prices=items.map(i=>i.price);
   const add=group.pricing==='media'?prices.reduce((a,b)=>a+b,0)/prices.length:Math.max(...prices);
   extra+=money(add);
   const part=items.length>1?`1/${items.length} `:'';
   items.forEach(i=>{i.fraction=part;});
  }else extra+=items.reduce((s,i)=>s+i.price*i.quantity,0);
  options.push(...items);
 }
 const unknown=chosen.find(o=>!(product.groups||[]).includes(o.groupId));if(unknown)throw err('Complemento não pertence ao produto.');
 const quantity=Number(line.quantity);
 if(!Number.isInteger(quantity)||quantity<=0||quantity>10000)throw err('Quantidade de produto inválida.');
 return{productId:product.id,name:product.name,variantId:variant?.id||'',variantName:variant?.name||'',options,note:text(line.note,140),quantity,unitPrice:money(base+extra)};
}

export const lineLabel=x=>[x.name,x.variantName].filter(Boolean).join(' · ');
export const optionsLabel=x=>(x.options||[]).map(o=>`${o.fraction||''}${o.quantity>1?o.quantity+'× ':''}${o.name}`).join(', ');
export const orderSubtotal=items=>money((items||[]).reduce((s,x)=>s+cents(x.unitPrice)*x.quantity,0)/100);

export const PDV_DEFAULTS={mode:'Balcão',requireTarget:false,askCustomer:'Opcional',serviceFee:10,allowNegativeStock:false,discountMax:10,cardSize:'M',showPhotos:true,theme:'claro',shortcuts:true,comandas:50,idleSeconds:60,idleTitle:'Caixa livre',autoFullscreen:false,idleOnOpen:false,showFeatured:true};
export function normalizePdvConfig(input={}){
 const c={...PDV_DEFAULTS};
 if(ORDER_TYPES.includes(input.mode))c.mode=input.mode;
 c.requireTarget=yes(input.requireTarget);
 if(['Não','Opcional','Sempre'].includes(input.askCustomer))c.askCustomer=input.askCustomer;
 const pct=(v,d)=>{const n=Number(String(v??d).replace(',','.'));if(!Number.isFinite(n)||n<0||n>100)throw err('Percentual inválido.');return money(n);};
 c.serviceFee=pct(input.serviceFee,c.serviceFee);c.discountMax=pct(input.discountMax,c.discountMax);
 c.allowNegativeStock=yes(input.allowNegativeStock);
 if(['P','M','G'].includes(input.cardSize))c.cardSize=input.cardSize;
 c.showPhotos=input.showPhotos===undefined?true:yes(input.showPhotos);
 if(['claro','escuro','arena'].includes(input.theme))c.theme=input.theme;
 c.shortcuts=input.shortcuts===undefined?true:yes(input.shortcuts);
 const comandas=Number(input.comandas??c.comandas);if(!Number.isInteger(comandas)||comandas<0||comandas>999)throw err('Quantidade de comandas deve ser de 0 a 999.');c.comandas=comandas;
 const idle=Number(input.idleSeconds??c.idleSeconds);if(!Number.isInteger(idle)||idle<0||idle>3600)throw err('Tempo para "Caixa livre" inválido.');c.idleSeconds=idle;
 c.idleTitle=text(input.idleTitle,40)||'Caixa livre';
 c.autoFullscreen=yes(input.autoFullscreen);
 c.idleOnOpen=yes(input.idleOnOpen);
 c.showFeatured=input.showFeatured===undefined?true:yes(input.showFeatured);
 return c;
}

// Gerador de mesas: "Mesa" de 1 a 20. "Mesa 1" e "Mesa 01" são a mesma mesa, então não se repetem.
const tableKey=name=>String(name??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\d+/g,n=>String(Number(n))).replace(/\s+/g,' ').trim();
export const tableOrder=(a,b)=>String(a.name).localeCompare(String(b.name),'pt-BR',{numeric:true});
export function planTables(input,names=[]){
 const prefix=text(input?.prefix,40),from=Number(input?.from),to=Number(input?.to),valid=n=>Number.isInteger(n)&&n>=1&&n<=9999;
 if(!valid(from)||!valid(to))throw err('Informe o primeiro e o último número, de 1 a 9999.');
 if(to<from)throw err('O último número deve ser maior ou igual ao primeiro.');
 if(to-from>=200)throw err('Gere até 200 mesas por vez.');
 const size=yes(input?.zeros)?Math.max(2,String(to).length):0,have=new Set(names.map(tableKey));
 return Array.from({length:to-from+1},(_,i)=>{const name=`${prefix} ${String(from+i).padStart(size,'0')}`.trim();return{name,exists:have.has(tableKey(name))};});
}
