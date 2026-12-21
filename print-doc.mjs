// Documento de impressão: o mesmo formato serve para o robô (impressora térmica) e para a impressão pelo navegador.
// Linhas: {t:'center'|'text', v, b?, big?} · {t:'pair', l, r, b?} · {t:'rule'} · {t:'feed'}.
// Compartilhado com o navegador em /print-doc.mjs.

export const PRINT_ROUTES=[['balcao','Balcão'],['cozinha','Cozinha'],['bar','Bar']];
export const SECTORS=['Nenhum','Cozinha','Bar'];
export const sectorRoute=s=>s==='Cozinha'?'cozinha':s==='Bar'?'bar':'balcao';
// Colunas da fonte normal: 58 mm = 32, 80 mm = 48.
export const columnsFor=width=>Number(width)===58?32:48;

const clean=(v,max=200)=>String(v??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const brl=v=>'R$ '+(Math.round(Number(v||0)*100)/100).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');

// Confere o que vem do navegador: só os tipos conhecidos, textos curtos, no máximo 300 linhas.
export function normalizeDoc(doc){
 if(!doc||typeof doc!=='object'||!Array.isArray(doc.lines))throw new Error('Documento de impressão inválido.');
 if(!doc.lines.length||doc.lines.length>300)throw new Error('O documento precisa ter de 1 a 300 linhas.');
 const lines=doc.lines.map(x=>{
  if(!x||typeof x!=='object')throw new Error('Linha de impressão inválida.');
  if(x.t==='rule'||x.t==='feed')return{t:x.t};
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
  if(x.t==='pair'){const r=x.r||'',room=Math.max(4,cols-r.length-1),left=wrap(x.l||'',room);left.forEach((l,i)=>out.push({s:i===left.length-1?l+' '.repeat(Math.max(1,cols-l.length-r.length))+r:l,...(x.b?{b:true}:{})}));continue;}
  const c=x.big?Math.floor(cols/2):cols;
  for(const l of wrap(x.v||'',c))out.push({s:x.t==='center'?centerPad(l,c):l,...(x.b?{b:true}:{}),...(x.big?{big:true}:{})});
 }
 return out;
}

// Sem acento para a térmica (mesma regra do robô): º e ° viram "o", · vira "-", o resto fora do ASCII vira "?".
export const asciiFold=text=>String(text??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[º°]/g,'o').replace(/·/g,'-').replace(/[^\x00-\x7f]/g,'?');

// Bytes ESC/POS de uma via, iguais aos que o robô do Windows monta. Usado no celular Android pelo RawBT.
export function escposBytes(doc,width=58){
 const out=[0x1b,0x40];
 for(const l of layoutDoc(doc,width)){
  if(l.b)out.push(0x1b,0x45,1);if(l.big)out.push(0x1d,0x21,0x11);
  for(const ch of asciiFold(l.s))out.push(ch.charCodeAt(0));
  out.push(0x0a);
  if(l.big)out.push(0x1d,0x21,0);if(l.b)out.push(0x1b,0x45,0);
 }
 out.push(0x1b,0x64,4,0x1d,0x56,0x42,0);
 return Uint8Array.from(out);
}

// HTML da bobina de 80 mm para quando não há robô: abre a janela de impressão do navegador.
export function docHtml(doc){
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
 const body=doc.lines.map(x=>x.t==='rule'?'<hr>':x.t==='feed'?'<br>':x.t==='pair'?`<div class="pair${x.b?' b':''}"><span>${esc(x.l)}</span><span>${esc(x.r)}</span></div>`:`<p class="${x.t==='center'?'c':''}${x.b?' b':''}${x.big?' big':''}">${esc(x.v)}</p>`).join('');
 return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>@page{size:80mm auto;margin:4mm}body{font:12px/1.4 monospace;width:72mm;margin:0 auto;color:#000}p{margin:1px 0}.c{text-align:center}.b{font-weight:bold}.big{font-size:17px;font-weight:bold}.pair{display:flex;justify-content:space-between;gap:8px}.pair span:last-child{white-space:nowrap}hr{border:0;border-top:1px dashed #000;margin:4px 0}</style></head><body>${body}</body></html>`;
}

const stamp=at=>new Date(at||Date.now()).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const optionsText=x=>(x.options||[]).map(o=>`${o.fraction||''}${o.quantity>1?o.quantity+'x ':''}${o.name}`).join(', ');
const lineName=x=>[x.name,x.variantName].filter(Boolean).join(' - ');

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
  if(x.note)lines.push({t:'text',v:'  OBS: '+x.note,b:true});
  if(x.person)lines.push({t:'text',v:'  Para: '+x.person});
 }
 lines.push({t:'rule'},{t:'center',v:arena||''});
 return{title:`${sector||'Preparo'} · ${label}`,lines};
}

// Personalização do cupom (Configuração › Impressão). Nome vazio = nome de Meus Dados.
export const RECEIPT_DEFAULTS={title:'',bigTitle:false,showDocument:true,header:'',footer:'Obrigado e bom jogo!'};
const textLines=(v,max)=>String(v??'').replace(/\r/g,'').split('\n').map(x=>clean(x,48)).filter(Boolean).slice(0,max);
export function normalizeReceipt(input={}){
 const r={...RECEIPT_DEFAULTS,...(input&&typeof input==='object'?input:{})};
 return{title:clean(r.title,48),bigTitle:r.bigTitle===true,showDocument:r.showDocument!==false,header:textLines(r.header,3).join('\n'),footer:textLines(r.footer,3).join('\n')};
}

// Cupom da venda (não fiscal).
// check: conferência da conta antes de pagar (sem forma de pagamento). copy: 2ª via de pedido já recebido.
export function receiptDoc({arena,document,label,client,items,totals,payment,given,at,check=false,copy=false,receipt}){
 const r=normalizeReceipt(receipt),name=r.title||arena||'';
 const lines=[{t:'center',v:name,b:true,...(r.bigTitle?{big:true}:{})},...(document&&r.showDocument?[{t:'center',v:document}]:[]),...textLines(r.header,3).map(v=>({t:'center',v})),...(check?[{t:'center',v:'CONFERÊNCIA DE CONTA',b:true}]:copy?[{t:'center',v:'2ª VIA',b:true}]:[]),{t:'center',v:stamp(at)},{t:'center',v:label+(client?' · '+client:'')},{t:'rule'}];
 for(const x of items){lines.push({t:'pair',l:`${x.quantity}x ${lineName(x)}`,r:brl(x.unitPrice*x.quantity)});const opt=optionsText(x);if(opt)lines.push({t:'text',v:'  '+opt});if(x.note)lines.push({t:'text',v:'  Obs.: '+x.note});}
 lines.push({t:'rule'},{t:'pair',l:'Subtotal',r:brl(totals.subtotal)});
 if(totals.fee)lines.push({t:'pair',l:'Taxa de serviço',r:brl(totals.fee)});
 if(totals.surcharge)lines.push({t:'pair',l:'Acréscimo',r:brl(totals.surcharge)});
 if(totals.discount)lines.push({t:'pair',l:'Desconto',r:'-'+brl(totals.discount)});
 lines.push({t:'pair',l:'TOTAL',r:brl(totals.total),b:true});
 if(check){lines.push({t:'rule'},{t:'center',v:'Confira os itens antes de pagar.'},{t:'center',v:'Não é comprovante de pagamento'});return{title:'Conferência · '+label,lines};}
 if(payment)lines.push({t:'pair',l:'Pagamento',r:payment});
 if(payment==='Dinheiro'&&given>totals.total)lines.push({t:'pair',l:'Recebido',r:brl(given)},{t:'pair',l:'Troco',r:brl(given-totals.total),b:true});
 lines.push({t:'rule'},...textLines(r.footer,3).map(v=>({t:'center',v})),{t:'center',v:'Documento sem valor fiscal'});
 return{title:'Cupom · '+label,lines};
}

// Pedido gravado (lista de pedidos): aberto sai como conferência; recebido, como 2ª via do cupom.
export function orderReceiptDoc(order,{arena='',document='',tableName='',client='',receipt}={}){
 const n=v=>Number(v)||0,items=order.items||[];
 const subtotal=Math.round(items.reduce((t,x)=>t+n(x.unitPrice)*n(x.quantity),0)*100)/100;
 const fee=n(order.serviceFee),surcharge=n(order.surcharge),discount=n(order.discount);
 const total=Math.round((subtotal+fee+surcharge-discount)*100)/100;
 const paid=order.status==='Recebido';
 return receiptDoc({arena,document,label:orderLabel(order,tableName),client,items,totals:{subtotal,fee,surcharge,discount,total},payment:paid?order.payment||'':'',check:!paid,copy:paid,receipt});
}

// Teste do robô: mostra largura, acentos e corte.
export function testDoc({arena,route,printer}){
 return{title:'Teste de impressão',lines:[{t:'center',v:'TESTE DE IMPRESSÃO',b:true,big:true},{t:'center',v:arena||''},{t:'center',v:stamp()},{t:'rule'},{t:'pair',l:'Destino',r:route},{t:'text',v:'Impressora: '+printer},{t:'text',v:'Acentos: ação, pão, café, açaí'},{t:'rule'},{t:'center',v:'Se você leu isto, está pronto.'}]};
}
