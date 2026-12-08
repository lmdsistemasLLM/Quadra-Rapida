// Integração com o License Control (sistema central de licenças da LMD Sistemas).
// O License Control avisa, empresa por empresa (CNPJ), quem tem licença do Quadra Rápida.
// Uma arena só funciona quando existe uma licença com ativo=true para o CNPJ dela.
import {createHash,timingSafeEqual} from 'node:crypto';
import {fail} from './platform-security.mjs';

export const LICENSE_SYNC_PATH='/api/internal/license-control/tenants/sync';
const digits=value=>String(value??'').replace(/\D/g,'');
const optionalText=(value,max)=>value==null?'':String(value).trim().slice(0,max);

export function createLicenseControl({db,syncToken=process.env.LICENSE_SYNC_TOKEN||'',audit=()=>{}}){
 db.exec(`CREATE TABLE IF NOT EXISTS license_tenants(
  tenant_id TEXT PRIMARY KEY,cnpj TEXT NOT NULL,empresa TEXT NOT NULL DEFAULT '',nome_fantasia TEXT NOT NULL DEFAULT '',produto TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,validade TEXT,ativo INTEGER NOT NULL,group_id TEXT,group_name TEXT,updated_at TEXT NOT NULL,received_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS license_tenants_cnpj ON license_tenants(cnpj);`);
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
  const cnpj=digits(input.cnpj);if(cnpj.length!==14)errors.push('cnpj deve ter 14 dígitos.');
  if(typeof input.ativo!=='boolean')errors.push('ativo deve ser true ou false.');
  const updatedAt=Date.parse(input.updated_at);if(!input.updated_at||Number.isNaN(updatedAt))errors.push('updated_at ausente ou inválido.');
  const validade=input.validade==null||input.validade===''?null:Number.isNaN(Date.parse(input.validade))?undefined:new Date(input.validade).toISOString();
  if(validade===undefined)errors.push('validade inválida.');
  if(errors.length)return {errors};
  return {row:{tenant_id:tenantId,cnpj,empresa:optionalText(input.empresa,200),nome_fantasia:optionalText(input.nome_fantasia,200),produto:optionalText(input.produto,120),status:optionalText(input.status,40)||'unknown',validade,ativo:input.ativo?1:0,group_id:input.group_id==null?null:optionalText(input.group_id,100),group_name:input.group_name==null?null:optionalText(input.group_name,200),updated_at:new Date(updatedAt).toISOString()}};
 }

 // Idempotente: o mesmo tenant_id pode chegar várias vezes. Avisos mais antigos que o salvo são ignorados.
 function sync(input){
  const {row,errors}=validate(input);if(errors)return {status:400,body:{success:false,errors}};
  const old=db.prepare('SELECT * FROM license_tenants WHERE tenant_id=?').get(row.tenant_id);
  if(old&&Date.parse(old.updated_at)>Date.parse(row.updated_at))return {status:200,body:{success:true,action:'ignored',reason:'updated_at mais antigo que o já recebido.'}};
  db.prepare(`INSERT INTO license_tenants VALUES(@tenant_id,@cnpj,@empresa,@nome_fantasia,@produto,@status,@validade,@ativo,@group_id,@group_name,@updated_at,@received_at)
   ON CONFLICT(tenant_id) DO UPDATE SET cnpj=excluded.cnpj,empresa=excluded.empresa,nome_fantasia=excluded.nome_fantasia,produto=excluded.produto,status=excluded.status,validade=excluded.validade,ativo=excluded.ativo,group_id=excluded.group_id,group_name=excluded.group_name,updated_at=excluded.updated_at,received_at=excluded.received_at`).run({...row,received_at:new Date().toISOString()});
  const action=!row.ativo?'disabled':old?'updated':'created';
  audit('license_control','license_'+action,row.cnpj);
  return {status:200,body:{success:true,action}};
 }

 // Licença vigente de um CNPJ: decide sempre pelo campo ativo enviado pelo License Control.
 const forCnpj=cnpj=>{const value=digits(cnpj);if(value.length!==14)return null;return db.prepare('SELECT * FROM license_tenants WHERE cnpj=? ORDER BY ativo DESC,updated_at DESC LIMIT 1').get(value)||null;};
 const isActive=cnpj=>!!forCnpj(cnpj)?.ativo;
 const list=()=>db.prepare('SELECT * FROM license_tenants ORDER BY updated_at DESC').all().map(r=>({...r,ativo:!!r.ativo}));
 return {authorize,sync,forCnpj,isActive,list,configured:!!expected};
}
