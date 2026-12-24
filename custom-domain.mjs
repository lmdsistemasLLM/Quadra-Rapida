// Domínio próprio da arena: a página de reservas abre em um endereço do cliente (ex.: reservas.arena.com.br).
// O cliente cria um registro no DNS dele (CNAME para subdomínio, A para o domínio principal) apontando para
// CUSTOM_DOMAIN_TARGET. O sistema confere o DNS, o Caddy emite o HTTPS sob demanda e só então o domínio fica ativo.
import {Resolver} from 'node:dns/promises';
import {isIP} from 'node:net';
import {domainToASCII} from 'node:url';
import {fail} from './platform-security.mjs';
import {featureOn} from './features.mjs';

export const DOMAIN_FEATURE='dominio-proprio';
export const PROBE_PATH='/.well-known/quadra-rapida';
export const ALLOW_PATH='/api/internal/domains/allow';
const MINUTE=60000,HOUR=60*MINUTE,DAY=24*HOUR;
// Pedido que nunca apontou para cá não segura o endereço para sempre: depois deste prazo outra arena pode usá-lo.
const CLAIM_DAYS=7;
const HOST=/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/;

export function normalizeHost(value){
 const text=String(value??'').trim().toLowerCase().replace(/^https?:\/\//,'').replace(/[/?#].*$/,'').replace(/\.$/,'');
 return domainToASCII(text)||'';
}
// Quantas partes formam o domínio registrado: arena.com = 2, arena.com.br = 3.
function rootSize(labels){
 const country=labels.at(-1).length===2,second=labels.at(-2);
 return labels.at(-1)==='br'||country&&['com','co','net','org','gov','edu'].includes(second)?3:2;
}
export function parseDomain(value){
 const domain=normalizeHost(value);
 if(!HOST.test(domain)||isIP(domain))throw fail('Digite só o domínio, como reservas.suaarena.com.br.');
 const labels=domain.split('.'),size=rootSize(labels);
 if(labels.length<size)throw fail('Digite o domínio completo, como reservas.suaarena.com.br.');
 const name=labels.slice(0,-size).join('.');
 return {domain,name:name||'@',apex:!name};
}

// DNS público, para não depender do cache do servidor. Erro de rede é diferente de "registro não existe".
export function publicDns(){
 const resolver=new Resolver({timeout:4000,tries:2});resolver.setServers(['1.1.1.1','8.8.8.8']);
 return {cname:host=>resolver.resolveCname(host),a:host=>resolver.resolve4(host),aaaa:host=>resolver.resolve6(host)};
}
async function lookup(fn,host){
 try{return (await fn(host)).map(x=>String(x).toLowerCase().replace(/\.$/,''));}
 catch(error){if(['ENOTFOUND','ENODATA'].includes(error.code))return [];throw error;}
}
// Abre o endereço de verdade: na primeira visita o Caddy emite o certificado. Só vale se quem responder for este sistema.
async function httpsProbe(domain){
 const response=await fetch('https://'+domain+PROBE_PATH,{redirect:'manual',signal:AbortSignal.timeout(25000)});
 return response.ok&&(await response.json()).domain===domain;
}

export function createCustomDomains({db,target='',publicUrl='',features,tenant,audit,dns=publicDns(),probe=httpsProbe,clock=()=>Date.now()}){
 target=normalizeHost(target);
 if(target&&!HOST.test(target))throw fail('CUSTOM_DOMAIN_TARGET deve ser só o endereço, como app.suaplataforma.com.br.');
 const own=[target,publicUrl&&new URL(publicUrl).hostname].filter(Boolean);
 // verified_at: o DNS já apontou para cá alguma vez (libera o certificado e o acesso pelo domínio).
 db.exec(`CREATE TABLE IF NOT EXISTS tenant_domains(tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),domain TEXT NOT NULL UNIQUE,status TEXT NOT NULL,problem TEXT NOT NULL DEFAULT '',found TEXT NOT NULL DEFAULT '',failures INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,verified_at TEXT,active_at TEXT,checked_at TEXT,next_check INTEGER NOT NULL)`);
 const iso=()=>new Date(clock()).toISOString();
 const row=id=>db.prepare('SELECT * FROM tenant_domains WHERE tenant_id=?').get(id);
 const enabled=id=>featureOn(features(id),DOMAIN_FEATURE);
 const checking=new Map();

 // Arena dona do endereço da visita. www.dominio.com.br acompanha o domínio principal.
 function byHost(header){
  const host=String(header||'').toLowerCase().replace(/:\d+$/,'').replace(/\.$/,'');if(!host||own.includes(host))return null;
  const find=value=>db.prepare('SELECT * FROM tenant_domains WHERE domain=? AND verified_at IS NOT NULL').get(value);
  let found=find(host),www=false;
  if(!found&&host.startsWith('www.')){found=find(host.slice(4));www=true;if(found&&!parseDomain(found.domain).apex)found=null;}
  return found?{tenant:tenant(found.tenant_id),domain:found.domain,enabled:enabled(found.tenant_id),www}:null;
 }
 const allowed=host=>!!byHost(host)?.enabled;
 // Endereço usado nos links: o domínio da arena quando está ativo; senão, o da plataforma.
 const activeOrigin=id=>{const r=row(id);return r?.status==='ativo'&&enabled(id)?'https://'+r.domain:'';};
 const pageUrl=(t,origin='')=>activeOrigin(t.id)||origin.replace(/\/$/,'')+'/reservar/'+t.slug;

 async function records(domain){
  const {apex}=parseDomain(domain);
  return apex?(await lookup(dns.a,target)).map(value=>({type:'A',name:'@',value})):[{type:'CNAME',name:parseDomain(domain).name,value:target}];
 }
 async function view(t){
  const r=row(t.id);if(!r)return {ready:!!target,domain:null};
  const {apex}=parseDomain(r.domain);let list=[];try{list=target?await records(r.domain):[];}catch{}
  return {ready:!!target,domain:r.domain,apex,target,status:r.status,problem:r.problem,found:r.found,records:list,verified:!!r.verified_at,createdAt:r.created_at,checkedAt:r.checked_at,activeAt:r.active_at};
 }
 function save(actor,t,value){
  if(!target)throw fail('O domínio próprio ainda não está disponível. Fale com o suporte da Quadra Rápida.',409);
  const {domain}=parseDomain(value);
  if(own.some(host=>domain===host||domain.endsWith('.'+host)||host.endsWith('.'+domain)))throw fail('Este endereço é da plataforma. Digite um domínio seu.');
  const current=row(t.id);if(current?.domain===domain)return;
  const other=db.prepare('SELECT * FROM tenant_domains WHERE domain=? AND tenant_id<>?').get(domain,t.id);
  if(other&&(other.verified_at||Date.parse(other.created_at)>clock()-CLAIM_DAYS*DAY))throw fail('Este domínio já está em uso em outra arena. Se ele é seu, fale com o suporte da Quadra Rápida.',409);
  if(other)db.prepare('DELETE FROM tenant_domains WHERE tenant_id=?').run(other.tenant_id);
  db.prepare("INSERT OR REPLACE INTO tenant_domains(tenant_id,domain,status,created_at,next_check) VALUES(?,?,'aguardando',?,?)").run(t.id,domain,iso(),clock()+2*MINUTE);
  audit(actor.id,'set_custom_domain',t.id);
 }
 function remove(actor,t){if(db.prepare('DELETE FROM tenant_domains WHERE tenant_id=?').run(t.id).changes)audit(actor.id,'remove_custom_domain',t.id);}

 // {ok} | {ok:false,problem,found}. Lança erro quando não deu para consultar o DNS.
 async function inspect(domain){
  const cname=await lookup(dns.cname,domain),direct=cname.includes(target);
  const [ours,ours6,theirs,theirs6]=await Promise.all([lookup(dns.a,target),lookup(dns.aaaa,target),lookup(dns.a,domain),lookup(dns.aaaa,domain)]);
  if(!ours.length&&!ours6.length)throw new Error('O destino '+target+' não tem endereço no DNS.');
  if(direct)return {ok:true};
  if(!theirs.length&&!theirs6.length)return cname.length?{ok:false,problem:'destino',found:cname[0]}:{ok:false,problem:'ausente',found:''};
  const wrong=theirs.find(ip=>!ours.includes(ip)),wrong6=theirs6.find(ip=>!ours6.includes(ip));
  if(wrong)return {ok:false,problem:'destino',found:cname[0]||wrong};
  // Um AAAA antigo desvia parte das visitas e impede o certificado, mesmo com o registro A certo.
  if(wrong6)return {ok:false,problem:'ipv6',found:wrong6};
  return {ok:true};
 }
 const wait=r=>{if(r.status==='ativo')return DAY;const age=clock()-Date.parse(r.created_at);return age<HOUR?2*MINUTE:age<DAY?15*MINUTE:age<7*DAY?HOUR:6*HOUR;};
 async function run(id){
  const before=row(id);if(!before||!target)return null;
  const put=change=>{const next={...before,...change,checked_at:iso()};
   // O dono pode ter trocado ou removido o domínio durante a consulta: nesse caso o resultado não vale mais.
   const saved=db.prepare('UPDATE tenant_domains SET status=?,problem=?,found=?,failures=?,verified_at=?,active_at=?,checked_at=?,next_check=? WHERE tenant_id=? AND domain=?').run(next.status,next.problem,next.found,next.failures,next.verified_at,next.active_at,next.checked_at,clock()+(change.retry||wait(next)),id,before.domain).changes;
   return saved?{domain:before.domain,from:before.status,to:next.status}:null;};
  let dnsResult;try{dnsResult=await inspect(before.domain);}catch(error){console.error('Domínio próprio:',before.domain,error.message);return put({retry:15*MINUTE});}
  if(!dnsResult.ok){
   // Domínio no ar só sai depois de duas conferências seguidas com problema.
   if(before.status==='ativo'&&before.failures<1)return put({failures:1,retry:10*MINUTE});
   return put({status:dnsResult.problem==='ausente'&&!before.active_at?'aguardando':'corrigir',problem:dnsResult.problem,found:dnsResult.found,failures:before.failures+1});
  }
  const verified_at=before.verified_at||iso();
  // O certificado só é liberado para domínio conferido, então grava antes de abrir o endereço.
  if(!before.verified_at)db.prepare('UPDATE tenant_domains SET verified_at=? WHERE tenant_id=? AND domain=?').run(verified_at,id,before.domain);
  let online=false;try{online=await probe(before.domain);}catch{}
  if(online)return put({status:'ativo',problem:'',found:'',failures:0,verified_at,active_at:before.status==='ativo'?before.active_at:iso()});
  if(before.status==='ativo'&&before.failures<1)return put({failures:1,retry:10*MINUTE});
  return put({status:'ativando',problem:'https',found:'',failures:before.failures+1,verified_at});
 }
 // Uma conferência por arena de cada vez; quem chega junto espera a mesma resposta.
 function check(id){if(!checking.has(id))checking.set(id,run(id).finally(()=>checking.delete(id)));return checking.get(id);}
 async function poll(onChange=()=>{}){
  if(!target)return;
  for(const {tenant_id} of db.prepare('SELECT tenant_id FROM tenant_domains WHERE next_check<=? ORDER BY next_check LIMIT 20').all(clock())){
   if(!enabled(tenant_id)){db.prepare('UPDATE tenant_domains SET next_check=? WHERE tenant_id=?').run(clock()+HOUR,tenant_id);continue;}
   try{const change=await check(tenant_id);if(change&&change.from!==change.to)onChange(tenant_id,change);}catch(error){console.error('Domínio próprio:',error.message);}
  }
 }
 return {target,byHost,allowed,activeOrigin,pageUrl,view,save,remove,check,poll,row};
}
