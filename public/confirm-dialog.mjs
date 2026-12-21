// Confirmação dentro do sistema, no lugar do confirm() do navegador.
// askConfirm({title,message,confirm,cancel,danger}) devolve true quando a pessoa confirma.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);

export function askConfirm({title='Confirmar',message='',confirm='Confirmar',cancel='Cancelar',danger=false}={}){
 return new Promise(resolve=>{
  const box=document.createElement('dialog');box.className='qr-confirm';box.setAttribute('aria-labelledby','qr-confirm-title');
  box.innerHTML=`<form method="dialog"><span class="qr-confirm-icon ${danger?'danger':''}" aria-hidden="true">${danger?'!':'?'}</span><h2 id="qr-confirm-title">${esc(title)}</h2>${String(message).split('\n').filter(Boolean).map(p=>`<p>${esc(p)}</p>`).join('')}<div class="qr-confirm-actions"><button type="button" class="qr-confirm-cancel" value="no">${esc(cancel)}</button><button type="submit" class="qr-confirm-ok ${danger?'danger':''}" value="yes">${esc(confirm)}</button></div></form>`;
  document.body.append(box);
  let answer=false;
  box.querySelector('.qr-confirm-cancel').onclick=()=>box.close();
  box.querySelector('form').onsubmit=()=>{answer=true;};
  box.addEventListener('click',e=>{if(e.target===box)box.close();});
  box.addEventListener('close',()=>{box.remove();resolve(answer);});
  box.showModal();box.querySelector(danger?'.qr-confirm-cancel':'.qr-confirm-ok').focus();
 });
}
