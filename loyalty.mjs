// Fidelidade da arena: pontos por reserva paga e por indicação, trocados por crédito na arena.
// Os pontos ganhos são calculados das reservas (reserva cancelada ou estornada deixa de contar);
// as trocas ficam gravadas como crédito do cliente (creditos.points). Compartilhado com o navegador em /loyalty.mjs.
const num=(v,d)=>{const n=Number(String(v??'').replace(',','.'));return Number.isFinite(n)?n:d;};

export function loyaltyConfig(raw={}){
 return {enabled:raw.enabled==='Sim',perReal:Math.max(0,num(raw.perReal,1)),redeemPoints:Math.max(1,Math.round(num(raw.redeemPoints,500))),
  redeemValue:Math.max(0,num(raw.redeemValue,25)),referralPoints:Math.max(0,Math.round(num(raw.referralPoints,100))),since:/^\d{4}-\d{2}-\d{2}$/.test(raw.since||'')?raw.since:''};
}

/** Confere e normaliza a tela de configuração (lança Error com a mensagem para o dono). */
export function normalizeLoyalty(data){
 const check=(key,label,min,max)=>{const v=num(data[key],NaN);if(data[key]===''||!Number.isFinite(v)||v<min||v>max)throw new Error(`${label}: informe um número entre ${min} e ${max}.`);data[key]=String(v);};
 if(!['Sim','Não'].includes(data.enabled))data.enabled='Não';
 check('perReal','Pontos por real',0,100);check('redeemPoints','Pontos para trocar',1,1000000);check('redeemValue','Crédito da troca',0.01,10000);check('referralPoints','Pontos por indicação',0,1000000);
 if(data.since&&!/^\d{4}-\d{2}-\d{2}$/.test(data.since))throw new Error('Data de início inválida.');
 return data;
}

const paid=(b,since)=>b.status==='Recebido'&&b.kind!=='Aula'&&(!since||b.date>=since);

export function loyaltyOf(records,cfg,customerId){
 const agenda=records.agenda||[],out={earned:0,referral:0,spent:0,balance:0,bookings:0,referred:[],canRedeem:false};
 if(!customerId)return out;
 for(const b of agenda)if(b.customerId===customerId&&paid(b,cfg.since)){out.earned+=Math.floor(Number(b.value||0)*cfg.perReal);out.bookings++;}
 const payers=new Set(agenda.filter(b=>paid(b,cfg.since)).map(b=>b.customerId));
 for(const c of records.clientes||[])if(c.referredBy===customerId){const ok=payers.has(c.id);out.referred.push({name:String(c.name||'').split(' ')[0],ok});if(ok)out.referral+=cfg.referralPoints;}
 out.spent=(records.creditos||[]).filter(x=>x.customerId===customerId&&Number(x.points)>0).reduce((n,x)=>n+Number(x.points),0);
 out.balance=out.earned+out.referral-out.spent;out.canRedeem=cfg.enabled&&cfg.redeemValue>0&&out.balance>=cfg.redeemPoints;
 return out;
}

export function loyaltyRanking(records,cfg,limit=10){
 return (records.clientes||[]).map(c=>({id:c.id,name:c.name,...loyaltyOf(records,cfg,c.id)})).filter(x=>x.earned+x.referral>0).sort((a,b)=>b.balance-a.balance).slice(0,limit);
}
