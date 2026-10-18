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
const server=await createPlatform({dataDirectory:directory,mode:'test',secureCookies:false,requireEmailVerification:!autoVerify,
 smtpFactory:()=>({verify:async()=>true,sendMail:async message=>{mails.push(message);console.log(`[e-mail fictício] para ${message.to}: ${message.subject}\n${message.text}\n`);return {messageId:'preview'};}}),
 fetchImpl:async()=>{throw new Error('Pré-visualização sem chamadas ao Mercado Pago.');},
 cepLookup:async cep=>cep==='01310100'?{found:true,street:'Avenida Paulista',district:'Bela Vista',city:'São Paulo',state:'SP'}:{found:false}});
await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
const {store}=server.platform,origin='http://127.0.0.1:'+port;
if(!store.db.prepare('SELECT id FROM accounts WHERE superadmin=1').get()){
 store.initializeAdmin(admin);
 store.integrations.save('platform','smtp',{host:'smtp.demo.local',port:587,user:'demo',password:'smtp-ficticio',from:'nao-responda@demo.local'});
 const plans=[['start',12,8,true],['premium',12,12,true],['web',12,6,false]];
 for(const [id,period,courts,published] of plans){const p=store.plans(false).find(x=>x.id===id);store.savePlan({id:'preview'},{name:p.name,amountCents:p.amount_cents,periodMonths:period,courtLimit:courts,description:'Agenda, reservas online, financeiro e página própria da arena. (demonstração)',published},id);}
 const arenas=[
  ['Mariana Souza','mariana@demo.local','Arena Beira-Mar','arena-beira-mar','52998224725','11988887777','São Paulo','SP',[['Quadra 1','Beach Tennis','Areia',true],['Quadra 2','Beach Tennis','Areia',false],['Quadra 3','Futevôlei','Areia',false]],'premium','manual'],
  ['Carlos Lima','carlos@demo.local','Clube Pádel Sul','padel-sul','11222333000181','51999990000','Porto Alegre','RS',[['Pádel 1','Pádel','Sintético',true],['Pádel 2','Pádel','Sintético',true]],'start',null],
  ['Joana Prado','joana@demo.local','Society do Bairro','society-bairro','39053344705','31977776666','Belo Horizonte','MG',[['Campo A','Futebol Society','Sintético',false]],'',  'disabled'],
 ];
 for(const [name,email,company,slug,document,phone,city,state,courts,planId,mode] of arenas){
  const response=await fetch(origin+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json',origin},body:JSON.stringify({name,email,company,slug,password:admin.password,profile:{document,phone,cep:'01310100',street:'Rua das Quadras',number:'100',complement:'',district:'Centro',city,state,courts:courts.map(([n,sport,floor,covered])=>({name:n,sport,floor,covered})),hourlyPrice:'120',hours:['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'].map((day,i)=>({day,start:i<5?'07:00':'08:00',end:i<5?'23:00':'20:00'})),planId}})});
  if(!response.ok)throw new Error(company+': '+(await response.json()).error);
  if(mode){const t=store.bySlug(slug);store.db.prepare('UPDATE accounts SET verified=1 WHERE id=?').run(t.owner_id);store.db.prepare('UPDATE tenants SET access_mode=? WHERE id=?').run(mode,t.id);store.audit('preview','set_access_'+mode,t.id);}
 }
}
console.log(`\nQuadra Rápida (pré-visualização, dados fictícios) em ${origin}\nBanco temporário: ${directory}\nAdministração: ${origin}/admin  ·  ${admin.email} / ${admin.password}\nCadastro: ${origin}/cadastro  (CEP de exemplo: 01310-100)\n`);
// O administrador definido acima vale sempre: alterar nome, e-mail ou senha neste arquivo e reiniciar aplica a mudança.
const current=store.db.prepare("SELECT id FROM accounts WHERE kind='platform' AND tenant_id='' AND email=?").get(admin.email.trim().toLowerCase());
if(current){store.db.prepare('UPDATE accounts SET name=?,password=?,superadmin=1,verified=1,active=1 WHERE id=?').run(admin.name,hashPassword(password(admin.password)),current.id);store.db.prepare('DELETE FROM auth_sessions WHERE account_id=?').run(current.id);}
else store.initializeAdmin(admin);
// Página de reservas de exemplo sempre publicada, para testar o lado do jogador.
const showcase=store.bySlug('arena-beira-mar');if(showcase){const current=store.portal(showcase);if(!current.published)store.savePortal({id:showcase.owner_id},showcase,{...current,published:true,color:current.color==='#213d61'?'#0c1222':current.color});}
if(autoVerify){const pending=store.db.prepare('UPDATE accounts SET verified=1 WHERE verified=0').run().changes;if(pending)console.log(`[demonstração] ${pending} conta(s) pendente(s) confirmada(s).`);}
console.log(`Confirmação de e-mail: ${autoVerify?'desligada (somente nesta demonstração)':'exigida, link no console'}`);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
