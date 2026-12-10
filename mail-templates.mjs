// E-mails da plataforma com a identidade do Quadra Rápida: versão HTML (botão, marca) e versão
// em texto puro para leitores que não mostram HTML. Estilos inline e tabelas, que é o que os
// programas de e-mail (Gmail, Outlook, celular) entendem.
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const INK='#04254f',BRAND='#034996',VOLT='#4fb3ff',BG='#f2f5f9',MUTED='#5b6475';
const FONT="'Inter','Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function renderMail({preheader='',title,greeting='',paragraphs=[],button,note='',footer=''}){
 const html=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${BG};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;color:${BG};">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};"><tr><td align="center" style="padding:32px 16px;">
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
  <tr><td style="background:${BRAND};border-radius:16px 16px 0 0;padding:22px 32px;font-family:${FONT};font-size:20px;font-weight:800;color:#ffffff;letter-spacing:-0.2px;">
   <span style="vertical-align:middle;">Quadra <i style="color:#9fd6ff;">Rápida</i></span>
  </td></tr>
  <tr><td style="background:#ffffff;border-radius:0 0 16px 16px;padding:32px;font-family:${FONT};color:${INK};">
   <h1 style="margin:0 0 18px;font-size:24px;line-height:1.25;font-weight:800;color:${INK};">${esc(title)}</h1>
   ${greeting?`<p style="margin:0 0 14px;font-size:16px;line-height:1.6;">${esc(greeting)}</p>`:''}
   ${paragraphs.map(p=>`<p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:${INK};">${esc(p)}</p>`).join('')}
   ${button?`<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0;"><tr><td style="border-radius:999px;background:${BRAND};"><a href="${esc(button.url)}" target="_blank" style="display:inline-block;padding:15px 30px;font-family:${FONT};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">${esc(button.label)}</a></td></tr></table>`:''}
   ${note?`<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:${MUTED};">${esc(note)}</p>`:''}
   ${button?`<p style="margin:22px 0 0;padding-top:18px;border-top:1px solid #e6e8e1;font-size:13px;line-height:1.6;color:${MUTED};">Se o botão não funcionar, copie e cole este endereço no navegador:<br><a href="${esc(button.url)}" style="color:${BRAND};word-break:break-all;">${esc(button.url)}</a></p>`:''}
  </td></tr>
  <tr><td style="padding:20px 32px;font-family:${FONT};font-size:12px;line-height:1.6;color:${MUTED};text-align:center;">${esc(footer||'Você recebeu este e-mail porque este endereço foi usado no Quadra Rápida. Se não foi você, pode ignorar esta mensagem.')}</td></tr>
 </table>
</td></tr></table></body></html>`;
 const text=[greeting,...paragraphs,button?`${button.label}: ${button.url}`:'',note,'—','Quadra Rápida',footer||'Se não foi você, pode ignorar esta mensagem.'].filter(Boolean).join('\n\n');
 return {html,text};
}

const firstName=name=>String(name||'').trim().split(/\s+/)[0]||'';
// Pessoa: só o primeiro nome. Empresa (LTDA, ME, EPP...): o nome inteiro, para não virar "Olá, Vila!".
const COMPANY=/\b(LTDA|LTDA\.|ME|EPP|EIRELI|S\/?A|MEI)\b\.?$/i;
const greet=name=>{const full=String(name||'').trim().replace(/\s+/g,' ');if(!full)return 'Olá!';return `Olá, ${COMPANY.test(full)?full:firstName(full)}!`;};

// Mensagens de acesso (confirmar e-mail, nova senha, convite de equipe).
export function accessMail({purpose,name,link,entry,arena='',company=''}){
 if(purpose==='verify'&&arena)return {subject:`Confirme seu e-mail para reservar na ${arena}`,...renderMail({preheader:`Confirme seu e-mail e reserve seus horários na ${arena}.`,title:'Confirme seu e-mail',greeting:greet(name),paragraphs:[`Seu cadastro na página de reservas da ${arena} está quase pronto. Confirme seu e-mail para escolher seus horários e acompanhar suas reservas.`],button:{label:'Confirmar meu e-mail',url:link},note:`O link vale por 24 horas. Depois de confirmar, é só entrar em ${entry}.`})};
 if(purpose==='verify')return {subject:'Confirme seu e-mail · Quadra Rápida',...renderMail({preheader:'Falta só um passo para ativar sua arena no Quadra Rápida.',title:'Confirme seu e-mail',greeting:greet(name),paragraphs:['Que bom ter você no Quadra Rápida! Falta só um passo para ativar seu acesso: confirme que este e-mail é seu.','Depois disso, é só entrar para organizar a agenda das quadras e começar a receber reservas.'],button:{label:'Confirmar meu e-mail',url:link},note:`O link vale por 24 horas. Depois de confirmar, entre em ${entry} com seu e-mail e senha.`})};
 if(purpose==='invite')return {subject:`Você foi convidado${company?' para a '+company:''} · Quadra Rápida`,...renderMail({preheader:'Crie sua senha para acessar a gestão da arena.',title:company?`Convite para a ${company}`:'Você recebeu um convite',greeting:greet(name),paragraphs:[`Você foi adicionado à equipe${company?' da '+company:''} no Quadra Rápida. Crie sua senha para acessar a agenda, os clientes e as reservas.`],button:{label:'Criar minha senha',url:link},note:`O link vale por 1 hora. Se ele expirar, use "Esqueci minha senha" em ${entry}.`})};
 return {subject:'Crie uma nova senha · Quadra Rápida',...renderMail({preheader:'Use o botão para criar uma nova senha.',title:'Crie uma nova senha',greeting:greet(name),paragraphs:[`Recebemos um pedido para trocar a senha da sua conta${arena?' na página de reservas da '+arena:' no Quadra Rápida'}.`],button:{label:'Criar nova senha',url:link},note:'O link vale por 1 hora e só pode ser usado uma vez. Sua senha atual continua valendo até você criar a nova.',footer:'Se você não pediu a troca de senha, ignore este e-mail: nada muda na sua conta.'})};
}

export function memberAddedMail({name,company,link}){
 return {subject:`Acesso liberado à ${company} · Quadra Rápida`,...renderMail({preheader:`Agora você faz parte da equipe da ${company}.`,title:`Você agora faz parte da ${company}`,greeting:greet(name),paragraphs:[`Seu acesso à gestão da ${company} foi liberado no Quadra Rápida. Entre com o e-mail e a senha que você já usa.`],button:{label:'Abrir minhas arenas',url:link}})};
}

// Aviso interno para a LMD: alguém cadastrou uma arena e quer usar o Quadra Rápida.
export function newLeadMail({arena,owner,email,phone='',city='',document='',link}){
 const details=[`Arena: ${arena}`,`Responsável: ${owner}`,`E-mail: ${email}`,phone&&`Celular/WhatsApp: ${phone}`,city&&`Cidade: ${city}`,document&&`CPF/CNPJ: ${document}`].filter(Boolean);
 return {subject:`Novo cadastro: ${arena} · Quadra Rápida`,...renderMail({preheader:`${owner} cadastrou a ${arena} e aguarda contato.`,title:'Nova arena quer usar o Quadra Rápida',greeting:'Olá, equipe LMD!',paragraphs:[`${owner} cadastrou a ${arena} e já confirmou o e-mail. A arena fica aguardando a licença no License Control.`,...details],button:{label:'Abrir no painel',url:link},note:'Enquanto a licença não sai, o cliente pode ver a demonstração por 7 dias.',footer:'Aviso automático do Quadra Rápida para a equipe comercial.'})};
}
