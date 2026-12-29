// Módulos da arena que o administrador da plataforma liga e desliga no /admin (independe do License Control).
// Desligar esconde o menu e bloqueia a função no servidor; os dados ficam guardados e voltam ao religar.
// Compartilhado com o navegador em /features.mjs.
export const FEATURES=[
 {key:'agenda',label:'Agenda e cadastros',description:'Quadras, tarifas, clientes. Sempre ligado.',icon:'calendar-blank',locked:true},
 {key:'reserva-online',label:'Reserva online',description:'Página de reservas para o jogador',icon:'globe',
  routes:['reserva-online','reserva-online-config','reembolsos','avaliacoes'],api:[/^\/api\/portal(\/|$)/]},
 {key:'dominio-proprio',label:'Domínio próprio',description:'Página de reservas no endereço da arena. Começa desligado.',icon:'globe-simple',optIn:true,routes:['dominio-proprio'],api:[/^\/api\/domain(\/|$)/]},
 {key:'pagamentos-online',label:'Pagamentos online',description:'Mercado Pago e PixPDV na reserva e nas cobranças',icon:'qr-code',
  routes:['pagamentos','financeiro-config','mercadopago'],api:[/^\/api\/(payments|finance|refunds)(\/|$)/,/^\/api\/integrations\/(mercadopago|pixpdv)(\/|$)/]},
 {key:'caixa',label:'Caixa',description:'Abertura, fechamento, sangria e recebimento no balcão',icon:'cash-register',routes:['caixa'],api:[/^\/api\/cash(\/|$)/]},
 {key:'lanchonete',label:'Lanchonete e PDV',description:'Produtos, comandas, mesas e PDV',icon:'fork-knife',group:'Lanchonete',
  records:['categorias-produtos-lanchonete','fornecedores-lanchonete','produtos-lanchonete','grupos-complementos','estoque-lanchonete','mesas-lanchonete','pedidos-lanchonete'],api:[/^\/api\/(pdv|products)(\/|$)/,/^\/api\/photos\/produtos-lanchonete(\/|$)/]},
 {key:'aulas',label:'Aulas / Escolinha',description:'Turmas, alunos e mensalidades',icon:'graduation-cap',group:'Aulas / Escolinha',
  records:['escolinha','matriculas','professores','planos-aulas','frequencias','mensalidades-aulas','cobrancas-aulas','contratos-aulas','aulas'],api:[/^\/api\/school(\/|$)/]},
 {key:'socios',label:'Sócios',description:'Sócios e cobranças mensais',icon:'users-three',routes:['socios','cobrancas-socios','planos-socios'],records:['socios','cobrancas-socios','planos-socios'],api:[/^\/api\/memberships(\/|$)/]},
 {key:'financeiro',label:'Financeiro completo',description:'Lançamentos, contas bancárias, cobranças avulsas',icon:'chart-line-up',
  routes:['fluxo-de-caixa','resumo-cobrancas','movimentacoes-financeiras','lancamentos','contas-bancarias','categorias-financeiro','contatos-financeiro','cobrancas-avulso','transacoes-financeiras'],records:['lancamentos','contas-bancarias','categorias-financeiro','contatos-financeiro','cobrancas-avulso']},
 {key:'promocoes',label:'Promoções',description:'Cupons, pacotes de crédito, pontos e indicação',icon:'ticket',group:'Promoções',routes:['cupons','pacotes','fidelidade'],records:['cupons','pacotes'],api:[/^\/api\/loyalty(\/|$)/]},
 {key:'relatorios',label:'Relatórios',description:'Relatórios em planilha',icon:'file-text',group:'Relatórios',routes:['resultados','relatorios','arquivos-gerados'],api:[/^\/api\/reports(\/|$)/]},
 {key:'importar-clientes',label:'Importar clientes',description:'Trazer clientes de outros sistemas',icon:'identification-card',api:[/^\/api\/customers\/import$/]},
];
export const featureMap=Object.fromEntries(FEATURES.map(x=>[x.key,x]));

// Guarda só o que foge do padrão: os desligados e, nos módulos optIn (vendidos à parte), os ligados.
export function normalizeFeatures(input={}){
 const out={};for(const f of FEATURES){if(f.optIn){if(input[f.key]===true)out[f.key]=true;}else if(!f.locked&&input[f.key]===false)out[f.key]=false;}return out;
}
export const featureOn=(flags,key)=>featureMap[key]?.optIn?flags?.[key]===true:!flags||flags[key]!==false;

// Qual módulo desligado bloqueia esta chamada da gestão (null = liberada). Leituras de cadastros continuam abertas.
export function blockedFeature(flags,path,method='GET'){
 for(const f of FEATURES){if(featureOn(flags,f.key))continue;
  if((f.api||[]).some(re=>re.test(path)))return f;
  const record=path.match(/^\/api\/records\/([a-z-]+)/)?.[1];if(record&&method!=='GET'&&(f.records||[]).includes(record))return f;}
 return null;
}

// Rotas da gestão (hash) escondidas no menu quando o módulo está desligado.
export function hiddenRoute(flags,route){
 for(const f of FEATURES){if(featureOn(flags,f.key))continue;if((f.routes||[]).includes(route)||(f.records||[]).includes(route))return f;}
 return null;
}
export const hiddenGroup=(flags,label)=>FEATURES.find(f=>f.group===label&&!featureOn(flags,f.key))||null;
