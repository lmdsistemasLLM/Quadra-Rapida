// Documento de impressão: o mesmo formato serve para o robô (impressora térmica) e para a impressão pelo navegador.
// Linhas: {t:'center'|'text', v, b?, big?} · {t:'pair', l, r, b?} · {t:'rule'} · {t:'feed'} · {t:'image', w, h, d} (logo 1 bit, d em base64, 1 = ponto preto).
// Compartilhado com o navegador em /print-doc.mjs.

export const PRINT_ROUTES=[['balcao','Balcão'],['cozinha','Cozinha'],['bar','Bar']];
export const SECTORS=['Nenhum','Cozinha','Bar'];
export const sectorRoute=s=>s==='Cozinha'?'cozinha':s==='Bar'?'bar':'balcao';
// Colunas da fonte normal: 58 mm = 32, 80 mm = 48.
export const columnsFor=width=>Number(width)===58?32:48;

const clean=(v,max=200)=>String(v??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const brl=v=>'R$ '+(Math.round(Number(v||0)*100)/100).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');

// Imagem na via (logo ou cupom inteiro desenhado): bitmap de 1 bit, largura múltipla de 8 até 576 pontos (bobina de 80 mm), até 200 linhas por bloco.
export const LOGO_MAX={w:576,h:200};
export function normalizeImage(x){
 const w=Number(x?.w),h=Number(x?.h),d=String(x?.d||'');
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<8||w>LOGO_MAX.w||w%8||h<1||h>LOGO_MAX.h||!/^[A-Za-z0-9+/]+=*$/.test(d))throw new Error('Imagem do cupom inválida.');
 let size;try{size=atob(d).length;}catch{throw new Error('Imagem do cupom inválida.');}
 if(size!==w/8*h)throw new Error('Imagem do cupom inválida.');
 return{w,h,d};
}
// Imagem BMP de 1 bit para mostrar o logo no navegador (prévia e impressão sem robô).
export function imageDataUrl({w,h,d}){
 const src=atob(d),rowIn=w/8,rowOut=Math.ceil(rowIn/4)*4,size=62+rowOut*h,b=new Uint8Array(size),v=new DataView(b.buffer);
 b[0]=0x42;b[1]=0x4d;v.setUint32(2,size,true);v.setUint32(10,62,true);v.setUint32(14,40,true);v.setInt32(18,w,true);v.setInt32(22,h,true);v.setUint16(26,1,true);v.setUint16(28,1,true);v.setUint32(34,rowOut*h,true);v.setUint32(46,2,true);
 b[54]=255;b[55]=255;b[56]=255;// cor 0 = branco; cor 1 = preto (já zerada)
 for(let y=0;y<h;y++)for(let x=0;x<rowIn;x++)b[62+(h-1-y)*rowOut+x]=src.charCodeAt(y*rowIn+x);
 let bin='';for(const c of b)bin+=String.fromCharCode(c);return 'data:image/bmp;base64,'+btoa(bin);
}

// Confere o que vem do navegador: só os tipos conhecidos, textos curtos, no máximo 300 linhas.
export function normalizeDoc(doc){
 if(!doc||typeof doc!=='object'||!Array.isArray(doc.lines))throw new Error('Documento de impressão inválido.');
 if(!doc.lines.length||doc.lines.length>300)throw new Error('O documento precisa ter de 1 a 300 linhas.');
 const lines=doc.lines.map(x=>{
  if(!x||typeof x!=='object')throw new Error('Linha de impressão inválida.');
  if(x.t==='rule'||x.t==='feed')return{t:x.t};
  if(x.t==='image')return{t:'image',...normalizeImage(x)};
  if(x.t==='pair')return{t:'pair',l:clean(x.l,120),r:clean(x.r,40),...(x.b?{b:true}:{})};
  if(x.t==='center'||x.t==='text')return{t:x.t,v:clean(x.v),...(x.b?{b:true}:{}),...(x.big?{big:true}:{})};
  throw new Error('Linha de impressão inválida.');
 });
 return{title:clean(doc.title,80)||'Impressão',lines};
}

// Quebra em linhas do tamanho da bobina. A letra grande ocupa duas colunas.
const wrap=(text,cols)=>{const out=[];let line='';for(const word of String(text).split(' ')){if(!word)continue;let w=word;while(w.length>cols){if(line){out.push(line);line='';}out.push(w.slice(0,cols));w=w.slice(cols);}if(!line)line=w;else if(line.length+1+w.length<=cols)line+=' '+w;else{out.push(line);line=w;}}if(line||!out.length)out.push(line);return out;};
const centerPad=(s,cols)=>' '.repeat(Math.max(0,Math.floor((cols-s.length)/2)))+s;

// Texto pronto para a térmica: cada linha já cortada e alinhada. O robô só aplica negrito e tamanho.
export function layoutDoc(doc,width=80){
 const cols=columnsFor(width),out=[];
 for(const x of doc.lines){
  if(x.t==='rule'){out.push({s:'-'.repeat(cols)});continue;}
  if(x.t==='feed'){out.push({s:''});continue;}
  if(x.t==='image'){out.push({s:'',img:{w:x.w,h:x.h,d:x.d}});continue;}
  if(x.t==='pair'){const r=x.r||'',room=Math.max(4,cols-r.length-1),left=wrap(x.l||'',room);left.forEach((l,i)=>out.push({s:i===left.length-1?l+' '.repeat(Math.max(1,cols-l.length-r.length))+r:l,...(x.b?{b:true}:{})}));continue;}
  const c=x.big?Math.floor(cols/2):cols;
  for(const l of wrap(x.v||'',c))out.push({s:x.t==='center'?centerPad(l,c):l,...(x.b?{b:true}:{}),...(x.big?{big:true}:{})});
 }
 return out;
}

// Sem acento para a térmica (mesma regra do robô): º vira ".", ª vira "a", ° vira "o", · vira "-", o resto fora do ASCII vira "?".
export const asciiFold=text=>String(text??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/º/g,'.').replace(/ª/g,'a').replace(/°/g,'o').replace(/·/g,'-').replace(/[^\x00-\x7f]/g,'?');

// Acentos na térmica: tabela de caracteres escolhida por destino em Configuração › Impressão.
// n = número da tabela no comando ESC t (padrão Epson, seguido pela maioria das térmicas).
const PT='áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇºª°';
const table=codes=>Object.fromEntries([...PT].map((c,i)=>[c,codes[i]]));
export const CHARSETS={
 ascii:{label:'Sem acento (funciona em todas)'},
 pc850:{label:'Com acento (PC850)',n:2,map:table([0xa0,0x85,0x83,0xc6,0x82,0x88,0xa1,0xa2,0x93,0xe4,0xa3,0x81,0x87,0xb5,0xb7,0xb6,0xc7,0x90,0xd2,0xd6,0xe0,0xe2,0xe5,0xe9,0x9a,0x80,0xa7,0xa6,0xf8])},
 pc860:{label:'Com acento (PC860)',n:3,map:table([0xa0,0x85,0x83,0x84,0x82,0x88,0xa1,0xa2,0x93,0x94,0xa3,0x81,0x87,0x86,0x91,0x8f,0x8e,0x90,0x89,0x8b,0x9f,0x8c,0x99,0x96,0x9a,0x80,0xa7,0xa6,0xf8])},
};
export const charsetOf=v=>CHARSETS[v]?v:'ascii';
// Texto da via nos bytes da tabela escolhida; o que a tabela não tem cai na regra sem acento.
export function encodeText(text,charset='ascii'){
 const map=CHARSETS[charsetOf(charset)].map,out=[];
 for(const ch of String(text??'').normalize('NFC')){if(map&&map[ch]!==undefined){out.push(map[ch]);continue;}for(const c of asciiFold(ch))out.push(c.charCodeAt(0));}
 return out;
}
// Texto como vai sair no papel (para a prévia).
export const paperText=(text,charset='ascii')=>charsetOf(charset)==='ascii'?asciiFold(text):String(text??'');

// Bytes ESC/POS de uma via. O servidor manda estes bytes prontos ao robô (1.3.0+); o celular Android usa no RawBT.
export function escposBytes(doc,width=58,{charset='ascii'}={}){
 const cs=CHARSETS[charsetOf(charset)],out=[0x1b,0x40,...(cs.n!==undefined?[0x1b,0x74,cs.n]:[])];
 for(const l of layoutDoc(doc,width)){
  if(l.img){const data=atob(l.img.d),xb=l.img.w/8;out.push(0x1b,0x61,1,0x1d,0x76,0x30,0,xb&255,xb>>8,l.img.h&255,l.img.h>>8);for(let i=0;i<data.length;i++)out.push(data.charCodeAt(i));out.push(0x1b,0x61,0);continue;}
  if(l.b)out.push(0x1b,0x45,1);if(l.big)out.push(0x1d,0x21,0x11);
  out.push(...encodeText(l.s,charset));
  out.push(0x0a);
  if(l.big)out.push(0x1d,0x21,0);if(l.b)out.push(0x1b,0x45,0);
 }
 out.push(0x1b,0x64,4,0x1d,0x56,0x42,0);
 return Uint8Array.from(out);
}

// HTML da bobina de 80 mm para quando não há robô: abre a janela de impressão do navegador.
export function docHtml(doc){
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
 const body=doc.lines.map(x=>x.t==='rule'?'<hr>':x.t==='feed'?'<br>':x.t==='image'?`<p class="c"><img src="${imageDataUrl(x)}" alt="" style="width:${(x.w/8).toFixed(1)}mm;image-rendering:pixelated"></p>`:x.t==='pair'?`<div class="pair${x.b?' b':''}"><span>${esc(x.l)}</span><span>${esc(x.r)}</span></div>`:`<p class="${x.t==='center'?'c':''}${x.b?' b':''}${x.big?' big':''}">${esc(x.v)}</p>`).join('');
 return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>@page{size:80mm auto;margin:4mm}body{font:12px/1.4 monospace;width:72mm;margin:0 auto;color:#000}p{margin:1px 0}.c{text-align:center}.b{font-weight:bold}.big{font-size:17px;font-weight:bold}.pair{display:flex;justify-content:space-between;gap:8px}.pair span:last-child{white-space:nowrap}hr{border:0;border-top:1px dashed #000;margin:4px 0}</style></head><body>${body}</body></html>`;
}

const stamp=at=>new Date(at||Date.now()).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const optionsText=x=>(x.options||[]).filter(o=>!o.removed).map(o=>`${o.fraction||''}${o.quantity>1?o.quantity+'x ':''}${o.name}`).join(', ');
const lineName=x=>[x.name,x.variantName].filter(Boolean).join(' - ');

// Retiradas saem em linha própria e em maiúsculas, para a cozinha não deixar passar.
const removedText=x=>(x.options||[]).filter(o=>o.removed).map(o=>o.name.toUpperCase()).join(', ');

// Identificação do pedido na via: "Comanda nº 12 · João", "Mesa 01", "Balcão".
export function orderLabel(order,tableName=''){
 const base=order.orderType==='Comanda'?'Comanda '+(/^\d+$/.test(order.comanda||'')?'nº '+order.comanda:order.comanda):order.orderType==='Mesa'?(tableName||'Mesa'):order.orderType||'Balcão';
 return base+(order.person?' · '+order.person:'');
}

// Via de preparo (cozinha/bar): só os itens novos, letra grande, sem preços.
export function prepDoc({arena,sector,label,items,by,at,reprint=false}){
 const lines=[{t:'center',v:(sector||'Preparo').toUpperCase(),b:true,big:true},...(reprint?[{t:'center',v:'REIMPRESSÃO',b:true}]:[]),{t:'center',v:label,b:true,big:true},{t:'center',v:stamp(at)+(by?' · '+by:'')},{t:'rule'}];
 for(const x of items){
  lines.push({t:'text',v:`${x.quantity}x ${lineName(x)}`,b:true,big:true});
  const opt=optionsText(x);if(opt)lines.push({t:'text',v:'  '+opt});
  const out=removedText(x);if(out)lines.push({t:'text',v:'  '+out,b:true});
  if(x.note)lines.push({t:'text',v:'  OBS: '+x.note,b:true});
  if(x.person)lines.push({t:'text',v:'  Para: '+x.person});
 }
 lines.push({t:'rule'},{t:'center',v:arena||''});
 return{title:`${sector||'Preparo'} · ${label}`,lines};
}

// Personalização do cupom (Configuração › Impressão). Nome vazio = nome de Meus Dados.
export const RECEIPT_DEFAULTS={title:'',bigTitle:false,showDocument:true,header:'',footer:'Obrigado e bom jogo!',showAttendant:true,logo:null,asImage:true};
const textLines=(v,max)=>String(v??'').replace(/\r/g,'').split('\n').map(x=>clean(x,48)).filter(Boolean).slice(0,max);
export function normalizeReceipt(input={}){
 const r={...RECEIPT_DEFAULTS,...(input&&typeof input==='object'?input:{})};
 return{title:clean(r.title,48),bigTitle:r.bigTitle===true,showDocument:r.showDocument!==false,header:textLines(r.header,3).join('\n'),footer:textLines(r.footer,3).join('\n'),showAttendant:r.showAttendant!==false,logo:r.logo?normalizeImage(r.logo):null,asImage:r.asImage!==false};
}

// Faixa do tipo de venda no cupom: BALCÃO, COMANDA Nº 12, MESA 03, VIAGEM.
export function orderBanner(order={},tableName=''){
 const t=order.orderType;
 if(t==='Comanda'&&order.comanda)return 'COMANDA '+(/^\d+$/.test(order.comanda)?'Nº '+order.comanda:String(order.comanda).toUpperCase());
 if(t==='Mesa')return (tableName||'Mesa').toUpperCase();
 if(t==='Viagem')return 'VIAGEM';
 return 'BALCÃO';
}

// Cupom da venda (não fiscal), no formato: logo, dados da arena, faixa do tipo de venda,
// dados do pedido, itens, total e pagamento.
// check: conferência da conta antes de pagar (sem forma de pagamento). copy: 2ª via de pedido já recebido.
export function receiptDoc({arena,document,label='',banner,person,by,client,items,totals,payment,given,at,check=false,copy=false,receipt}){
 const r=normalizeReceipt(receipt),name=r.title||arena||'',section=v=>({t:'center',v:`>>> ${v} <<<`,b:true});
 const lines=[...(r.logo?[{t:'image',...r.logo},{t:'feed'}]:[]),{t:'center',v:name,b:true,...(r.bigTitle?{big:true}:{})},...(document&&r.showDocument?[{t:'center',v:document}]:[]),...textLines(r.header,3).map(v=>({t:'center',v})),{t:'rule'},
  {t:'center',v:banner||String(label).toUpperCase()||'BALCÃO',b:true,big:true},...(check?[{t:'center',v:'CONFERÊNCIA DE CONTA',b:true}]:copy?[{t:'center',v:'2ª VIA',b:true}]:[]),
  {t:'pair',l:'Data',r:stamp(at)},...(r.showAttendant&&by?[{t:'pair',l:'Atendente',r:by}]:[]),...(person?[{t:'pair',l:'Nome',r:person}]:[]),...(client?[{t:'pair',l:'Cliente',r:client}]:[]),
  {t:'feed'},section('ITENS DO PEDIDO')];
 for(const x of items){lines.push({t:'pair',l:`${x.quantity}x ${lineName(x)}`,r:brl(x.unitPrice*x.quantity)});const opt=[optionsText(x),(x.options||[]).filter(o=>o.removed).map(o=>o.name).join(', ')].filter(Boolean).join(', ');if(opt)lines.push({t:'text',v:'  '+opt});if(x.note)lines.push({t:'text',v:'  Obs.: '+x.note});}
 lines.push({t:'feed'},section('TOTAL'),{t:'pair',l:'Total dos itens',r:brl(totals.subtotal)});
 if(totals.fee)lines.push({t:'pair',l:'Taxa de serviço',r:brl(totals.fee)});
 if(totals.surcharge)lines.push({t:'pair',l:'Acréscimo',r:brl(totals.surcharge)});
 if(totals.discount)lines.push({t:'pair',l:'Desconto',r:'-'+brl(totals.discount)});
 lines.push({t:'pair',l:'TOTAL A PAGAR',r:brl(totals.total),b:true});
 if(check){lines.push({t:'rule'},{t:'center',v:'Confira os itens antes de pagar.'},{t:'center',v:'Não é comprovante de pagamento'});return{title:'Conferência · '+(label||banner),lines};}
 if(payment){lines.push({t:'feed'},section('FORMA DE PAGAMENTO'),{t:'pair',l:payment,r:brl(payment==='Dinheiro'&&given>totals.total?given:totals.total)});if(payment==='Dinheiro'&&given>totals.total)lines.push({t:'pair',l:'Troco',r:brl(given-totals.total),b:true});}
 lines.push({t:'rule'},...textLines(r.footer,3).map(v=>({t:'center',v})),{t:'center',v:'Documento sem valor fiscal'});
 return{title:'Cupom · '+(label||banner),lines};
}

// Pedido gravado (lista de pedidos): aberto sai como conferência; recebido, como 2ª via do cupom.
export function orderReceiptDoc(order,{arena='',document='',tableName='',client='',by='',receipt}={}){
 const n=v=>Number(v)||0,items=order.items||[];
 const subtotal=Math.round(items.reduce((t,x)=>t+n(x.unitPrice)*n(x.quantity),0)*100)/100;
 const fee=n(order.serviceFee),surcharge=n(order.surcharge),discount=n(order.discount);
 const total=Math.round((subtotal+fee+surcharge-discount)*100)/100;
 const paid=order.status==='Recebido';
 return receiptDoc({arena,document,label:orderLabel(order,tableName),banner:orderBanner(order,tableName),person:order.person||'',by,client,items,totals:{subtotal,fee,surcharge,discount,total},payment:paid?order.payment||'':'',check:!paid,copy:paid,receipt});
}

// Teste do robô: mostra largura, acentos e corte.
export function testDoc({arena,route,printer}){
 return{title:'Teste de impressão',lines:[{t:'center',v:'TESTE DE IMPRESSÃO',b:true,big:true},{t:'center',v:arena||''},{t:'center',v:stamp()},{t:'rule'},{t:'pair',l:'Destino',r:route},{t:'text',v:'Impressora: '+printer},{t:'text',v:'Acentos: ação, pão, café, açaí'},{t:'rule'},{t:'center',v:'Se você leu isto, está pronto.'}]};
}
