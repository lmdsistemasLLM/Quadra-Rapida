// Avaliações das arenas: só quem jogou avalia (uma avaliação por jogador por arena, que ele pode atualizar),
// 1 a 5 estrelas e comentário. O dono responde e pode pedir revisão; quem oculta é o administrador da plataforma.
import {randomUUID} from 'node:crypto';

const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const clean=(v,max)=>String(v??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'').replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim().slice(0,max);
// "Lucas Moreira" -> "Lucas M." (o nome completo não fica exposto na página pública).
export const publicName=name=>{const parts=String(name||'').trim().split(/\s+/).filter(Boolean);return parts.length?parts[0]+(parts.length>1?' '+parts[parts.length-1][0].toUpperCase()+'.':''):'Jogador';};

export function createReviews(db,now=()=>new Date().toISOString()){
 db.exec(`CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,account_id TEXT NOT NULL,author TEXT NOT NULL,rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),comment TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
  reply TEXT NOT NULL DEFAULT '',reply_at TEXT,reply_by TEXT NOT NULL DEFAULT '',flag_reason TEXT NOT NULL DEFAULT '',flagged_at TEXT,hidden INTEGER NOT NULL DEFAULT 0,hidden_reason TEXT NOT NULL DEFAULT '',hidden_at TEXT,UNIQUE(tenant_id,account_id));
  CREATE INDEX IF NOT EXISTS reviews_tenant ON reviews(tenant_id,hidden,updated_at);`);
 const view=r=>r&&({id:r.id,author:r.author,rating:r.rating,comment:r.comment,createdAt:r.created_at,updatedAt:r.updated_at,reply:r.reply,replyAt:r.reply_at,hidden:!!r.hidden,hiddenReason:r.hidden_reason,flagReason:r.flag_reason,flaggedAt:r.flagged_at});
 const get=(tenantId,id)=>{const r=db.prepare('SELECT * FROM reviews WHERE tenant_id=? AND id=?').get(tenantId,id);if(!r)throw fail('Avaliação não encontrada.',404);return r;};
 function summary(tenantId){
  const rows=db.prepare('SELECT rating,count(*) AS n FROM reviews WHERE tenant_id=? AND hidden=0 GROUP BY rating').all(tenantId),dist=[0,0,0,0,0];
  for(const r of rows)dist[r.rating-1]=r.n;const count=dist.reduce((a,b)=>a+b,0),total=dist.reduce((a,n,i)=>a+n*(i+1),0);
  return {count,average:count?Math.round(total/count*10)/10:0,dist};
 }
 const list=(tenantId,{hidden=false,limit=20,offset=0}={})=>db.prepare(`SELECT * FROM reviews WHERE tenant_id=? ${hidden?'':'AND hidden=0'} ORDER BY updated_at DESC LIMIT ? OFFSET ?`).all(tenantId,Math.min(100,limit),Math.max(0,offset)).map(view);
 const mine=(tenantId,accountId)=>view(db.prepare('SELECT * FROM reviews WHERE tenant_id=? AND account_id=?').get(tenantId,accountId));
 function save(tenantId,account,input,{played}){
  if(!played)throw fail('Só quem já jogou na arena pode avaliar. Depois do seu primeiro jogo, volte aqui.',403);
  const rating=Number(input?.rating);if(!Number.isInteger(rating)||rating<1||rating>5)throw fail('Escolha de 1 a 5 estrelas.');
  const comment=clean(input?.comment,600);const old=db.prepare('SELECT * FROM reviews WHERE tenant_id=? AND account_id=?').get(tenantId,account.id),stamp=now();
  if(old){db.prepare('UPDATE reviews SET rating=?,comment=?,author=?,updated_at=? WHERE id=?').run(rating,comment,publicName(account.name),stamp,old.id);return {review:mine(tenantId,account.id),created:false};}
  db.prepare('INSERT INTO reviews(id,tenant_id,account_id,author,rating,comment,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),tenantId,account.id,publicName(account.name),rating,comment,stamp,stamp);
  return {review:mine(tenantId,account.id),created:true};
 }
 function reply(tenantId,id,text,by){const r=get(tenantId,id),body=clean(text,600);db.prepare('UPDATE reviews SET reply=?,reply_at=?,reply_by=? WHERE id=?').run(body,body?now():null,body?String(by||'').slice(0,100):'',id);return {review:view(get(tenantId,id)),accountId:r.account_id,first:!r.reply&&!!body};}
 function flag(tenantId,id,reason){get(tenantId,id);const why=clean(reason,300);if(!why)throw fail('Conte o motivo para a equipe da plataforma analisar.');db.prepare('UPDATE reviews SET flag_reason=?,flagged_at=? WHERE id=?').run(why,now(),id);return view(get(tenantId,id));}
 // Moderação (administrador da plataforma).
 const adminList=()=>db.prepare(`SELECT r.*,t.name AS tenant_name,t.slug AS tenant_slug FROM reviews r JOIN tenants t ON t.id=r.tenant_id ORDER BY (r.flagged_at IS NOT NULL AND r.hidden=0) DESC,r.updated_at DESC LIMIT 300`).all().map(r=>({...view(r),tenant:r.tenant_name,slug:r.tenant_slug}));
 function moderate(id,{hidden,reason}){const r=db.prepare('SELECT * FROM reviews WHERE id=?').get(id);if(!r)throw fail('Avaliação não encontrada.',404);const why=clean(reason,300);if(hidden&&!why)throw fail('Informe o motivo para ocultar.');
  db.prepare('UPDATE reviews SET hidden=?,hidden_reason=?,hidden_at=?,flagged_at=CASE WHEN ? THEN flagged_at ELSE NULL END,flag_reason=CASE WHEN ? THEN flag_reason ELSE \'\' END WHERE id=?').run(hidden?1:0,hidden?why:'',hidden?now():null,hidden?1:0,hidden?1:0,id);
  return view(db.prepare('SELECT * FROM reviews WHERE id=?').get(id));}
 return {summary,list,mine,save,reply,flag,adminList,moderate};
}
