// Importação de clientes vindos de outros sistemas (CSV/planilha).
// Evita duplicar: procura o cliente pelo CPF/CNPJ (normalizado) e depois pelo e-mail.
// Cliente existente nunca é sobrescrito: com "completar", só preenche os campos que estão vazios.
import {normalizarDocumento,documentoValido} from './document.mjs';

const FIELDS=['name','kind','document','email','phone','telephone','birth','zip','address','number','district','city','state','notes'];
const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
function birthOf(value){
 const v=clean(value);if(!v)return '';
 let m=v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);if(m)return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
 m=v.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)return `${m[1]}-${m[2]}-${m[3]}`;
 return null;
}
function phoneOf(value){
 const d=clean(value).replace(/\D/g,'').replace(/^55(?=\d{10,11}$)/,'').replace(/^0(?=\d{10,11}$)/,'');
 if(!d)return '';
 if(d.length===10||d.length===11)return `(${d.slice(0,2)}) ${d.slice(2,-4)}-${d.slice(-4)}`;
 return clean(value);
}
function zipOf(value){const d=clean(value).replace(/\D/g,'');if(!d)return '';return d.length===8?d.slice(0,5)+'-'+d.slice(5):(d.length===7?'0'+d.slice(0,4)+'-'+d.slice(4):clean(value));}

// Normaliza uma linha já mapeada para os campos do cadastro. Devolve {data} ou {error}.
export function normalizeCustomer(input){
 const data={};for(const k of FIELDS)data[k]=clean(input?.[k]);
 if(!data.name)return{error:'Nome em branco.'};
 if(data.name.length>200)return{error:'Nome muito longo.'};
 if(data.document){if(!documentoValido(data.document))return{error:'CPF/CNPJ inválido: '+data.document};}
 const doc=data.document?normalizarDocumento(data.document):'';
 data.kind=/jur|pj|cnpj|empresa/i.test(data.kind)||doc.length===14?'Pessoa jurídica':'Pessoa física';
 data.email=data.email.toLowerCase();
 if(data.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))return{error:'E-mail inválido: '+data.email};
 const birth=birthOf(data.birth);if(birth===null)return{error:'Data de nascimento inválida: '+data.birth};data.birth=birth;
 data.phone=phoneOf(data.phone);data.telephone=phoneOf(data.telephone);
 if(!data.phone&&/^\(\d{2}\) 9/.test(data.telephone)){data.phone=data.telephone;data.telephone='';}
 data.zip=zipOf(data.zip);data.state=data.state.toUpperCase().slice(0,2);
 for(const k of Object.keys(data))if(!data[k])delete data[k];
 return{data,doc};
}

// rows: linhas mapeadas; existing: clientes atuais; save(data,id?) grava; update: completar campos vazios.
export function importCustomers({rows,existing,save,update=false,dryRun=false}){
 const byDoc=new Map(),byEmail=new Map();
 const index=c=>{const d=c.document?normalizarDocumento(c.document):'';if(d)byDoc.set(d,c);if(c.email)byEmail.set(String(c.email).toLowerCase(),c);};
 existing.forEach(index);
 const result=[],totals={novo:0,completado:0,existente:0,erro:0};
 rows.forEach((row,i)=>{
  const line=i+2,{data,doc,error}=normalizeCustomer(row);
  if(error){totals.erro++;result.push({line,action:'erro',name:clean(row?.name),message:error});return;}
  const found=(doc&&byDoc.get(doc))||(data.email&&byEmail.get(data.email));
  if(found){
   const missing=Object.fromEntries(Object.entries(data).filter(([k,v])=>k!=='kind'&&v&&!clean(found[k])));
   if(update&&Object.keys(missing).length){
    const merged={...found,...missing};
    if(!dryRun)try{save(merged,found.id);}catch(e){totals.erro++;result.push({line,action:'erro',name:data.name,message:e.message});return;}
    Object.assign(found,missing);index(found);totals.completado++;result.push({line,action:'completado',name:data.name,match:found.name,fields:Object.keys(missing)});
   }else{totals.existente++;result.push({line,action:'existente',name:data.name,match:found.name,by:doc&&byDoc.get(doc)===found?'CPF/CNPJ':'e-mail'});}
   return;
  }
  let saved={...data,id:'previa-'+line};
  if(!dryRun)try{saved=save(data);}catch(e){totals.erro++;result.push({line,action:'erro',name:data.name,message:e.message});return;}
  index(saved);totals.novo++;result.push({line,action:'novo',name:data.name});
 });
 return{totals,rows:result};
}
