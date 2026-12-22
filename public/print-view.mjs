// Impressão na gestão: manda para o robô da arena; sem robô, abre a impressão do navegador.
// Também desenha a página Configuração › Impressão (robôs, impressoras por destino e últimas vias).
import {docHtml,escposBytes,receiptDoc,layoutDoc,normalizeReceipt,imageDataUrl,CHARSETS,charsetOf,paperText} from '/print-doc.mjs';
import {askConfirm} from '/confirm-dialog.mjs';

// Celular Android com impressora Bluetooth: o app gratuito RawBT recebe a via em ESC/POS.
// A escolha fica guardada só neste aparelho.
const RAWBT='qr-print-rawbt';
export const isAndroid=()=>/Android/i.test(navigator.userAgent);
export function rawbtWidth(){const v=localStorage.getItem(RAWBT);return v==='58'||v==='80'?Number(v):0;}
export function rawbtPrint(doc,width=rawbtWidth()||58){
 const bytes=escposBytes(doc,width);let bin='';for(const b of bytes)bin+=String.fromCharCode(b);
 location.href='intent:base64,'+btoa(bin)+'#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;';
}

export function browserPrint(doc){
 const frame=document.createElement('iframe');frame.style.cssText='position:fixed;width:0;height:0;border:0;right:0;bottom:0';document.body.append(frame);
 frame.contentDocument.open();frame.contentDocument.write(docHtml(doc));frame.contentDocument.close();
 setTimeout(()=>{try{frame.contentWindow.focus();frame.contentWindow.print();}catch{}setTimeout(()=>frame.remove(),60000);},150);
}

// Converte a imagem escolhida em logo de 1 bit para a térmica: até 320 × 160 pontos, fundo transparente vira branco.
export async function imageToLogo(file,{maxW=320,maxH=160,threshold=150}={}){
 if(!/^image\//.test(file?.type||''))throw new Error('Escolha uma imagem (PNG ou JPG).');
 if(file.size>5e6)throw new Error('Imagem muito grande. Use uma de até 5 MB.');
 // data: (e não blob:) porque a política de segurança da página só aceita imagens próprias e data:.
 const url=await new Promise((ok,bad)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>bad(new Error('Não foi possível ler esta imagem.'));r.readAsDataURL(file);});
 {
  const img=await new Promise((ok,bad)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>bad(new Error('Não foi possível abrir esta imagem.'));i.src=url;});
  const scale=Math.min(maxW/img.naturalWidth,maxH/img.naturalHeight),dw=Math.max(1,Math.round(img.naturalWidth*scale)),h=Math.max(1,Math.round(img.naturalHeight*scale)),w=Math.ceil(dw/8)*8;
  const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,w,h);g.drawImage(img,Math.floor((w-dw)/2),0,dw,h);
  const px=g.getImageData(0,0,w,h).data,bytes=new Uint8Array(w/8*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;if(px[i]*.299+px[i+1]*.587+px[i+2]*.114<threshold)bytes[y*w/8+(x>>3)]|=0x80>>(x&7);}
  let bin='';for(const b of bytes)bin+=String.fromCharCode(b);return{w,h,d:btoa(bin)};
 }
}

// Cupom como imagem: desenha a via com a letra do sistema na largura da bobina (58 mm = 384 pontos, 80 mm = 576),
// para o papel sair igual à prévia em qualquer térmica. Devolve o canvas (prévia) ou a via em blocos de imagem (robô).
const DOTS={58:384,80:576};
export async function drawDoc(doc,width=80){
 const W=DOTS[width]||576,base=W>400?24:19,pad=Math.round(W*.015),inner=W-pad*2,lh=1.32;
 try{await Promise.all(['500','800'].map(w=>document.fonts.load(`${w} ${base}px Manrope`)));}catch{}
 const font=(px,bold)=>`${bold?800:500} ${px}px Manrope, Arial, sans-serif`;
 const c=document.createElement('canvas'),g=c.getContext('2d');
 const wrap=(text,max)=>{const out=[];let line='';for(const word of String(text||'').split(' ')){const t=line?line+' '+word:word;if(g.measureText(t).width<=max||!line)line=t;else{out.push(line);line=word;}}out.push(line);return out;};
 // 1ª passada mede a altura; 2ª desenha.
 const pass=draw=>{let y=pad;
  for(const x of doc.lines){
   if(x.t==='feed'){y+=Math.round(base*.6);continue;}
   if(x.t==='rule'){if(draw){g.setLineDash([6,5]);g.lineWidth=2;g.beginPath();g.moveTo(pad,y+base*.55);g.lineTo(W-pad,y+base*.55);g.stroke();g.setLineDash([]);}y+=Math.round(base*1.1);continue;}
   if(x.t==='image'){if(draw){const img=g.createImageData(x.w,x.h),bits=atob(x.d);for(let i=0;i<x.w*x.h;i++){const on=bits.charCodeAt(i>>3)&(0x80>>(i&7));const v=on?0:255;img.data.set([v,v,v,255],i*4);}g.putImageData(img,Math.round((W-x.w)/2),y);}y+=x.h;continue;}
   const px=x.big?Math.round(base*1.55):base;g.font=font(px,x.b||x.big);const step=Math.round(px*lh);
   if(x.t==='pair'){const rw=g.measureText(x.r||'').width,left=wrap(x.l,inner-rw-12);left.forEach((l,i)=>{if(draw){g.textAlign='left';g.fillText(l,pad,y+px);if(i===left.length-1&&x.r){g.textAlign='right';g.fillText(x.r,W-pad,y+px);}}y+=step;});continue;}
   for(const l of wrap(x.v,inner)){if(draw){g.textAlign=x.t==='center'?'center':'left';g.fillText(l,x.t==='center'?W/2:pad,y+px);}y+=step;}
  }
  return y+pad;};
 c.width=W;c.height=pass(false);g.fillStyle='#fff';g.fillRect(0,0,W,c.height);g.fillStyle='#000';g.strokeStyle='#000';g.textBaseline='alphabetic';pass(true);
 // Preto e branco puro, como a térmica imprime (a prévia mostra o mesmo).
 const im=g.getImageData(0,0,W,c.height),d=im.data;for(let i=0;i<d.length;i+=4){const v=d[i]*.299+d[i+1]*.587+d[i+2]*.114<150?0:255;d[i]=d[i+1]=d[i+2]=v;d[i+3]=255;}g.putImageData(im,0,0);
 return c;
}
// Canvas em blocos de imagem de 1 bit (até 200 linhas cada), no formato de via que o robô imprime.
export function canvasToDoc(c,title){
 const W=c.width,H=c.height,px=c.getContext('2d').getImageData(0,0,W,H).data,lines=[];
 const black=(x,y)=>{const i=(y*W+x)*4;return px[i]*.299+px[i+1]*.587+px[i+2]*.114<150;};
 const blank=y=>{for(let x=0;x<W;x++)if(black(x,y))return false;return true;};
 // A térmica pode dar uma pausa entre um bloco e outro e deixar um fio branco: o corte cai numa linha toda em branco
 // (entre duas linhas de texto), nunca no meio de uma letra.
 for(let top=0,h;top<H;top+=h){h=Math.min(200,H-top);if(top+h<H){for(let y=top+h-1;y>top+60;y--)if(blank(y)){h=y-top+1;break;}}const bytes=new Uint8Array(W/8*h);
  for(let y=0;y<h;y++)for(let x=0;x<W;x++)if(black(x,top+y))bytes[y*W/8+(x>>3)]|=0x80>>(x&7);
  let bin='';for(const b of bytes)bin+=String.fromCharCode(b);lines.push({t:'image',w:W,h,d:btoa(bin)});}
 return{title,lines};
}

export function createPrintUI({api,esc,toast,pageHeader,state}){
 // Retorna true quando a via foi para o robô.
 // receipt: cupom (venda, conferência, 2ª via). Com "imprimir como imagem" ligado, vai desenhado, igual à prévia.
 // robotOnly: não abre a impressão do navegador quando não há robô (cupom automático).
 async function printDoc(doc,{route='balcao',key,receipt=false,robotOnly=false,asImage}={}){
  if(state.managed)try{
   let body=doc;
   if(receipt){const c=await settings();if(asImage??c?.receipt?.asImage!==false){const w=(c?.routes?.[route]||c?.routes?.balcao)?.width===58?58:80;body=canvasToDoc(await drawDoc(doc,w),doc.title);}}
   const r=await api('/printing/print',{method:'POST',body:{doc:body,route,key}});if(r.queued){if(!robotOnly)toast(r.job?.status==='impresso'?'Esta via já foi impressa.':'Enviado para a impressora.');return true;}
  }catch{}
  if(robotOnly)return false;
  if(isAndroid()&&rawbtWidth()){rawbtPrint(doc);return false;}
  browserPrint(doc);return false;
 }
 let cached=null,cachedAt=0;
 async function settings(){if(!state.managed)return{};if(!cached||Date.now()-cachedAt>60000){try{cached=(await api('/printing')).settings;cachedAt=Date.now();}catch{cached={};}}return cached;}
 // Dados do topo e do rodapé do cupom: Meus Dados + personalização de Configuração › Impressão.
 async function receiptInfo(){const co=state.settings?.['meus-dados']||{};return{arena:co.name||'',document:co.document||'',receipt:(await settings()).receipt};}

 const ago=v=>{if(!v)return 'nunca';const s=Math.round((Date.now()-Date.parse(v))/1000);return s<60?'agora':s<3600?`há ${Math.round(s/60)} min`:new Date(v).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});};
 const hour=v=>new Date(v).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
 const STATUS={pendente:['Na fila','warn'],impresso:['Impresso','ok'],falhou:['Falhou','bad']};
 let timer=0,receiptDirty=false;
 // Cupom de exemplo para a prévia e o teste da personalização.
 const sampleReceipt=(info,receipt)=>receiptDoc({...info,receipt,label:'Comanda nº 12 · João',banner:'COMANDA Nº 12',person:'João',by:state.user?.name||'Atendente',client:'',items:[{name:'Açaí',variantName:'500 ml',quantity:2,unitPrice:15},{name:'Água mineral',quantity:1,unitPrice:4}],totals:{subtotal:34,fee:3.4,surcharge:0,discount:0,total:37.4},payment:'Pix'});

 async function page(route,view){
  clearInterval(timer);
  const data=await api('/printing'),admin=state.user?.role==='Administrador',agents=data.agents,s=data.settings,routeName=Object.fromEntries(data.routes);
  const printerField=(key,r)=>{const agent=agents.find(a=>a.id===r?.agentId),list=agent?.printers||[],ip=r?.printer&&/^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(r.printer),known=r?.printer&&list.includes(r.printer);
   return `<select name="printer-${key}" ${agent?'':'disabled'}><option value="">${agent?'Escolha a impressora':'Escolha o computador primeiro'}</option>${list.map(p=>`<option ${p===r?.printer?'selected':''}>${esc(p)}</option>`).join('')}${r?.printer&&!known&&!ip?`<option selected>${esc(r.printer)}</option>`:''}<option value="__rede" ${ip?'selected':''}>Impressora de rede (IP)…</option></select><input name="ip-${key}" placeholder="192.168.0.50" value="${ip?esc(r.printer):''}" ${ip?'':'hidden'} inputmode="decimal" aria-label="IP da impressora">`;};
  const routeRow=([key,label])=>{const r=s.routes[key];return `<tr data-route="${key}"><th scope="row">${esc(label)}${key!=='balcao'?'<small>Sem impressora própria, sai no balcão</small>':''}</th><td><select name="agent-${key}"><option value="">${key==='balcao'?'Nenhum':'Usar a do balcão'}</option>${agents.map(a=>`<option value="${esc(a.id)}" ${a.id===r?.agentId?'selected':''}>${esc(a.name)}</option>`).join('')}</select></td><td>${printerField(key,r)}</td><td><select name="width-${key}"><option value="80" ${r?.width!==58?'selected':''}>80 mm</option><option value="58" ${r?.width===58?'selected':''}>58 mm</option></select><select name="charset-${key}" aria-label="Acentos na via de texto" title="Acentos nas vias de texto (cozinha, bar, caixa)">${Object.entries(CHARSETS).map(([k,c])=>`<option value="${k}" ${charsetOf(r?.charset)===k?'selected':''}>${esc(c.label)}</option>`).join('')}</select></td><td>${r?`<button type="button" class="pr-link" data-test="${key}">Imprimir teste</button>`:''}</td></tr>`;};
  const online=agents.filter(a=>a.online).length;
  const rc=normalizeReceipt(s.receipt),co=state.settings?.['meus-dados']||{},width=s.routes.balcao?.width===58?58:80;
  view.innerHTML=pageHeader(route,'Impressão')+`<section class="pr-page">
   <div class="pr-card pr-status ${online?'is-on':agents.length?'is-off':''}"><div><b>${online?`Robô de impressão online${online>1?` em ${online} computadores`:''}`:agents.length?'Robô de impressão offline':'Sem robô de impressão'}</b><p>${online?'Os pedidos de cozinha e bar e os cupons saem sozinhos na impressora, sem abrir janela.':agents.length?'O computador do robô está desligado ou sem internet. As vias ficam na fila e saem quando ele voltar.':'Hoje as impressões abrem a janela do navegador. Com o robô, saem direto na impressora térmica, inclusive o que for lançado pelo celular.'}</p></div></div>
   ${admin?`<div class="pr-card"><h2>1. Instale o robô no computador do balcão</h2><p>Funciona no Windows 10 e 11.</p><ol class="pr-steps"><li><b>Baixe o robô</b> no botão abaixo. O código de pareamento aparece logo em seguida.</li><li>Abra o arquivo baixado e clique em <b>Extrair tudo</b>.</li><li>Na pasta extraída, dê dois cliques em <b>Instalar.cmd</b>.</li><li>Digite o código na janela <b>Robô de impressão</b> que abrir e clique em <b>Ligar este computador</b>.</li></ol><div class="pr-actions"><a class="legacy-button" id="pr-download" href="${esc(data.download)}" download>Baixar robô para Windows</a><button type="button" class="legacy-button ghost" id="pr-pair">Só gerar o código</button></div><div id="pr-code" hidden></div></div>`:''}
   <div class="pr-card"><h2>${admin?'2. ':''}Computadores ligados</h2>${agents.length?`<ul class="pr-agents">${agents.map(a=>`<li><span class="pr-dot ${a.online?'on':''}"></span><div><b>${esc(a.name)}</b><small>${a.online?'online':'offline'} · visto ${esc(ago(a.lastSeen))} · ${a.printers.length} impressora(s) no Windows${a.version?' · versão '+esc(a.version):''}</small>${data.latest&&a.version!==data.latest?`<small class="pr-update">Versão nova do robô disponível. Baixe de novo e rode o Instalar.cmd neste computador.</small>`:''}</div>${admin?`<button type="button" class="pr-link danger" data-revoke="${esc(a.id)}">Desligar</button>`:''}</li>`).join('')}</ul>`:'<p class="pr-muted">Nenhum computador ainda. Instale o robô e digite o código de pareamento.</p>'}</div>
   ${admin&&agents.length?`<form class="pr-card" id="pr-settings"><h2>3. Impressora de cada destino</h2><p>Os produtos com <b>Setor de preparo</b> Cozinha ou Bar (no cadastro do produto) saem na impressora desse destino assim que forem lançados no PDV, na comanda ou pelo celular.</p><div class="pr-scroll"><table class="pr-table"><thead><tr><th>Destino</th><th>Computador</th><th>Impressora</th><th>Papel</th><th></th></tr></thead><tbody>${data.routes.map(routeRow).join('')}</tbody></table></div><label class="checkline"><input type="checkbox" name="autoReceipt" ${s.autoReceipt?'checked':''}> Imprimir o cupom sozinho ao concluir a venda no PDV</label><div class="pr-actions"><button type="submit" class="legacy-button">Salvar</button></div></form>`:''}
   ${admin?`<form class="pr-card" id="pr-receipt"><h2>Cupom</h2><p>O que aparece no topo e no fim do cupom da venda, da conferência e da 2ª via. Os itens e valores saem sempre do pedido.</p><div class="pr-receipt"><div class="pr-receipt-form"><div class="pr-logo"><span class="pr-logo-box" id="pr-logo-box">${rc.logo?`<img src="${imageDataUrl(rc.logo)}" alt="Logo do cupom">`:'<i class="fas fa-image" aria-hidden="true"></i>'}</span><div><b>Logo</b><small>PNG ou JPG, de preferência preto no fundo branco. Sai em preto e branco no topo do cupom.</small><div class="pr-actions"><label class="pr-link pr-file">${rc.logo?'Trocar logo':'Enviar logo'}<input type="file" id="pr-logo-file" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label><button type="button" class="pr-link danger" id="pr-logo-del" ${rc.logo?'':'hidden'}>Remover</button></div></div></div><label>Nome no cupom<input name="title" maxlength="48" value="${esc(rc.title)}" placeholder="${esc(co.name||'Nome da arena')}"><small>Em branco, usa o nome de Meus Dados.</small></label><label class="checkline"><input type="checkbox" name="bigTitle" ${rc.bigTitle?'checked':''}> Nome em letra grande</label><label class="checkline"><input type="checkbox" name="showDocument" ${rc.showDocument?'checked':''}> Mostrar CPF/CNPJ${co.document?` (${esc(co.document)})`:' (preencha em Meus Dados)'}</label><label class="checkline"><input type="checkbox" name="asImage" ${rc.asImage?'checked':''}> Imprimir o cupom como imagem (sai igual à prévia, com acentos)</label><label class="checkline"><input type="checkbox" name="showAttendant" ${rc.showAttendant?'checked':''}> Mostrar o atendente</label><label>Linhas abaixo do nome<textarea name="header" rows="3" placeholder="Rua das Palmeiras, 120 - Centro&#10;(63) 99999-0000 · @arena">${esc(rc.header)}</textarea><small>Até 3 linhas: endereço, telefone, Instagram.</small></label><label>Mensagem no final<textarea name="footer" rows="3">${esc(rc.footer)}</textarea><small>Até 3 linhas. "Documento sem valor fiscal" sai sempre.</small></label><div class="pr-actions"><button type="submit" class="legacy-button">Salvar cupom</button><button type="button" class="pr-link" id="pr-receipt-test">Imprimir exemplo</button></div></div><div class="pr-receipt-preview"><span>Prévia (${width} mm)</span><div id="pr-preview" class="pr-pv" aria-label="Prévia do cupom"></div><small id="pr-preview-note"></small></div></div></form>`:''}
   <div class="pr-card" id="pr-phone"><h2>Celular e tablet</h2><p>O que for lançado pelo celular (comanda, PDV, pedido) sai na impressora do robô, igual ao computador. No iPhone é sempre assim.</p>${isAndroid()?`<p>Sem computador no balcão? Este Android pode imprimir direto numa impressora térmica <b>Bluetooth</b> pelo app gratuito <a href="https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter" target="_blank" rel="noopener">RawBT</a>. Instale, pareie a impressora no RawBT e ligue abaixo. Vale para o cupom e o caixa impressos neste aparelho.</p><div class="pr-actions"><label class="checkline"><input type="checkbox" id="pr-rawbt" ${rawbtWidth()?'checked':''}> Imprimir por Bluetooth neste celular</label><select id="pr-rawbt-w" aria-label="Papel da impressora Bluetooth"><option value="58" ${rawbtWidth()!==80?'selected':''}>58 mm</option><option value="80" ${rawbtWidth()===80?'selected':''}>80 mm</option></select><button type="button" class="pr-link" id="pr-rawbt-test">Imprimir teste</button></div>`:'<p class="pr-muted">Num celular Android sem computador no balcão, abra esta página no próprio celular para ligar a impressão por Bluetooth (app RawBT).</p>'}</div>
   <div class="pr-card"><h2>Últimas impressões</h2>${data.jobs.length?`<div class="pr-scroll"><table class="pr-table pr-jobs"><thead><tr><th>Hora</th><th>Via</th><th>Destino</th><th>Situação</th><th></th></tr></thead><tbody>${data.jobs.map(j=>{const[st,tone]=STATUS[j.status]||[j.status,''];return `<tr><td>${esc(hour(j.createdAt))}</td><td>${esc(j.title)}${j.error?`<small class="pr-error">${esc(j.error)}</small>`:''}</td><td>${esc(routeName[j.route]||j.route)}<small>${esc(j.printer)}</small></td><td><span class="pr-chip ${tone}">${st}</span></td><td>${j.status==='falhou'?`<button type="button" class="pr-link" data-retry="${esc(j.id)}">Tentar de novo</button>`:j.status==='impresso'?`<button type="button" class="pr-link" data-reprint="${esc(j.id)}">Reimprimir</button>`:''}</td></tr>`;}).join('')}</tbody></table></div>`:'<p class="pr-muted">Nenhuma impressão pelo robô ainda.</p>'}</div>
  </section>`;
  const refresh=()=>page(route,view).catch(()=>{});
  const showCode=async btn=>{if(btn)btn.disabled=true;try{const c=await api('/printing/pair',{method:'POST',body:{}}),box=view.querySelector('#pr-code');box.hidden=false;box.innerHTML=`<p>Digite este código na janela do instalador. Vale por 10 minutos e só uma vez.</p><strong class="pr-code">${esc(c.code.replace(/(\d{3})(\d{3})/,'$1 $2'))}</strong>`;const pb=view.querySelector('#pr-pair');if(pb){pb.disabled=false;pb.textContent='Gerar outro código';}clearInterval(timer);timer=setInterval(async()=>{if(!document.body.contains(view.querySelector('.pr-page'))){clearInterval(timer);return;}const d=await api('/printing').catch(()=>null);if(d&&d.agents.length!==agents.length){toast('Computador ligado à arena.');refresh();}},4000);}catch(error){toast(error.message,true);if(btn)btn.disabled=false;}};
  view.querySelector('#pr-pair')?.addEventListener('click',e=>showCode(e.currentTarget));
  view.querySelector('#pr-download')?.addEventListener('click',()=>{showCode();});
  view.querySelectorAll('[data-revoke]').forEach(b=>b.onclick=async()=>{if(!await askConfirm({title:'Desligar este computador?',message:'Ele para de imprimir as vias desta arena.\nPara voltar a imprimir, gere um código novo e rode o instalador de novo.',confirm:'Desligar',danger:true}))return;try{await api('/printing/agents/'+b.dataset.revoke,{method:'DELETE'});toast('Computador desligado.');refresh();}catch(error){toast(error.message,true);}});
  view.querySelectorAll('[data-retry],[data-reprint]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await api('/printing/jobs/'+(b.dataset.retry||b.dataset.reprint)+'/'+(b.dataset.retry?'retry':'reprint'),{method:'POST',body:{}});toast('Enviado para a impressora.');refresh();}catch(error){toast(error.message,true);b.disabled=false;}});
  view.querySelectorAll('[data-test]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await api('/printing/test',{method:'POST',body:{route:b.dataset.test}});toast('Teste enviado. Confira a impressora.');setTimeout(refresh,3000);}catch(error){toast(error.message,true);b.disabled=false;}});
  const rf=view.querySelector('#pr-receipt');
  if(rf){const info={arena:co.name||'',document:co.document||''};
   let logo=rc.logo;
   const read=()=>normalizeReceipt({logo,asImage:rf.elements.asImage.checked,showAttendant:rf.elements.showAttendant.checked,title:rf.elements.title.value,bigTitle:rf.elements.bigTitle.checked,showDocument:rf.elements.showDocument.checked,header:rf.elements.header.value,footer:rf.elements.footer.value});
   const charset=charsetOf(s.routes.balcao?.charset);let drawing=0;
   const preview=async()=>{const r=read(),doc=sampleReceipt(info,r),box=view.querySelector('#pr-preview'),note=view.querySelector('#pr-preview-note'),me=++drawing;
    if(r.asImage){const c=await drawDoc(doc,width);if(me!==drawing)return;c.className='pr-pv-img';box.replaceChildren(c);note.textContent='Sai exatamente assim no papel.';return;}
    box.innerHTML='<pre>'+layoutDoc(doc,width).map(l=>{if(l.img)return `<img class="pr-pv-logo" src="${imageDataUrl(l.img)}" alt="" style="width:${l.img.w/12}ch">`;const t=esc(paperText(l.s,charset))||' ';return l.big?`<b class="big">${t}</b>`:l.b?`<b>${t}</b>`:t;}).join('\n')+'</pre>';
    note.textContent='Prévia aproximada: no papel a letra é a da própria impressora.';};
   preview();rf.addEventListener('input',()=>{receiptDirty=true;preview();});
   const logoBox=view.querySelector('#pr-logo-box'),logoDel=view.querySelector('#pr-logo-del'),setLogo=v=>{logo=v;receiptDirty=true;logoBox.innerHTML=v?`<img src="${imageDataUrl(v)}" alt="Logo do cupom">`:'<i class="fas fa-image" aria-hidden="true"></i>';logoDel.hidden=!v;preview();};
   view.querySelector('#pr-logo-file').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{setLogo(await imageToLogo(file));toast('Logo pronto. Confira a prévia e salve o cupom.');}catch(error){toast(error.message,true);}};
   logoDel.onclick=()=>setLogo(null);
   view.querySelector('#pr-receipt-test').onclick=()=>{const r=read();printDoc(sampleReceipt(info,r),{receipt:true,asImage:r.asImage});};
   rf.onsubmit=async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;try{await api('/printing/receipt',{method:'PUT',body:read()});cached=null;receiptDirty=false;toast('Cupom salvo.');refresh();}catch(error){toast(error.message,true);btn.disabled=false;}};}
  const rb=view.querySelector('#pr-rawbt'),rbw=view.querySelector('#pr-rawbt-w');
  if(rb){const saveRb=()=>{if(rb.checked)localStorage.setItem(RAWBT,rbw.value);else localStorage.removeItem(RAWBT);};rb.onchange=()=>{saveRb();toast(rb.checked?'Este celular vai imprimir pelo RawBT.':'Impressão por Bluetooth desligada neste celular.');};rbw.onchange=saveRb;
   view.querySelector('#pr-rawbt-test').onclick=()=>rawbtPrint({title:'Teste',lines:[{t:'center',v:state.settings?.['meus-dados']?.name||'Quadra Rápida',b:true},{t:'center',v:'Teste de impressão Bluetooth'},{t:'rule'},{t:'text',v:'Se você está lendo isto, o celular está pronto para imprimir.'},{t:'feed'}]},Number(rbw.value));}
  const form=view.querySelector('#pr-settings');
  if(form){
   form.querySelectorAll('select[name^=agent-]').forEach(sel=>sel.onchange=()=>{const key=sel.name.slice(6),agent=agents.find(a=>a.id===sel.value),cell=sel.closest('tr').children[2];cell.innerHTML=printerField(key,agent?{agentId:agent.id}:null);bindIp(cell);});
   const bindIp=root=>root.querySelectorAll('select[name^=printer-]').forEach(sel=>sel.onchange=()=>{const ip=sel.parentElement.querySelector('input[name^=ip-]');ip.hidden=sel.value!=='__rede';if(!ip.hidden)ip.focus();});bindIp(form);
   form.onsubmit=async e=>{e.preventDefault();const routes={};
    for(const [key] of data.routes){const agentId=form.elements['agent-'+key].value;if(!agentId)continue;const sel=form.elements['printer-'+key].value,printer=sel==='__rede'?form.elements['ip-'+key].value.trim():sel;if(!printer){toast(`Escolha a impressora do destino ${routeName[key]}.`,true);return;}if(sel==='__rede'&&!/^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?$/.test(printer)){toast('IP inválido. Exemplo: 192.168.0.50 ou 192.168.0.50:9100.',true);return;}routes[key]={agentId,printer,width:Number(form.elements['width-'+key].value),charset:form.elements['charset-'+key].value};}
    const btn=e.submitter;btn.disabled=true;try{await api('/printing',{method:'PUT',body:{routes,autoReceipt:form.elements.autoReceipt.checked}});cached=null;toast('Impressoras salvas.');refresh();}catch(error){toast(error.message,true);btn.disabled=false;}};
  }
  // Acompanha as vias e a situação dos robôs enquanto a página está aberta.
  if(!view.querySelector('#pr-code:not([hidden])'))timer=setInterval(()=>{if(!document.body.contains(view.querySelector('.pr-page'))){clearInterval(timer);return;}if(receiptDirty||document.activeElement&&view.contains(document.activeElement)&&/SELECT|INPUT|TEXTAREA/.test(document.activeElement.tagName))return;refresh();},15000);
 }
 return{printDoc,settings,receiptInfo,page};
}
