// Pré-visualização local com dados FICTÍCIOS, em banco temporário separado (nunca usa data/).
// Uso: npm run preview:demo  → http://127.0.0.1:3100  (e-mails ficam só no console, nenhum envio real)
// Só na demonstração, cadastros entram sem confirmar e-mail (PREVIEW_AUTO_VERIFY=0 volta a exigir).
// O sistema real (npm start) continua exigindo a confirmação por e-mail.
import {mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlatform} from '../platform.mjs';
import {hashPassword,password} from '../platform-security.mjs';

const port=Number(process.env.PREVIEW_PORT||3100),directory=process.env.PREVIEW_DATA_DIR||join(tmpdir(),'quadra-rapida-preview');
await mkdir(directory,{recursive:true});
const autoVerify=process.env.PREVIEW_AUTO_VERIFY!=='0';
const admin={name:'Admin Demonstração',email:'admin@demo.local',password:'admin-teste'};
const mails=[];
const server=await createPlatform({dataDirectory:directory,mode:'test',secureCookies:false,requireEmailVerification:!autoVerify,licenseSyncToken:'demo-license-token',
 // Domínio próprio: a tela funciona, mas nenhum DNS real é consultado (fica em "Aguardando propagação").
 domainTarget:'app.quadrarapida.example',domainDns:{cname:async()=>[],a:async host=>host==='app.quadrarapida.example'?['203.0.113.10']:[],aaaa:async()=>[]},domainProbe:async()=>false,
 smtpFactory:()=>({verify:async()=>true,sendMail:async message=>{mails.push(message);console.log(`[e-mail fictício] para ${message.to}: ${message.subject}\n${message.text}\n`);return {messageId:'preview'};}}),
 fetchImpl:async()=>{throw new Error('Pré-visualização sem chamadas ao Mercado Pago.');},});
await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
const {store}=server.platform,origin='http://127.0.0.1:'+port;
if(!store.db.prepare('SELECT id FROM accounts WHERE superadmin=1').get()){
 store.initializeAdmin(admin);
 store.integrations.save('platform','smtp',{host:'smtp.demo.local',port:587,user:'demo',password:'smtp-ficticio',from:'nao-responda@demo.local'});
 const arenas=[
  ['Mariana Souza','mariana@demo.local','Arena Beira-Mar','arena-beira-mar','12345678000195','11988887777','São Paulo','SP',[['Quadra 1','Beach Tennis','Areia',true],['Quadra 2','Beach Tennis','Areia',false],['Quadra 3','Futevôlei','Areia',false]],'','license'],
  ['Carlos Lima','carlos@demo.local','Clube Pádel Sul','padel-sul','11222333000181','51999990000','Porto Alegre','RS',[['Pádel 1','Pádel','Sintético',true],['Pádel 2','Pádel','Sintético',true]],'',null],
  // Arena de pessoa física (CPF) e arena com CNPJ alfanumérico, ambas com licença ativa do License Control fictício.
  ['Ana Costa','ana@demo.local','Quadra da Ana','quadra-da-ana','52998224725','21988776655','Rio de Janeiro','RJ',[['Quadra 1','Beach Tennis','Areia',false]],'','license'],
  ['Rafael Nunes','rafael@demo.local','Arena Nova Geração','arena-nova-geracao','12ABC34501DE35','41988112233','Curitiba','PR',[['Quadra 1','Futevôlei','Areia',true]],'','license'],
  ['Joana Prado','joana@demo.local','Society do Bairro','society-bairro','98765432000198','31977776666','Belo Horizonte','MG',[['Campo A','Futebol Society','Sintético',false]],'',  'disabled'],
 ];
 for(const [name,email,company,slug,document,phone,city,state,courts,,mode] of arenas){
  const response=await fetch(origin+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json',origin},body:JSON.stringify({name,email,company,slug,password:admin.password,profile:{document,phone,cep:'01310100',street:'Rua das Quadras',number:'100',complement:'',district:'Centro',city,state,courts:courts.map(([n,sport,floor,covered])=>({name:n,sport,floor,covered})),hourlyPrice:'120',hours:['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map((day,i)=>({day,start:i<5?'07:00':'08:00',end:i<5?'23:00':'20:00'}))}})});
  if(!response.ok)throw new Error(company+': '+(await response.json()).error);
  if(mode){const t=store.bySlug(slug);store.db.prepare('UPDATE accounts SET verified=1 WHERE id=?').run(t.owner_id);store.db.prepare('UPDATE tenants SET access_mode=? WHERE id=?').run(mode,t.id);store.audit('preview','set_access_'+mode,t.id);}
  // Licença fictícia, como se tivesse chegado do License Control.
  if(mode==='license')store.licenses.sync({tenant_id:'demo-'+slug,cnpj:document,...(document.length===11?{tipo_documento:'cpf'}:{}),empresa:document.length===11?name:company+' LTDA',nome_fantasia:company,produto:'Quadra Rápida',status:'active',validade:new Date(Date.now()+365*86400000).toISOString(),ativo:true,updated_at:new Date().toISOString()});
 }
}
console.log(`\nQuadra Rápida (pré-visualização, dados fictícios) em ${origin}\nBanco temporário: ${directory}\nAdministração: ${origin}/admin  ·  ${admin.email} / ${admin.password}\nCadastro: ${origin}/cadastro  (CEP de exemplo: 01310-100)\nLicenças (License Control fictício): POST ${origin}/api/internal/license-control/tenants/sync com Authorization: Bearer demo-license-token\n`);
// O administrador definido acima vale sempre: alterar nome, e-mail ou senha neste arquivo e reiniciar aplica a mudança.
const current=store.db.prepare("SELECT id FROM accounts WHERE kind='platform' AND tenant_id='' AND email=?").get(admin.email.trim().toLowerCase());
if(current){store.db.prepare('UPDATE accounts SET name=?,password=?,superadmin=1,verified=1,active=1 WHERE id=?').run(admin.name,hashPassword(password(admin.password)),current.id);store.db.prepare('DELETE FROM auth_sessions WHERE account_id=?').run(current.id);}
else store.initializeAdmin(admin);
// Página de reservas de exemplo sempre publicada, para testar o lado do jogador.
const showcase=store.bySlug('arena-beira-mar');if(showcase){const current=store.portal(showcase);if(!current.published)store.savePortal({id:showcase.owner_id},showcase,{...current,published:true,color:current.color==='#213d61'?'#0c1222':current.color});}
if(autoVerify){const pending=store.db.prepare('UPDATE accounts SET verified=1 WHERE verified=0').run().changes;if(pending)console.log(`[demonstração] ${pending} conta(s) pendente(s) confirmada(s).`);}
console.log(`Confirmação de e-mail: ${autoVerify?'desligada (somente nesta demonstração)':'exigida, link no console'}`);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
