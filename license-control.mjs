// Integração com o License Control (sistema central de licenças da LMD Sistemas).
// O License Control avisa, cliente por cliente, quem tem licença do Quadra Rápida. O campo se chama `cnpj`,
// mas pode trazer CPF (11 dígitos, com "tipo_documento":"cpf"), CNPJ numérico ou CNPJ alfanumérico (14 caracteres).
// Uma arena só funciona quando existe uma licença com ativo=true para o documento dela.
import {createHash,timingSafeEqual} from 'node:crypto';
import {fail} from './platform-security.mjs';
import {normalizarDocumento,documentoValido,tipoDocumento} from './document.mjs';

export const LICENSE_SYNC_PATH='/api/internal/license-control/tenants/sync';
const optionalText=(value,max)=>value==null?'':String(value).trim().slice(0,max);

export function createLicenseControl({db,syncToken=process.env.LICENSE_SYNC_TOKEN||'',audit=()=>{}}){
 db.exec(`CREATE TABLE IF NOT EXISTS license_tenants(
  tenant_id TEXT PRIMARY KEY,cnpj TEXT NOT NULL,empresa TEXT NOT NULL DEFAULT '',nome_fantasia TEXT NOT NULL DEFAULT '',produto TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,validade TEXT,ativo INTEGER NOT NULL,group_id TEXT,group_name TEXT,updated_at TEXT NOT NULL,received_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS license_tenants_cnpj ON license_tenants(cnpj);`);
 // Migração: tipo do documento (cpf | cnpj), preenchido pelo tamanho para o que já foi recebido; documentos em maiúsculas.
 if(!db.prepare('PRAGMA table_info(license_tenants)').all().some(c=>c.name==='tipo_documento')){
  db.exec("ALTER TABLE license_tenants ADD COLUMN tipo_documento TEXT NOT NULL DEFAULT 'cnpj'");
  db.exec("UPDATE license_tenants SET tipo_documento=CASE WHEN length(cnpj)=11 THEN 'cpf' ELSE 'cnpj' END,cnpj=upper(cnpj)");
 }
 // Revenda dona do cliente no License Control (opcional; sem revenda = venda direta da LMD).
 for(const [name,definition] of [['reseller_id','TEXT'],['reseller_name','TEXT']])if(!db.prepare('PRAGMA table_info(license_tenants)').all().some(c=>c.name===name))db.exec(`ALTER TABLE license_tenants ADD COLUMN ${name} ${definition}`);
 db.exec('CREATE INDEX IF NOT EXISTS license_tenants_reseller ON license_tenants(reseller_id)');
 const expected=syncToken?createHash('sha256').update(String(syncToken)).digest():null;

 // Comparação em tempo constante: os dois lados viram hashes do mesmo tamanho antes de comparar.
 function authorize(header){
  if(!expected)throw fail('Integração com o License Control não configurada (LICENSE_SYNC_TOKEN).',503);
  const match=/^Bearer\s+(.+)$/i.exec(String(header||'').trim());
  const received=createHash('sha256').update(match?match[1].trim():'').digest();
  if(!match||!timingSafeEqual(received,expected))throw fail('Token inválido.',401);
 }

 function validate(input){
  const errors=[];
  if(!input||typeof input!=='object'||Array.isArray(input))return {errors:['Payload deve ser um objeto JSON.']};
  const tenantId=typeof input.tenant_id==='string'?input.tenant_id.trim():'';
  if(!tenantId||tenantId.length>100)errors.push('tenant_id ausente ou inválido.');
  const cnpj=normalizarDocumento(input.cnpj),tipo=tipoDocumento(cnpj);
  const declared=input.tipo_documento==null||input.tipo_documento===''?null:String(input.tipo_documento).trim().toLowerCase();
  if(!documentoValido(cnpj))errors.push('cnpj deve ser um CPF (11 dígitos) ou CNPJ (14 caracteres) válido.');
  else if(declared&&declared!==tipo)errors.push(declared==='cpf'||declared==='cnpj'?`tipo_documento "${declared}" não confere com o documento informado.`:'tipo_documento deve ser "cpf" ou "cnpj".');
  if(typeof input.ativo!=='boolean')errors.push('ativo deve ser true ou false.');
  const updatedAt=Date.parse(input.updated_at);if(!input.updated_at||Number.isNaN(updatedAt))errors.push('updated_at ausente ou inválido.');
  const validade=input.validade==null||input.validade===''?null:Number.isNaN(Date.parse(input.validade))?undefined:new Date(input.validade).toISOString();
  if(validade===undefined)errors.push('validade inválida.');
  // Aceita "revenda": {"id","nome"} (ou "codigo"), ou os campos soltos revenda_id/revenda_nome. null ou ausente = sem revenda.
  const nested=input.revenda&&typeof input.revenda==='object'&&!Array.isArray(input.revenda)?input.revenda:null;
  if(input.revenda!=null&&!nested&&typeof input.revenda!=='string')errors.push('revenda deve ser um objeto {"id","nome"}.');
  const resellerId=optionalText(nested?(nested.id??nested.codigo):(input.revenda_id??input.reseller_id),100),resellerName=optionalText(nested?nested.nome:(input.revenda_nome??input.reseller_name??(typeof input.revenda==='string'?input.revenda:null)),200);
  if(resellerName&&!resellerId)errors.push('revenda sem id: informe revenda.id junto com o nome.');
  if(resellerId&&!/^[A-Za-z0-9._:-]{1,100}$/.test(resellerId))errors.push('revenda.id deve ter só letras, números, ponto, hífen, dois-pontos ou sublinhado.');
  if(errors.length)return {errors};
  return {row:{tenant_id:tenantId,cnpj,tipo_documento:tipo,empresa:optionalText(input.empresa,200),nome_fantasia:optionalText(input.nome_fantasia,200),produto:optionalText(input.produto,120),status:optionalText(input.status,40)||'unknown',validade,ativo:input.ativo?1:0,group_id:input.group_id==null?null:optionalText(input.group_id,100),group_name:input.group_name==null?null:optionalText(input.group_name,200),reseller_id:resellerId||null,reseller_name:resellerId?resellerName||null:null,updated_at:new Date(updatedAt).toISOString()}};
 }

 // Idempotente: o mesmo tenant_id pode chegar várias vezes. Avisos mais antigos que o salvo são ignorados.
 function sync(input){
  const {row,errors}=validate(input);if(errors)return {status:400,body:{success:false,errors}};
  const old=db.prepare('SELECT * FROM license_tenants WHERE tenant_id=?').get(row.tenant_id);
  if(old&&Date.parse(old.updated_at)>Date.parse(row.updated_at))return {status:200,body:{success:true,action:'ignored',reason:'updated_at mais antigo que o já recebido.'}};
  db.prepare(`INSERT INTO license_tenants(tenant_id,cnpj,empresa,nome_fantasia,produto,status,validade,ativo,group_id,group_name,reseller_id,reseller_name,updated_at,received_at,tipo_documento) VALUES(@tenant_id,@cnpj,@empresa,@nome_fantasia,@produto,@status,@validade,@ativo,@group_id,@group_name,@reseller_id,@reseller_name,@updated_at,@received_at,@tipo_documento)
   ON CONFLICT(tenant_id) DO UPDATE SET cnpj=excluded.cnpj,tipo_documento=excluded.tipo_documento,empresa=excluded.empresa,nome_fantasia=excluded.nome_fantasia,produto=excluded.produto,status=excluded.status,validade=excluded.validade,ativo=excluded.ativo,group_id=excluded.group_id,group_name=excluded.group_name,reseller_id=excluded.reseller_id,reseller_name=excluded.reseller_name,updated_at=excluded.updated_at,received_at=excluded.received_at`).run({...row,received_at:new Date().toISOString()});
  const action=!row.ativo?'disabled':old?'updated':'created';
  audit('license_control','license_'+action,row.cnpj);
  return {status:200,body:{success:true,action}};
 }

 // Licença vigente de um documento (CPF ou CNPJ): decide sempre pelo campo ativo enviado pelo License Control.
 // Os dois lados passam por normalizarDocumento, então pontuação e minúsculas não atrapalham.
 const forCnpj=cnpj=>{const value=normalizarDocumento(cnpj);if(!tipoDocumento(value))return null;return db.prepare('SELECT * FROM license_tenants WHERE cnpj=? ORDER BY ativo DESC,updated_at DESC LIMIT 1').get(value)||null;};
 const isActive=cnpj=>!!forCnpj(cnpj)?.ativo;
 const list=()=>db.prepare('SELECT * FROM license_tenants ORDER BY updated_at DESC').all().map(r=>({...r,ativo:!!r.ativo}));
 // Revendas conhecidas (vindas das licenças): código, nome mais recente e documentos dos clientes.
 const resellers=()=>{const rows=db.prepare('SELECT reseller_id,reseller_name,cnpj,ativo,updated_at FROM license_tenants WHERE reseller_id IS NOT NULL ORDER BY updated_at DESC').all();const map=new Map();for(const r of rows){if(!map.has(r.reseller_id))map.set(r.reseller_id,{id:r.reseller_id,name:r.reseller_name||r.reseller_id,documents:new Set(),active:new Set()});const x=map.get(r.reseller_id);x.documents.add(r.cnpj);if(r.ativo)x.active.add(r.cnpj);}return [...map.values()].map(x=>({id:x.id,name:x.name,documents:[...x.documents],activeDocuments:[...x.active]}));};
 return {authorize,sync,forCnpj,isActive,list,resellers,configured:!!expected};
}
