// Pré-visualização local com dados FICTÍCIOS, em banco temporário separado (nunca usa data/).
// Uso: npm run preview:demo  → http://127.0.0.1:3100  (e-mails ficam só no console, nenhum envio real)
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlatform} from '../platform.mjs';

const port=Number(process.env.PREVIEW_PORT||3100),directory=process.env.PREVIEW_DATA_DIR||await mkdtemp(join(tmpdir(),'quadra-rapida-preview-'));
const admin={name:'Admin Demonstração',email:'admin@demo.local',password:'Demo-Quadra-Rapida-2026'};
const mails=[];
const server=await createPlatform({dataDirectory:directory,mode:'test',secureCookies:false,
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
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
