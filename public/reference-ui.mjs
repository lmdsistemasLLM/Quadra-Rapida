// Static navigation and reference labels. New finance routes implement the requested Mercado Pago flow.
export const navigation=[
  {
    "label": "Dashboard",
    "route": "dashboard",
    "icon": "fa fa-tachometer"
  },
  {
    "label": "Agenda",
    "route": "home-agenda",
    "icon": "fa fa-calendar"
  },
  {
    "label": "Cadastros",
    "route": "javascript:void(0)",
    "icon": "fa fa-book",
    "children": [
      {
        "label": "Quadras",
        "route": "quadras",
        "icon": ""
      },
      {
        "label": "Tarifas",
        "route": "tarifas",
        "icon": ""
      },
      {
        "label": "Clientes",
        "route": "clientes",
        "icon": ""
      },
      {
        "label": "Materiais",
        "route": "materiais",
        "icon": ""
      },
      {
        "label": "Enviar SMS",
        "route": "enviar-sms",
        "icon": ""
      },
      {
        "label": "Sócios",
        "route": "socios",
        "icon": "",
        "children": [
          {
            "label": "Cobranças Sócios",
            "route": "cobrancas-socios",
            "icon": ""
          }
        ]
      },
      {
        "label": "Agenda/Locações",
        "route": "agenda",
        "icon": "",
        "children": [
          {
            "label": "Cobranças Agenda",
            "route": "cobrancas-agenda",
            "icon": ""
          },
          {
            "label": "Bloqueios de Horário",
            "route": "bloqueios-agenda",
            "icon": ""
          }
        ]
      }
    ]
  },
  {
    "label": "Aulas / Escolinha",
    "route": "javascript:void(0)",
    "icon": "fa fa-child",
    "children": [
      {
        "label": "Gestão de Aulas",
        "route": "escolinha",
        "icon": ""
      }
    ]
  },
  {
    "label": "Lanchonete",
    "route": "javascript:void(0)",
    "icon": "fa fa-cutlery",
    "children": [
      {
        "label": "Cadastros",
        "route": "javascript:void(0)",
        "icon": "",
        "children": [
          {
            "label": "Categorias de Produtos",
            "route": "categorias-produtos-lanchonete",
            "icon": ""
          },
          {
            "label": "Fornecedores",
            "route": "fornecedores-lanchonete",
            "icon": ""
          },
          {
            "label": "Produtos",
            "route": "produtos-lanchonete",
            "icon": ""
          },
          {
            "label": "Adicionais e Complementos",
            "route": "grupos-complementos",
            "icon": ""
          },
          {
            "label": "Estoque",
            "route": "estoque-lanchonete",
            "icon": ""
          },
          {
            "label": "Mesas / Comandas",
            "route": "mesas-lanchonete",
            "icon": ""
          }
        ]
      },
      {
        "label": "Pedidos",
        "route": "pedidos-lanchonete",
        "icon": ""
      }
    ]
  },
  {
    "label": "Financeiro",
    "route": "javascript:void(0)",
    "icon": "fa fa-usd",
    "children": [
      {
        "label": "Caixa",
        "route": "caixa",
        "icon": ""
      },
      {
        "label": "Fluxo de Caixa",
        "route": "fluxo-de-caixa",
        "icon": ""
      },
      {
        "label": "Configurações Financeiras",
        "route": "financeiro-config",
        "icon": ""
      },
      {
        "label": "Pagamentos Online",
        "route": "pagamentos",
        "icon": ""
      },
      {
        "label": "Transações Financeiras",
        "route": "javascript:void(0)",
        "icon": "",
        "children": [
          {
            "label": "Contas Bancárias",
            "route": "contas-bancarias",
            "icon": ""
          },
          {
            "label": "Categorias Financeiro",
            "route": "categorias-financeiro",
            "icon": ""
          },
          {
            "label": "Contatos Financeiro",
            "route": "contatos-financeiro",
            "icon": ""
          },
          {
            "label": "Lançamentos",
            "route": "lancamentos",
            "icon": ""
          }
        ]
      },
      {
        "label": "Cobranças Avulso",
        "route": "cobrancas-avulso",
        "icon": ""
      },
      {
        "label": "Resumo de Cobranças",
        "route": "resumo-cobrancas",
        "icon": ""
      },
      {
        "label": "Movimentações Financeiras",
        "route": "movimentacoes-financeiras",
        "icon": ""
      },
      {
        "label": "Indique e Ganhe",
        "route": "indique-e-ganhe",
        "icon": ""
      }
    ]
  },
  {
    "label": "Promoções",
    "route": "javascript:void(0)",
    "icon": "fa fa-tags",
    "children": [
      {
        "label": "Cupons de Desconto",
        "route": "cupons",
        "icon": ""
      },
      {
        "label": "Pacotes de Crédito",
        "route": "pacotes",
        "icon": ""
      },
      {
        "label": "Fidelidade e Indicação",
        "route": "fidelidade",
        "icon": ""
      }
    ]
  },
  {
    "label": "Relatórios",
    "route": "javascript:void(0)",
    "icon": "fa fa-bar-chart",
    "children": [
      {
        "label": "Resultados e Indicadores",
        "route": "resultados",
        "icon": ""
      },
      {
        "label": "Gerar Relatório",
        "route": "relatorios",
        "icon": ""
      },
      {
        "label": "Arquivos Gerados",
        "route": "arquivos-gerados",
        "icon": ""
      }
    ]
  },
  {
    "label": "Configuração",
    "route": "javascript:void(0)",
    "icon": "fa fa-cog",
    "children": [
      {
        "label": "Meus Dados",
        "route": "meus-dados",
        "icon": ""
      },
      {
        "label": "Usuários",
        "route": "usuarios",
        "icon": ""
      },
      {
        "label": "Horários",
        "route": "horarios",
        "icon": ""
      },
      {
        "label": "Reserva Online",
        "route": "reserva-online",
        "icon": ""
      },
      {
        "label": "Domínio próprio",
        "route": "dominio-proprio",
        "icon": ""
      },
      {
        "label": "Avaliações",
        "route": "avaliacoes",
        "icon": ""
      },
      {
        "label": "Impressão",
        "route": "impressao",
        "icon": ""
      },
      {
        "label": "Configurações de Pagamento",
        "route": "financeiro-config",
        "icon": ""
      },
      {
        "label": "Configuração de Nota fiscal",
        "route": "configuracao-nota-fiscal",
        "icon": ""
      },
      {
        "label": "Integrações",
        "route": "javascript:void(0)",
        "icon": "",
        "children": [
          {
            "label": "Integração WhatsApp",
            "route": "integracao-whatsapp",
            "icon": ""
          }
        ]
      },
      {
        "label": "Notificações",
        "route": "notificacoes",
        "icon": ""
      }
    ]
  },
  {
    "label": "Sair",
    "route": "sair",
    "icon": "fa fa-sign-out"
  }
];
export const pageProfiles={
  "quadras": {
    "title": "Lista de Quadras",
    "description": "Gerencie e visualize todas as quadras cadastradas.",
    "actions": [
      {
        "label": "Bloqueios",
        "icon": "fas fa-lock",
        "route": "quadras/bloqueios",
        "primary": false
      },
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "quadras/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "quadras/listar",
        "primary": true
      }
    ],
    "createTitle": "Cadastro de Quadras",
    "createActions": [
      {
        "label": "Bloqueios",
        "icon": "fas fa-lock",
        "route": "quadras/bloqueios",
        "primary": false
      },
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "quadras/cadastrar",
        "primary": true
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "quadras/listar",
        "primary": false
      }
    ],
    "icon": "fas fa-th-large"
  },
  "clientes": {
    "title": "Lista de Clientes",
    "description": "Gerencie seus clientes e informações de contato.",
    "actions": [
      {
        "label": "Importação",
        "icon": "fas fa-file-import",
        "route": "clientes/importacao",
        "primary": false
      },
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "clientes/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "clientes/listar",
        "primary": true
      }
    ],
    "createTitle": "Cadastro de Clientes",
    "createActions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "clientes/cadastrar",
        "primary": true
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "clientes/listar",
        "primary": false
      }
    ],
    "icon": "fas fa-users"
  },
  "materiais": {
    "title": "Lista de Materiais",
    "description": "",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "materiais/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "materiais/listar",
        "primary": true
      }
    ],
    "createTitle": "Cadastro de Material",
    "createActions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "materiais/cadastrar",
        "primary": true
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "materiais/listar",
        "primary": false
      }
    ],
    "icon": "fas fa-box"
  },
  "tarifas": {
    "title": "Lista de Tarifas",
    "description": "",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "tarifas/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "tarifas/listar",
        "primary": true
      }
    ],
    "createTitle": "Cadastro de Tarifas",
    "createActions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "tarifas/cadastrar",
        "primary": true
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "tarifas/listar",
        "primary": false
      }
    ],
    "icon": "fas fa-tags"
  },
  "socios": {
    "title": "Sócios",
    "description": "",
    "actions": [],
    "icon": "fas fa-id-badge"
  },
  "cobrancas-socios": {
    "title": "Cobranças de sócios",
    "description": "Mensalidades dos sócios: receba, veja quem está atrasado e imprima o recibo.",
    "actions": [
      {
        "label": "Histórico",
        "icon": "fas fa-history",
        "route": "cobrancas-socios/visualizar-historico",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "cobrancas-socios/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-hand-holding-usd"
  },
  "agenda": {
    "title": "Agenda de Horários",
    "description": "Visualize e gerencie suas reservas e horários.",
    "actions": [],
    "icon": "fas fa-calendar-days"
  },
  "home-agenda": {
    "title": "Quadras a Visualizar: 1 2 3 4 5 6 7 8 9 10",
    "description": "",
    "actions": [],
    "icon": "fas fa-calendar-days"
  },
  "bloqueios-agenda": {
    "title": "Bloqueios de Horário",
    "description": "Manutenção, eventos e torneios: o horário some da agenda e da página de reservas.",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "bloqueios-agenda/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "bloqueios-agenda/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-ban"
  },
  "cobrancas-agenda": {
    "title": "Cobranças Agenda",
    "description": "Gerencie cobranças e acompanhe pagamentos.",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "cobrancas-agenda/cadastrar",
        "primary": false
      },
      {
        "label": "Histórico",
        "icon": "fas fa-history",
        "route": "cobrancas-agenda/visualizar-historico",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "cobrancas-agenda/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-file-invoice-dollar"
  },
  "escolinha": {
    "title": "Gestão de Aulas",
    "description": "Gerencie a escolinha e seus alunos.",
    "actions": [],
    "icon": "fas fa-graduation-cap"
  },
  "categorias-produtos-lanchonete": {
    "title": "Categorias de Produtos",
    "description": "",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "categorias-produtos-lanchonete/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "categorias-produtos-lanchonete/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-folder-open"
  },
  "fornecedores-lanchonete": {
    "title": "Fornecedores",
    "description": "",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "fornecedores-lanchonete/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "fornecedores-lanchonete/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-truck"
  },
  "grupos-complementos": {
    "title": "Adicionais e Complementos",
    "description": "Cadastre uma vez aqui e marque nos produtos. Mudou o preço aqui, muda em todos.",
    "actions": [
      {"label": "Cadastrar","icon": "fas fa-plus-circle","route": "grupos-complementos/cadastrar","primary": false},
      {"label": "Listar","icon": "fas fa-list","route": "grupos-complementos/listar","primary": true}
    ],
    "createTitle": "Grupo de Adicionais",
    "createActions": [
      {"label": "Listar","icon": "fas fa-list","route": "grupos-complementos/listar","primary": false}
    ],
    "icon": "fas fa-layer-group"
  },
  "produtos-lanchonete": {
    "title": "Produtos",
    "description": "",
    "actions": [
      {
        "label": "Exportar / Importar planilha",
        "icon": "fas fa-file-import",
        "route": "produtos-lanchonete/importacao",
        "primary": false
      },
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "produtos-lanchonete/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "produtos-lanchonete/listar",
        "primary": true
      }
    ],
    "createTitle": "Cadastro de Produto",
    "createActions": [
      {
        "label": "Importação",
        "icon": "fas fa-file-import",
        "route": "produtos-lanchonete/importacao",
        "primary": false
      },
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "produtos-lanchonete/cadastrar",
        "primary": true
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "produtos-lanchonete/listar",
        "primary": false
      }
    ],
    "icon": "fas fa-burger"
  },
  "estoque-lanchonete": {
    "title": "Estoque",
    "description": "",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "estoque-lanchonete/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "estoque-lanchonete/listar",
        "primary": true
      },
      {
        "label": "Exportar / Importar planilha",
        "icon": "fas fa-file-arrow-down",
        "route": "estoque-lanchonete/planilha",
        "primary": false
      }
    ],
    "icon": "fas fa-boxes-stacked"
  },
  "mesas-lanchonete": {
    "title": "Lista de Mesas / Comandas",
    "description": "",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "mesas-lanchonete/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "mesas-lanchonete/listar",
        "primary": true
      },
      {
        "label": "Gerar várias",
        "icon": "fas fa-layer-group",
        "route": "mesas-lanchonete/gerar",
        "primary": false
      }
    ],
    "icon": "fas fa-chair"
  },
  "pedidos-lanchonete": {
    "title": "Lista de Pedidos",
    "description": "",
    "actions": [
      {
        "label": "Abrir PDV",
        "icon": "fas fa-cash-register",
        "route": "pedidos-lanchonete/pdv",
        "primary": false
      },
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "pedidos-lanchonete/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "pedidos-lanchonete/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-receipt"
  },
  "fluxo-de-caixa": {
    "title": "Fluxo de Caixa",
    "description": "",
    "actions": [],
    "icon": "fas fa-money-bill-transfer"
  },
  "contas-bancarias": {
    "title": "Contas Bancárias",
    "description": "",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "contas-bancarias/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "contas-bancarias/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-building-columns"
  },
  "categorias-financeiro": {
    "title": "Categorias",
    "description": "",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "categorias-financeiro/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "categorias-financeiro/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-folder-tree"
  },
  "contatos-financeiro": {
    "title": "Contatos",
    "description": "",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "contatos-financeiro/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "contatos-financeiro/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-address-book"
  },
  "lancamentos": {
    "title": "Lançamentos",
    "description": "",
    "actions": [],
    "icon": "fas fa-book"
  },
  "cobrancas-avulso": {
    "title": "Cobranças Avulso",
    "description": "Gerencie cobranças e acompanhe pagamentos.",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "cobrancas-avulso/cadastrar",
        "primary": false
      },
      {
        "label": "Histórico",
        "icon": "fas fa-history",
        "route": "cobrancas-avulso/visualizar-historico",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "cobrancas-avulso/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-file-invoice-dollar"
  },
  "resumo-cobrancas": {
    "title": "Resumo de Cobranças",
    "description": "",
    "actions": [],
    "icon": "fas fa-coins"
  },
  "movimentacoes-financeiras": {
    "title": "Movimentações Financeiras",
    "description": "",
    "actions": [],
    "icon": "fas fa-right-left"
  },
  "cupons": {
    "title": "Cupons de Desconto",
    "description": "Códigos que o jogador digita na página de reservas para ganhar desconto.",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "cupons/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "cupons/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-tags"
  },
  "pacotes": {
    "title": "Pacotes de Crédito",
    "description": "Venda crédito antecipado com bônus (ex.: pague R$ 500 e ganhe R$ 550). O crédito é liberado quando a cobrança é recebida.",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "pacotes/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "pacotes/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-box-open"
  },
  "fidelidade": {
    "title": "Fidelidade e Indicação",
    "description": "Pontos por reserva paga e por amigo indicado, trocados por crédito na arena.",
    "actions": [],
    "icon": "fas fa-star"
  },
  "impressao": {
    "title": "Impressão",
    "description": "Robô de impressão, impressora de cada destino (balcão, cozinha, bar) e últimas vias impressas.",
    "actions": [],
    "icon": "fas fa-print"
  },
  "dominio-proprio": {
    "title": "Domínio próprio",
    "description": "Sua página de reservas com o endereço da sua arena.",
    "actions": [],
    "icon": "fas fa-globe"
  },
  "avaliacoes": {
    "title": "Avaliações",
    "description": "O que os jogadores dizem da arena na página de reservas. Responda e acompanhe a nota.",
    "actions": [],
    "icon": "fas fa-star"
  },
  "notificacoes": {
    "title": "Notificações",
    "description": "Central de avisos da arena.",
    "actions": [],
    "icon": "fas fa-bell"
  },
  "resultados": {
    "title": "Resultados e Indicadores",
    "description": "Financeiro por dia, semana ou mês, ocupação, horários ociosos, ticket médio e clientes recorrentes.",
    "actions": [],
    "icon": "fas fa-chart-pie"
  },
  "relatorios": {
    "title": "Gerar Relatorios",
    "description": "Visualize relatórios e indicadores.",
    "actions": [],
    "icon": "fas fa-chart-bar"
  },
  "arquivos-gerados": {
    "title": "Arquivos Gerados",
    "description": "",
    "actions": [
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "arquivos-gerados/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-file-arrow-down"
  },
  "usuarios": {
    "title": "Lista de Usuários",
    "description": "",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "usuarios/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "usuarios/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-users"
  },
  "horarios": {
    "title": "Horários",
    "description": "",
    "actions": [],
    "icon": "fas fa-clock"
  },
  "meus-dados": {
    "title": "Meus Dados",
    "description": "Dados do estabelecimento.",
    "actions": [],
    "icon": "fas fa-id-card"
  },
  "preferencias": {
    "title": "Preferências",
    "description": "Como a agenda e os relatórios se comportam.",
    "actions": [],
    "icon": "fas fa-sliders"
  },
  "reserva-online": {
    "title": "Reserva Online",
    "description": "",
    "actions": [],
    "icon": "fas fa-globe"
  },
  "espacos-centro": {
    "title": "Espaços do Centro",
    "description": "",
    "actions": [
      {
        "label": "Cadastrar",
        "icon": "fas fa-plus-circle",
        "route": "espacos-centro/cadastrar",
        "primary": false
      },
      {
        "label": "Listar",
        "icon": "fas fa-list",
        "route": "espacos-centro/listar",
        "primary": true
      }
    ],
    "icon": "fas fa-map-location-dot"
  },
  "financeiro-config": {
    "title": "Configurações Financeiras",
    "description": "Configure sua conta financeira e os recebimentos online.",
    "icon": "fas fa-wallet",
    "actions": []
  },
  "pagamentos": {
    "title": "Pagamentos Online",
    "description": "Acompanhe cartão e Pix, confirmações, taxas e estornos.",
    "icon": "fas fa-credit-card",
    "actions": []
  },
  "mercadopago": {
    "title": "Configurações Financeiras",
    "description": "Configure sua conta financeira e os recebimentos online.",
    "icon": "fas fa-wallet",
    "actions": []
  }
};
