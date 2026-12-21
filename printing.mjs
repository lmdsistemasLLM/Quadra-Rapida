// Fila de impressão e robôs de impressão (um ou mais computadores por arena).
// O robô entra com um código de pareamento de 6 dígitos gerado na gestão e recebe uma chave própria.
// Ele busca a fila da arena dele, imprime direto na térmica e confirma cada via.
import {createHash,randomBytes,randomInt,randomUUID} from 'node:crypto';
import {PRINT_ROUTES,layoutDoc,normalizeDoc,normalizeReceipt,escposBytes,charsetOf} from './print-doc.mjs';

const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const hash=token=>createHash('sha256').update(String(token)).digest('hex');
const ONLINE_MS=90_000,LEASE_MS=60_000,PAIR_MS=10*60_000;
export const AGENT_VERSION='1.3.0';

export function createPrinting(db,now=()=>new Date().toISOString()){
 db.exec(`CREATE TABLE IF NOT EXISTS print_agents(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,name TEXT NOT NULL,token_hash TEXT NOT NULL UNIQUE,version TEXT,printers TEXT NOT NULL DEFAULT '[]',created_at TEXT NOT NULL,last_seen TEXT,revoked_at TEXT);
 CREATE TABLE IF NOT EXISTS print_pairings(code TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,expires_at TEXT NOT NULL,used_at TEXT);
 CREATE TABLE IF NOT EXISTS print_settings(tenant_id TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS print_jobs(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,source_key TEXT NOT NULL,route TEXT NOT NULL,agent_id TEXT NOT NULL,printer TEXT NOT NULL,width INTEGER NOT NULL,title TEXT NOT NULL,doc TEXT NOT NULL,status TEXT NOT NULL,error TEXT,created_by TEXT,created_at TEXT NOT NULL,leased_until TEXT,printed_at TEXT,UNIQUE(tenant_id,source_key));
 CREATE INDEX IF NOT EXISTS print_jobs_agent ON print_jobs(agent_id,status);`);
 const ms=s=>s?Date.parse(s):0,nowMs=()=>Date.parse(now());
 const agentView=a=>a&&({id:a.id,name:a.name,version:a.version||'',printers:JSON.parse(a.printers||'[]'),createdAt:a.created_at,lastSeen:a.last_seen,online:!a.revoked_at&&nowMs()-ms(a.last_seen)<ONLINE_MS,revoked:!!a.revoked_at});
 const agents=tenantId=>db.prepare('SELECT * FROM print_agents WHERE tenant_id=? AND revoked_at IS NULL ORDER BY created_at').all(tenantId).map(agentView);

 const defaults={routes:{},autoReceipt:false,autoCash:true};
 const settings=tenantId=>{const row=db.prepare('SELECT data FROM print_settings WHERE tenant_id=?').get(tenantId),data={...defaults,...(row?JSON.parse(row.data):{})};return{...data,receipt:normalizeReceipt(data.receipt)};};
 const store=(tenantId,data)=>db.prepare('INSERT INTO print_settings VALUES(?,?) ON CONFLICT(tenant_id) DO UPDATE SET data=excluded.data').run(tenantId,JSON.stringify(data));
 // Cupom: nome, CPF/CNPJ, linhas do topo e mensagem final. Não mexe nas impressoras.
 function saveReceipt(tenantId,input){const data={...settings(tenantId),receipt:normalizeReceipt(input)};store(tenantId,data);return data;}
 function saveSettings(tenantId,input){
  const mine=new Set(agents(tenantId).map(a=>a.id)),routes={};
  for(const [key] of PRINT_ROUTES){
   const r=input?.routes?.[key];if(!r||!r.agentId)continue;
   if(!mine.has(r.agentId))throw fail('Escolha um computador ligado a esta arena.');
   const printer=String(r.printer||'').trim();if(!printer||printer.length>120)throw fail('Escolha a impressora de cada destino.');
   if(/[\u0000-\u001f]/.test(printer))throw fail('Nome de impressora inválido.');
   routes[key]={agentId:r.agentId,printer,width:Number(r.width)===58?58:80,charset:charsetOf(r.charset)};
  }
  const data={routes,autoReceipt:input?.autoReceipt===true,autoCash:input?.autoCash!==false,receipt:settings(tenantId).receipt};
  store(tenantId,data);
  return data;
 }
 // Destino sem impressora própria (cozinha, bar) cai no balcão.
 const target=(tenantId,route)=>{const s=settings(tenantId),r=s.routes[route]||s.routes.balcao;if(!r)return null;const a=db.prepare('SELECT * FROM print_agents WHERE id=? AND tenant_id=? AND revoked_at IS NULL').get(r.agentId,tenantId);return a?{...r,route:s.routes[route]?route:'balcao'}:null;};
 const ready=(tenantId,route='balcao')=>!!target(tenantId,route);

 function pairCode(tenantId){
  db.prepare('DELETE FROM print_pairings WHERE tenant_id=? OR expires_at<?').run(tenantId,now());
  let code;do code=String(randomInt(0,1_000_000)).padStart(6,'0');while(db.prepare('SELECT 1 FROM print_pairings WHERE code=?').get(code));
  const expiresAt=new Date(nowMs()+PAIR_MS).toISOString();db.prepare('INSERT INTO print_pairings VALUES(?,?,?,NULL)').run(code,tenantId,expiresAt);
  return{code,expiresAt};
 }
 function pair(input){
  const code=String(input?.code||'').replace(/\D/g,'');const p=code.length===6&&db.prepare('SELECT * FROM print_pairings WHERE code=?').get(code);
  if(!p||p.used_at||ms(p.expires_at)<nowMs())throw fail('Código inválido ou vencido. Gere outro na gestão da arena, em Configuração › Impressão.',403);
  const name=String(input?.name||'Computador').replace(/[\u0000-\u001f]+/g,' ').trim().slice(0,60)||'Computador',token=randomBytes(32).toString('base64url'),id=randomUUID();
  db.prepare('UPDATE print_pairings SET used_at=? WHERE code=?').run(now(),code);
  db.prepare("INSERT INTO print_agents(id,tenant_id,name,token_hash,version,printers,created_at,last_seen) VALUES(?,?,?,?,?,'[]',?,?)").run(id,p.tenant_id,name,hash(token),String(input?.version||'').slice(0,20),now(),now());
  return{token,agentId:id,tenantId:p.tenant_id};
 }
 const auth=token=>{const a=token&&db.prepare('SELECT * FROM print_agents WHERE token_hash=? AND revoked_at IS NULL').get(hash(token));if(!a)throw fail('Este computador não está mais ligado à arena. Pareie de novo.',401);return a;};
 function hello(agent,input){
  const printers=(Array.isArray(input?.printers)?input.printers:[]).slice(0,40).map(x=>String(x||'').replace(/[\u0000-\u001f]+/g,' ').trim().slice(0,120)).filter(Boolean);
  db.prepare('UPDATE print_agents SET last_seen=?,printers=?,version=? WHERE id=?').run(now(),JSON.stringify(printers),String(input?.version||agent.version||'').slice(0,20),agent.id);
  return{name:agent.name,version:AGENT_VERSION,poll:3};
 }
 function revoke(tenantId,agentId){
  const r=db.prepare('UPDATE print_agents SET revoked_at=? WHERE id=? AND tenant_id=? AND revoked_at IS NULL').run(now(),agentId,tenantId);if(!r.changes)throw fail('Computador não encontrado.',404);
  db.prepare("UPDATE print_jobs SET status='falhou',error='Computador desligado da arena.' WHERE agent_id=? AND status='pendente'").run(agentId);
  const s=settings(tenantId);for(const k of Object.keys(s.routes))if(s.routes[k].agentId===agentId)delete s.routes[k];db.prepare('UPDATE print_settings SET data=? WHERE tenant_id=?').run(JSON.stringify(s),tenantId);
  return{ok:true};
 }

 // Põe na fila. Mesma chave = mesma via (não imprime duas vezes). Sem robô configurado devolve null: quem chamou usa o navegador.
 function enqueue(tenantId,{key,route='balcao',doc,by=''}){
  const t=target(tenantId,route);if(!t)return null;const d=normalizeDoc(doc),source=String(key||randomUUID()).slice(0,160);
  db.prepare("INSERT OR IGNORE INTO print_jobs(id,tenant_id,source_key,route,agent_id,printer,width,title,doc,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,'pendente',?,?)").run(randomUUID(),tenantId,source,t.route,t.agentId,t.printer,t.width,d.title,JSON.stringify(d),String(by).slice(0,80),now());
  return jobView(db.prepare('SELECT * FROM print_jobs WHERE tenant_id=? AND source_key=?').get(tenantId,source));
 }
 const jobView=j=>j&&({id:j.id,route:j.route,title:j.title,status:j.status,error:j.error||'',printer:j.printer,createdAt:j.created_at,createdBy:j.created_by||'',printedAt:j.printed_at});
 const list=tenantId=>db.prepare('SELECT * FROM print_jobs WHERE tenant_id=? ORDER BY created_at DESC LIMIT 60').all(tenantId).map(jobView);
 function reprint(tenantId,id,by){
  const j=db.prepare('SELECT * FROM print_jobs WHERE id=? AND tenant_id=?').get(id,tenantId);if(!j)throw fail('Impressão não encontrada.',404);
  const doc=JSON.parse(j.doc);if(!/REIMPRESS/.test(j.doc))doc.lines.splice(1,0,{t:'center',v:'REIMPRESSÃO',b:true});
  const job=enqueue(tenantId,{key:j.source_key+'#'+randomUUID().slice(0,8),route:j.route,doc,by});if(!job)throw fail('Nenhum robô de impressão configurado para esta arena.',409);return job;
 }
 // O robô pega até 10 vias. Cada via fica reservada por 60 s; se ele cair, volta para a fila.
 function next(agent){
  const stamp=now(),until=new Date(nowMs()+LEASE_MS).toISOString();
  db.prepare('UPDATE print_agents SET last_seen=? WHERE id=?').run(stamp,agent.id);
  // Robôs antes da 1.2.0 só tratam uma via por vez (a lista chegava inteira como se fosse uma via só).
  const limit=/^1\.[01]\./.test(agent.version||'1.0.0')?1:10;
  const jobs=db.prepare("SELECT * FROM print_jobs WHERE agent_id=? AND status='pendente' AND (leased_until IS NULL OR leased_until<?) ORDER BY created_at LIMIT ?").all(agent.id,stamp,limit);
  for(const j of jobs)db.prepare('UPDATE print_jobs SET leased_until=? WHERE id=?').run(until,j.id);
  // raw: bytes ESC/POS prontos (robô 1.3.0+, com a tabela de acentos do destino); lines fica para robôs antigos.
  const routes=settings(agent.tenant_id).routes;
  const legacy=/^1\.[0-2]\./.test(agent.version||'1.0.0');
  return jobs.map(j=>{const doc=JSON.parse(j.doc);return{id:j.id,printer:j.printer,width:j.width,title:j.title,lines:legacy?layoutDoc(doc,j.width):[],raw:Buffer.from(escposBytes(doc,j.width,{charset:routes[j.route]?.charset})).toString('base64')};});
 }
 function finish(agent,id,input){
  const j=db.prepare('SELECT * FROM print_jobs WHERE id=? AND agent_id=?').get(id,agent.id);if(!j)throw fail('Impressão não encontrada.',404);
  if(j.status!=='pendente')return{ok:true};
  if(input?.ok)db.prepare("UPDATE print_jobs SET status='impresso',printed_at=?,error=NULL WHERE id=?").run(now(),id);
  else db.prepare("UPDATE print_jobs SET status='falhou',error=? WHERE id=?").run(String(input?.error||'A impressora não respondeu.').slice(0,200),id);
  return{ok:true};
 }
 function retry(tenantId,id){const r=db.prepare("UPDATE print_jobs SET status='pendente',error=NULL,leased_until=NULL WHERE id=? AND tenant_id=? AND status='falhou'").run(id,tenantId);if(!r.changes)throw fail('Só dá para tentar de novo uma impressão que falhou.',409);return{ok:true};}
 const summary=tenantId=>({agents:agents(tenantId),settings:settings(tenantId),jobs:list(tenantId),ready:ready(tenantId)});
 const onlineCount=()=>db.prepare('SELECT count(DISTINCT tenant_id) AS n FROM print_agents WHERE revoked_at IS NULL AND last_seen>?').get(new Date(nowMs()-ONLINE_MS).toISOString()).n;
 return{agents,settings,saveSettings,saveReceipt,ready,pairCode,pair,auth,hello,revoke,enqueue,list,reprint,next,finish,retry,summary,onlineCount};
}
