const f=(key,label,type='text',extra={})=>({key,label,type,...extra});
const req=(key,label,type='text',extra={})=>f(key,label,type,{required:true,...extra});
const ref=(key,label,module,required=true)=>f(key,label,'ref',{ref:module,required});
const sel=(key,label,options)=>f(key,label,'select',{options});
const money=(key='value',label='Valor (R$)')=>req(key,label,'money');
const date=(key='date',label='Data')=>req(key,label,'date');
const notes=f('notes','Observações','textarea');
const active=sel('status','Situação',['Ativo','Inativo']);
const m=(key,title,group,fields,columns)=>({key,title,group,fields,columns:columns||fields.filter(x=>x.type!=='textarea'&&x.type!=='password').slice(0,6).map(x=>x.key)});
export const modules=[
 m('quadras','Quadras','Cadastros',[req('name','Nome'),sel('floor','Piso',['Areia','Sintético','Madeira','Concreto','Saibro']),sel('sport','Esporte principal',['Beach Tennis','Futebol Society','Futsal','Vôlei de Praia','Tênis','Pádel','Futevôlei','Outro']),sel('covered','Coberta',['Sim','Não']),f('position','Posição','number'),sel('online','Exibida na reserva online',['Sim','Não']),active,notes]),
 m('tarifas','Tarifas','Cadastros',[req('name','Nome da tarifa'),ref('courtId','Quadra','quadras'),money('value','Valor por hora (R$)'),sel('kind','Tipo',['Avulsa','Mensalista','Aula']),req('start','Horário inicial','time'),req('end','Horário final','time'),active,notes]),
 m('clientes','Clientes','Cadastros',[req('name','Nome / Razão social'),sel('kind','Tipo',['Pessoa física','Pessoa jurídica']),f('document','CPF / CNPJ'),f('email','E-mail','email'),f('phone','Celular','tel'),f('telephone','Telefone','tel'),f('birth','Nascimento','date'),f('zip','CEP'),f('address','Endereço'),f('number','Número'),f('district','Bairro'),f('city','Cidade'),f('state','Estado'),notes],['name','email','phone','city','state']),
 m('materiais','Materiais','Cadastros',[req('name','Nome'),money(),f('quantity','Quantidade','number'),active,notes]),
 m('socios','Sócios','Cadastros',[ref('customerId','Cliente','clientes'),req('name','Nome'),money('value','Mensalidade (R$)'),f('dueDay','Dia de vencimento','number'),active,notes]),
 m('cobrancas-socios','Cobranças Sócios','Cadastros',[ref('memberId','Sócio','socios'),req('name','Descrição'),money(),date('dueDate','Vencimento'),sel('status','Situação',['Pendente','Recebido','Cancelado']),notes]),
 m('agenda','Agenda / Locações','Agenda',[ref('courtId','Quadra','quadras'),ref('customerId','Cliente','clientes'),date(),req('start','Início','time'),req('end','Fim','time'),ref('tariffId','Tarifa','tarifas',false),money(),sel('kind','Tipo',['Avulsa','Mensalista','Aula','Evento','Reposição']),sel('status','Pagamento',['Pendente','Recebido','Cancelado']),notes],['date','start','end','courtId','customerId','value','kind','status']),
 m('cobrancas-agenda','Cobranças Agenda','Agenda',[ref('bookingId','Reserva','agenda'),req('name','Descrição'),money(),date('dueDate','Vencimento'),sel('status','Situação',['Pendente','Recebido','Cancelado']),notes]),
 m('escolinha','Gestão de Aulas','Aulas / Escolinha',[req('name','Nome da turma'),ref('teacherId','Professor','professores',false),ref('courtId','Quadra','quadras'),sel('sport','Esporte',['Beach Tennis','Futebol','Tênis','Futevôlei','Vôlei','Outro']),f('days','Dias da semana','multi',{options:['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo']}),req('start','Início','time'),req('end','Fim','time'),f('capacity','Vagas','number'),money('value','Mensalidade (R$)'),f('from','Aulas a partir de','date'),sel('blockCourt','Ocupa a quadra na agenda',['Sim','Não']),active,notes],['name','teacher','courtId','schedule','seats','value','status']),
 m('matriculas','Matrículas','Aulas / Escolinha',[ref('classId','Turma','escolinha'),ref('customerId','Aluno','clientes'),date('date','Início'),sel('billing','Mensalidade',['Mensal','Isento']),ref('planId','Plano','planos-aulas',false),f('value','Valor por mês (R$)','money'),f('dueDay','Dia do vencimento','number'),f('guardianName','Nome do responsável'),f('guardianPhone','Celular do responsável','tel'),f('guardianDocument','CPF do responsável'),active,notes],['customerId','classId','planId','value','dueDay','status']),
 m('categorias-produtos-lanchonete','Categorias de Produtos','Lanchonete',[req('name','Nome'),active,notes]),
 m('fornecedores-lanchonete','Fornecedores','Lanchonete',[req('name','Nome'),f('document','CPF / CNPJ'),f('email','E-mail','email'),f('phone','Telefone','tel'),notes]),
 m('produtos-lanchonete','Produtos','Lanchonete',[req('name','Nome do produto'),ref('categoryId','Categoria','categorias-produtos-lanchonete',false),ref('supplierId','Fornecedor','fornecedores-lanchonete',false),f('barcode','Código de barras'),money('cost','Custo (R$)'),money('value','Preço de venda (R$)'),f('stock','Estoque inicial','number'),f('minimum','Estoque mínimo','number'),active,notes],['name','categoryId','cost','value','stock','status']),
 m('estoque-lanchonete','Estoque','Lanchonete',[ref('productId','Produto','produtos-lanchonete'),sel('kind','Movimento',['Entrada','Saída']),req('quantity','Quantidade','number'),date(),notes]),
 m('mesas-lanchonete','Mesas / Comandas','Lanchonete',[req('name','Nome / Número'),sel('status','Situação',['Livre','Ocupada','Inativa']),notes]),
 m('pedidos-lanchonete','Pedidos','Lanchonete',[ref('tableId','Mesa / Comanda','mesas-lanchonete',false),ref('customerId','Cliente','clientes',false),date(),req('items','Produtos','items'),sel('status','Situação',['Aberto','Recebido','Cancelado']),notes],['date','tableId','customerId','value','status']),
 m('contas-bancarias','Contas Bancárias','Financeiro',[req('name','Nome'),f('bank','Banco'),f('agency','Agência'),f('account','Conta'),active,notes]),
 m('categorias-financeiro','Categorias Financeiro','Financeiro',[req('name','Nome'),sel('kind','Tipo',['Receita','Despesa']),active,notes]),
 m('contatos-financeiro','Contatos Financeiro','Financeiro',[req('name','Nome'),f('document','CPF / CNPJ'),f('email','E-mail','email'),f('phone','Telefone'),notes]),
 m('lancamentos','Lançamentos','Financeiro',[req('name','Descrição'),sel('kind','Tipo',['Receita','Despesa']),money(),date(),ref('accountId','Conta bancária','contas-bancarias',false),ref('categoryId','Categoria','categorias-financeiro',false),sel('status','Situação',['Pendente','Recebido','Cancelado']),notes],['date','name','kind','value','accountId','status']),
 m('cobrancas-avulso','Cobranças Avulso','Financeiro',[ref('customerId','Cliente','clientes'),req('name','Descrição'),money(),date('dueDate','Vencimento'),sel('status','Situação',['Pendente','Recebido','Cancelado']),notes]),
 m('usuarios','Usuários','Configuração',[req('name','Nome'),req('email','E-mail','email'),f('password','Senha (mínimo 10 caracteres)','password'),sel('role','Permissão',['Administrador','Atendente','Consulta'])],['name','email','role']),
 m('horarios','Horários','Configuração',[req('name','Descrição'),sel('day','Dia',['Todos os dias','Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo']),req('start','Abertura','time'),req('end','Fechamento','time'),active]),
 m('espacos-centro','Espaços','Configuração',[req('name','Nome'),f('capacity','Capacidade','number'),active,notes])
];
export const settings=[
 {key:'meus-dados',title:'Meus Dados',fields:[req('name','Nome do centro esportivo'),f('document','CPF / CNPJ'),f('email','E-mail','email'),f('phone','Telefone / WhatsApp'),f('zip','CEP'),f('address','Endereço'),f('number','Número'),f('complement','Complemento'),f('district','Bairro'),f('state','Estado (UF)','select',{options:['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'],emptyLabel:'Selecione a UF'}),f('city','Cidade')]},
 {key:'fidelidade',title:'Fidelidade e Indicação',fields:[sel('enabled','Programa de pontos',['Não','Sim']),f('perReal','Pontos por R$ 1 pago em reservas','number'),f('redeemPoints','Pontos para trocar','number'),f('redeemValue','Crédito na troca (R$)','money'),f('referralPoints','Pontos por indicação (amigo novo que paga a 1ª reserva)','number'),f('since','Contar reservas a partir de (vazio = todas)','date')]},
 {key:'reserva-online',title:'Reserva Online',fields:[sel('status','Reservas públicas',['Desativadas']),f('notice','Mensagem para clientes','textarea')]}
];

modules.push(
 m('bloqueios-quadras','Bloqueios de Quadras','Cadastros',[ref('primaryCourtId','Quadra Principal','quadras'),ref('secondaryCourtId','Quadra Secundária','quadras')],['primaryCourtId','secondaryCourtId']),
 m('professores','Professores','Aulas / Escolinha',[req('name','Nome'),f('phone','Celular / WhatsApp','tel'),f('email','E-mail','email'),f('document','CPF / CNPJ'),f('birth','Nascimento','date'),f('cref','CREF (registro profissional)'),f('startDate','Na arena desde','date'),active,notes],['name','phone','email','teacherClasses','status']),
 m('planos-aulas','Planos','Aulas / Escolinha',[req('name','Nome'),money('value','Mensalidade (R$)'),f('lessons','Aulas por semana','number'),active]),
 m('frequencias','Controle de Frequência','Aulas / Escolinha',[ref('registrationId','Aluno matriculado','matriculas'),date(),sel('status','Presença',['Presente','Falta','Justificada']),notes]),
 m('noticias-centro','Notícias','Configuração',[req('name','Título'),req('content','Conteúdo','textarea'),sel('status','Situação',['Rascunho'])]),
 m('notificacoes-app','Notificações','Configuração',[req('name','Título'),req('content','Mensagem','textarea'),sel('status','Situação',['Rascunho'])])
);
const sports=['Futebol de Campo','Futebol Society','Futsal','Futebol de Areia','Showbol','Tênis','Pádel','Voleibol','Handebol','Basquete','Squash','Bocha','Beach Tennis','Futevôlei','Sinuca (Snooker)','Videogame','Peteca de Areia','Outro','Natação','Patinação','Hóquei no Gelo','Curling','Vôlei de Praia','Cross training','Funcional','Pickleball','Paintball','Câmbio','Handebol de Areia'];
const court=modules.find(x=>x.key==='quadras');
// Turma: teacherId liga ao cadastro do professor; teacher guarda o nome (turmas antigas só têm o nome digitado).
const classDef=modules.find(x=>x.key==='escolinha');classDef.fields.push(f('teacher','Professor','json'),f('day','Dia','json'),f('times','Horários por dia','json'));
modules.find(x=>x.key==='matriculas').fields.push(f('billFrom','Cobrar a partir de','json'));
{const sport=classDef.fields.find(x=>x.key==='sport');sport.options=[...new Set([...sport.options.filter(x=>x!=='Outro'),...sports.filter(x=>x!=='Outro'),'Outro'])];}
const teacherName=v=>String(v||'').replace(/\s+/g,' ').trim().toLocaleLowerCase('pt-BR');
export const classTeacher=(row,teachers)=>teachers.find(x=>x.id===row?.teacherId)||(!row?.teacherId&&teacherName(row?.teacher)?teachers.find(x=>teacherName(x.name)===teacherName(row.teacher)):null)||null;
court.fields.find(x=>x.key==='sport').options=sports;
court.fields.push(f('sports','Esportes','multi',{options:sports}),sel('showNotes','Exibir campo de observação na reserva',['Não','Sim']),f('notesTitle','Título do campo de observação'),sel('notesRequired','Observação obrigatória',['Não','Sim']),f('onlineStartLimit','Limitar início das reservas online','checkbox'),f('fullDay','Permitir reserva por período integral','checkbox'),money('fullDayValue','Valor do período integral (R$)'),f('ignoreDailyLimit','Ignorar limite de horas por dia','checkbox'));
// Estrutura: capacidade e iluminação (taxa por hora a partir de um horário, somada ao preço da tarifa).
court.fields.push(f('capacity','Capacidade (jogadores)','number'),sel('lighting','Tem iluminação',['Não','Sim']),f('lightFrom','Luz acesa a partir de','time'),f('lightFee','Taxa de iluminação por hora (R$)','money'));
for(const key of ['covered','online','showNotes','notesRequired','lighting'])court.fields.find(x=>x.key===key).presentation='radio';
court.fields.find(x=>x.key==='status').presentation='radio';
const customer=modules.find(x=>x.key==='clientes');customer.fields.push(active);customer.fields.find(x=>x.key==='kind').presentation='radio';
for(const key of ['fornecedores-lanchonete','contatos-financeiro'])modules.find(x=>x.key===key).fields.push(active);
modules.find(x=>x.key==='lancamentos').fields.push(sel('categoryType','Tipo de despesa',['Variável','Fixa']));


modules.push(
 m('creditos','Créditos','Financeiro',[ref('customerId','Cliente','clientes'),date(),money(),sel('kind','Movimento',['Entrada','Uso']),notes]),
 m('planos-socios','Planos','Cadastros',[req('name','Nome do plano'),money('value','Mensalidade (R$)'),f('description','Descrição','textarea'),active]),
 m('mensalidades-aulas','Mensalidades','Aulas / Escolinha',[ref('registrationId','Aluno matriculado','matriculas'),req('name','Descrição'),money(),date('dueDate','Vencimento'),sel('status','Situação',['Pendente','Recebido','Cancelado']),notes]),
 m('cobrancas-aulas','Cobranças Extras','Aulas / Escolinha',[ref('registrationId','Aluno matriculado','matriculas'),req('name','Descrição'),money(),date('dueDate','Vencimento'),sel('status','Situação',['Pendente','Recebido','Cancelado']),notes]),
 m('contratos-aulas','Modelo de Contrato','Aulas / Escolinha',[req('name','Título'),req('content','Conteúdo do contrato','textarea',{max:40000}),active]),
 m('aulas','Aulas','Aulas / Escolinha',[ref('classId','Turma','escolinha'),date(),req('start','Horário inicial','time'),req('end','Horário final','time'),sel('status','Situação',['Prevista','Realizada','Cancelada']),notes])
);
modules.find(x=>x.key==='materiais').fields.push(sel('online','Exibido na Reserva Online',['Sim','Não']));
// Lanchonete: produtos com tamanhos/sabores e grupos de complementos (regras em catalog.mjs). Campos 'json' têm tela própria.
modules.push(m('grupos-complementos','Adicionais e Complementos','Lanchonete',[req('name','Nome do grupo'),sel('kind','Tipo',['Complementos','Sabores','Retiradas']),f('min','Mínimo de escolhas','number'),f('max','Máximo de escolhas','number'),sel('repeat','Pode repetir o item',['Não','Sim']),sel('pricing','Preço de vários sabores',['maior','media']),f('items','Itens','json'),active,notes],['name','kind','min','max','status']));
modules.find(x=>x.key==='produtos-lanchonete').fields.push(sel('kind','Tipo de produto',['Simples','Tamanhos','Montável']),f('description','Descrição','textarea'),sel('stockControl','Controlar estoque',['Sim','Não']),f('variants','Tamanhos','json'),f('groups','Adicionais e complementos','json'),f('hiddenItems','Itens que não valem para o produto','json'),sel('sector','Setor de preparo',['Nenhum','Cozinha','Bar']));
modules.find(x=>x.key==='pedidos-lanchonete').fields.push(sel('orderType','Tipo de venda',['Balcão','Comanda','Mesa','Viagem']),f('comanda','Comanda (número ou nome)'),f('person','Nome da pessoa'),f('serviceFee','Taxa de serviço (R$)','money'),f('discount','Desconto (R$)','money'),f('surcharge','Acréscimo (R$)','money'),f('surchargeReason','Motivo do acréscimo'),f('payment','Forma de pagamento','select',{options:['Dinheiro','Pix','Cartão de débito','Cartão de crédito'],emptyLabel:'Não informada'}));
// Materiais alugados junto da reserva (pela página do jogador): [{materialId,name,quantity,unitValue}].
modules.find(x=>x.key==='agenda').fields.push(f('materials','Materiais alugados','rentals'));
// Desconto do "Disponível agora" ({percent}) gravado na reserva online; não aparece no formulário.
modules.find(x=>x.key==='agenda').fields.push(f('promo','Desconto','json'));
// Bloqueios de horário: manutenção, evento ou torneio. Quadra vazia = todas as quadras. "Até" vazio = só um dia.
modules.push(m('bloqueios-agenda','Bloqueios de Horário','Agenda',[ref('courtId','Quadra (vazio = todas)','quadras',false),req('name','Descrição'),sel('kind','Motivo',['Manutenção','Evento','Torneio','Outro']),date('date','De'),f('until','Até (opcional)','date'),req('start','Início','time'),req('end','Fim','time'),notes],['date','until','start','end','courtId','kind','name']));

// Cupons de desconto (página de reservas) e pacotes de crédito (vendidos no balcão).
modules.push(m('cupons','Cupons de Desconto','Promoções',[req('code','Código'),sel('kind','Tipo de desconto',['Percentual','Valor fixo']),req('amount','Desconto (% ou R$)','number'),f('minValue','Valor mínimo da reserva (R$)','money'),f('validFrom','Válido de','date'),f('validUntil','Válido até','date'),f('maxUses','Limite de usos (0 = sem limite)','number'),sel('perPlayer','Uso por jogador',['Uma vez','Sem limite']),ref('courtId','Só para a quadra (vazio = todas)','quadras',false),active,notes],['code','kind','amount','validUntil','maxUses','status']));
modules.push(m('pacotes','Pacotes de Crédito','Promoções',[req('name','Nome do pacote'),money('value','Preço (R$)'),money('credit','Crédito que o cliente recebe (R$)'),active,notes],['name','value','credit','status']));
modules.find(x=>x.key==='agenda').fields.push(f('coupon','Cupom','json'));
modules.find(x=>x.key==='cobrancas-avulso').fields.push(f('packageId','Pacote','ref',{ref:'pacotes',required:false}),f('packageCredit','Crédito do pacote','json'));
modules.find(x=>x.key==='clientes').fields.push(f('referredBy','Indicado por','json'),f('refCode','Código de indicação','json'));
modules.find(x=>x.key==='creditos').fields.push(f('points','Pontos trocados','json'));

modules.find(x=>x.key==='tarifas').fields.push(f('days','Dias da semana','multi',{options:['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo']}),sel('duration','Duração',['Todas','30 minutos','1 hora','1h30','2 horas']),sel('modality','Modalidade',['Avulsa','Mensalista','Aula']));

for(const key of ['agenda','cobrancas-agenda','cobrancas-avulso','cobrancas-socios','mensalidades-aulas','cobrancas-aulas','pedidos-lanchonete'])modules.find(x=>x.key===key).fields.find(x=>x.key==='status').options.push('Estornado');

modules.find(x=>x.key==='professores').fields.splice(-2,0,f('sports','Esportes que ensina','multi',{options:sports}));

// Horários da turma. day/start/end vêm das turmas antigas (um dia só); times guarda o horário dos dias que fogem do padrão.
export const WEEK_DAYS=['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'];
export const weekdayOf=date=>WEEK_DAYS[(new Date(date+'T12:00:00Z').getUTCDay()+6)%7];
export const classDays=c=>c?.days?.length?WEEK_DAYS.filter(x=>c.days.includes(x)):typeof c?.day==='string'&&c.day?[c.day]:[];
export const classSlots=c=>classDays(c).map(day=>({day,start:c.times?.[day]?.start||c.start,end:c.times?.[day]?.end||c.end}));
export function classSchedule(c){const groups=[];for(const s of classSlots(c)){const g=groups.find(x=>x.start===s.start&&x.end===s.end);if(g)g.days.push(s.day);else groups.push({...s,days:[s.day]});}return groups.map(g=>`${g.days.map(x=>g.days.length>1?x.slice(0,3):x).join(', ')} · ${g.start} às ${g.end}`).join(' | ');}
// Aulas de um dia: turmas ativas com aula nesse dia da semana. lessons = registros de "aulas" (realizada, cancelada).
export function lessonsOn({classes,lessons,date}){
 const day=weekdayOf(date);
 return classes.filter(c=>c.status!=='Inativo'&&!(c.from&&date<c.from)).flatMap(c=>{const slot=classSlots(c).find(s=>s.day===day);if(!slot)return [];const row=lessons.find(x=>x.classId===c.id&&x.date===date);
  return [{classId:c.id,name:c.name,courtId:c.courtId,teacher:c.teacher||'',start:slot.start,end:slot.end,occupies:c.blockCourt!=='Não',cancelled:row?.status==='Cancelada',lesson:row||null}];}).sort((a,b)=>a.start.localeCompare(b.start));
}
// Mensalidade do aluno: valor combinado na matrícula, senão o do plano, senão o da turma.
export const enrollmentValue=(reg,{turma,plan}={})=>reg?.billing==='Isento'?0:Number(reg?.value)||Number(plan?.value)||Number(turma?.value)||0;

export const moduleMap=Object.fromEntries(modules.map(x=>[x.key,x]));
export function openingHours(records,date){
 const days=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
 const day=days[new Date(date+'T12:00:00Z').getUTCDay()];
 const row=records.find(x=>x.day===day)||records.find(x=>x.day==='Todos os dias');
 return row?{start:row.start,end:row.end,closed:row.status==='Inativo'}:{start:'07:00',end:'23:00',closed:false};
}

export function summarizeReport(rows){
 const groups=new Map();
 for(const row of rows){const status=row.status||'Ativo';const group=groups.get(status)||{status,count:0,value:0};group.count++;group.value=Math.round((group.value+Number(row.value||0))*100)/100;groups.set(status,group);}
 return [...groups.values()].sort((a,b)=>a.status.localeCompare(b.status,'pt-BR'));
}

// Taxa de iluminação em centavos para um horário (minutos desde 00:00): só a parte depois do horário em que a luz acende.
export function lightingCents(court,start,end){
 if(court?.lighting!=='Sim'||!(Number(court.lightFee)>0)||!/^\d{2}:\d{2}$/.test(court.lightFrom||''))return 0;
 const from=Number(court.lightFrom.slice(0,2))*60+Number(court.lightFrom.slice(3)),lit=Math.max(0,end-Math.max(start,from));
 return Math.round(Number(court.lightFee)*100*lit/60);
}
