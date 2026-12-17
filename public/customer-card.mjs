// Ficha do cliente: dados de contato, números e histórico (reservas, pendências, planos, aulas, lanchonete).
export function customerCard({row,all,get,esc,money,displayDate,formatDoc,today,canEdit,points=null,packages=[]}){
 const mine=key=>all(key).filter(x=>x.customerId===row.id);
 const live=x=>!['Cancelado','Estornado'].includes(x.status);
 const bookings=mine('agenda').filter(live).sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start));
 const past=bookings.filter(b=>b.date<today).reverse(),next=bookings.filter(b=>b.date>=today);
 const charges=mine('cobrancas-avulso').filter(live),orders=mine('pedidos-lanchonete').filter(live),credits=mine('creditos');
 const paid=[...bookings,...charges,...orders].filter(x=>x.status==='Recebido').reduce((s,x)=>s+Number(x.value||0),0);
 const pending=[...bookings.filter(b=>b.status==='Pendente'&&b.date<=today).map(b=>({label:`Reserva ${displayDate(b.date)} ${b.start}`,value:b.value,date:b.date})),
  ...charges.filter(c=>c.status==='Pendente').map(c=>({label:c.name||'Cobrança avulsa',value:c.value,date:c.dueDate})),
  ...orders.filter(o=>o.status==='Aberto').map(o=>({label:'Pedido da lanchonete',value:o.value,date:o.date}))].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
 const owed=pending.reduce((s,x)=>s+Number(x.value||0),0),credit=credits.reduce((s,x)=>s+(x.kind==='Uso'?-1:1)*Number(x.value||0),0);
 const plans=mine('socios').filter(x=>x.status!=='Inativo'),classes=mine('matriculas').filter(x=>x.status!=='Inativo').map(m=>get('escolinha',m.classId)?.name).filter(Boolean);
 const digits=String(row.phone||row.telephone||'').replace(/\D/g,''),wa=digits.length>=10?'https://wa.me/'+(digits.length<=11?'55':'')+digits:'';
 const phoneText=v=>{const d=String(v||'').replace(/\D/g,'');return d.length===10||d.length===11?`(${d.slice(0,2)}) ${d.slice(2,-4)}-${d.slice(-4)}`:v;};
 const address=[[row.address,row.number].filter(Boolean).join(', '),row.district,[row.city,row.state].filter(Boolean).join(' - '),row.zip?'CEP '+row.zip:''].filter(Boolean).join(' · ');
 const age=row.birth?Math.floor((Date.parse(today)-Date.parse(row.birth))/31557600000):null;
 const initials=String(row.name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase();
 const favorite=(()=>{const n=new Map();for(const b of bookings)n.set(b.courtId,(n.get(b.courtId)||0)+1);const top=[...n].sort((a,b)=>b[1]-a[1])[0];return top?get('quadras',top[0])?.name:'';})();
 const line=b=>`<li><span>${esc(displayDate(b.date))} · ${esc(b.start)}–${esc(b.end)}</span><span>${esc(get('quadras',b.courtId)?.name||'Quadra')}${b.kind?' · '+esc(b.kind):''}</span><b class="${b.status==='Recebido'?'ok':'warn'}">${money(b.value)}</b></li>`;
 const info=(icon,label,value)=>value?`<div class="cc-info"><i class="${icon}" aria-hidden="true"></i><div><small>${esc(label)}</small><span>${value}</span></div></div>`:'';
 return `<div class="dialog-header"><h2>Ficha do cliente</h2><button class="icon" id="close-info" aria-label="Fechar">×</button></div>
<div class="customer-card">
<header class="cc-head"><span class="cc-avatar">${esc(initials)}</span><div><h3>${esc(row.name)}</h3><p>${esc(row.kind||'Pessoa física')}${row.document?' · '+esc(formatDoc(row.document)):''}${age!=null&&age>0&&age<120?' · '+age+' anos':''}</p>${row.createdAt?`<small>Cliente desde ${esc(new Date(row.createdAt).toLocaleDateString('pt-BR'))}</small>`:''}</div></header>
<div class="cc-actions">${wa?`<a class="cc-btn" href="${esc(wa)}" target="_blank" rel="noopener"><i class="fab fa-whatsapp" aria-hidden="true"></i> WhatsApp</a>`:''}${row.email?`<a class="cc-btn" href="mailto:${esc(row.email)}"><i class="fas fa-envelope" aria-hidden="true"></i> E-mail</a>`:''}${canEdit?`<button type="button" class="cc-btn" data-cc-book="${esc(row.id)}"><i class="fas fa-calendar-plus" aria-hidden="true"></i> Nova reserva</button><a class="cc-btn cc-primary" href="#clientes/editar/${esc(row.id)}"><i class="fas fa-pen" aria-hidden="true"></i> Editar</a>`:''}</div>
<div class="cc-kpis"><div><small>Reservas</small><b>${bookings.length}</b></div><div><small>Total pago</small><b>${money(paid)}</b></div><div class="${owed?'is-warn':''}"><small>Em aberto</small><b>${money(owed)}</b></div><div><small>Créditos</small><b>${money(credit)}</b></div>${points?`<div><small>Pontos</small><b>${points.balance.toLocaleString('pt-BR')}</b></div>`:''}</div>${canEdit&&(points?.canRedeem||packages.length)?`<div class="cc-actions cc-promo">${points?.canRedeem?`<button type="button" class="cc-btn" data-cc-redeem="${esc(row.id)}"><i class="fas fa-gift" aria-hidden="true"></i> Trocar ${points.config.redeemPoints} pontos por ${money(points.config.redeemValue)}</button>`:''}${packages.length?`<span class="cc-sell"><select data-cc-package aria-label="Pacote de crédito">${packages.map(p=>`<option value="${esc(p.id)}">${esc(p.name)} · paga ${money(p.value)}, recebe ${money(p.credit)}</option>`).join('')}</select><button type="button" class="cc-btn" data-cc-sell="${esc(row.id)}"><i class="fas fa-box-open" aria-hidden="true"></i> Vender pacote</button></span>`:''}</div>`:''}
<section class="cc-grid">
<div class="cc-box"><h4>Contato e endereço</h4>${info('fas fa-mobile-screen','Celular',esc(phoneText(row.phone)))}${info('fas fa-phone','Telefone',esc(phoneText(row.telephone)))}${info('fas fa-envelope','E-mail',esc(row.email))}${info('fas fa-cake-candles','Nascimento',row.birth?esc(displayDate(row.birth)):'')}${info('fas fa-location-dot','Endereço',esc(address))}${!row.phone&&!row.telephone&&!row.email&&!address?'<p class="cc-empty">Sem dados de contato.</p>':''}</div>
<div class="cc-box"><h4>Relacionamento</h4>${info('fas fa-clock-rotate-left','Última visita',past[0]?esc(displayDate(past[0].date)):'')}${info('fas fa-calendar-check','Próxima reserva',next[0]?esc(displayDate(next[0].date)+' às '+next[0].start):'')}${info('fas fa-star','Quadra preferida',esc(favorite))}${info('fas fa-id-card','Sócio',esc(plans.map(p=>p.name).join(', ')))}${info('fas fa-person-chalkboard','Aulas',esc(classes.join(', ')))}${info('fas fa-burger','Pedidos na lanchonete',orders.length?String(orders.length):'')}${!past.length&&!next.length&&!plans.length&&!classes.length?'<p class="cc-empty">Ainda sem histórico.</p>':''}</div>
</section>
${pending.length?`<div class="cc-box cc-pending"><h4>Pendências (${pending.length})</h4><ul class="cc-list">${pending.slice(0,6).map(p=>`<li><span>${esc(p.label)}</span><span>${p.date?esc(displayDate(p.date)):''}</span><b class="warn">${money(p.value)}</b></li>`).join('')}</ul></div>`:''}
${next.length?`<div class="cc-box"><h4>Próximas reservas</h4><ul class="cc-list">${next.slice(0,5).map(line).join('')}</ul></div>`:''}
${past.length?`<div class="cc-box"><h4>Últimas reservas</h4><ul class="cc-list">${past.slice(0,5).map(line).join('')}</ul></div>`:''}
${row.notes?`<div class="cc-box"><h4>Observações</h4><p class="cc-notes">${esc(row.notes)}</p></div>`:''}
</div>`;
}
