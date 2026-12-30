# Quadra Rápida — instruções para o Claude

Leia este arquivo ao começar qualquer conversa sobre este projeto. Depois leia `continuidade/SESSOES_CLAUDE_CODE.md`, que registra tudo o que foi pedido e feito nas conversas com o Claude Code (outubro de 2026). Os documentos mais antigos de `continuidade/` e `CONTINUIDADE_COMPLETA.md` vêm da fase Codex: servem de contexto, mas quando divergirem vale o que está aqui e no código.

## O que é

**Quadra Rápida** é um SaaS para arenas esportivas (beach tennis, futevôlei, pádel, society…). O nome antigo do projeto era "Quadrinha" (pasta e repositório continuam `quadrinha`). Três áreas separadas:

| Área | Caminho | Quem usa |
| --- | --- | --- |
| Plataforma | `/admin` | dono da plataforma (superadministrador) |
| Conta do dono e gestão da arena | `/conta` e `/app/{arena}` | dono da arena e sua equipe |
| Página de reservas | `/reservar/{arena}` | jogador (cliente final) |

Repositório oficial: **https://github.com/lmdsistemasLLM/Quadra-Rapida** (branch `main`). O repositório antigo `lmdsistemas-lmd/quadrinha` ficou só como histórico da fase Codex.

O projeto nasceu reconstruindo as funções do Quadra Fácil (sistema.quadrafacil.com.br), com autorização do proprietário. **Desde 17/10/2026 o visual deixou de copiar a referência**: o dono pediu identidade própria e inovadora. Não volte ao visual do Quadra Fácil. As funções observadas lá continuam como referência de comportamento.

## Quem é o usuário e como trabalhar com ele

- Fala português (pt-BR). Responda em português, de forma direta.
- É o dono da plataforma (LMD Sistemas). Não é programador: descreve problemas com prints da tela.
- Quer funções **prontas para uso**, não protótipos. Quando pergunta "isso e aquilo não são a mesma coisa?", espera uma explicação curta e a simplificação feita.
- Delega escolhas técnicas ("escolha o melhor"): decida, justifique em uma frase e siga.
- Costuma mandar listas de 7 a 15 problemas de uma vez. Trate cada item, verifique no navegador e reporte item por item.
- Antes de dizer que algo está pronto: `npm run check`, `npm test` e `npm run review:arena` (ou `verify:ui`) passando, e conferência visual em desktop e celular (375 px, sem rolagem horizontal).
- Só faça commit quando ele pedir ("pode commitar"). Push só com pedido explícito.

## Tecnologia

- Node.js 24 (ESM, HTTP nativo), SQLite via `node:sqlite`, frontend em JavaScript/CSS puros, sem framework. Única dependência de produção: Nodemailer.
- Banco: SQLite com **um arquivo por arena** + banco mestre + banco financeiro da plataforma. Escolhido para ~50 arenas e ~1000 jogadores; Postgres só se um dia houver várias instâncias.
- No Windows o PowerShell bloqueia `npm.ps1`: use `node` direto ou `npm.cmd`.

## Comandos

```
npm ci
npm run check          # sintaxe de todos os arquivos
npm test               # 171 testes (node --test tests/*.test.mjs)
npm run demo:start     # demonstração em http://127.0.0.1:3100 (fica no ar sem terminal aberto)
npm run demo:status | demo:stop
npm run review:arena   # revisão Playwright da gestão e da página de reservas (42 verificações)
npm run verify:ui      # revisão Playwright do /admin e do portal
npm run platform:admin # cria o superadministrador (terminal interativo; só na 1ª instalação)
npm start              # plataforma real (usa data/)
```

Na VPS Windows o sistema roda pelo **Painel do Servidor** (`Painel do Servidor.cmd` + `scripts/*.ps1`), no mesmo padrão do License Control, do PIGO e do LMD Cobrança: clone do GitHub em `C:\Projetos\Quadra-Rapida`, Caddy compartilhado em `C:\Projetos\caddy`, tarefa `QuadraRapida-Backend`, backup com `scripts/backup-banco.mjs`. Guia em `docs/painel-servidor.md`. Ao mudar esses scripts, mantenha-os parecidos com os do License Control.

Os scripts Playwright precisam de `QF_PLAYWRIGHT_MODULE` apontando para o `playwright-core` instalado. Nesta máquina: `C:/Users/MEAT HOUSE/AppData/Roaming/npm/node_modules/@playwright/cli/node_modules/playwright-core/index.mjs`. Usam o Edge instalado (`QF_BROWSER_CHANNEL=chrome` para o Chrome).

A demonstração guarda os dados em `%TEMP%\quadra-rapida-preview` e mantém o que o dono cadastrou entre reinícios. Depois de mudar código do servidor, reinicie com `node scripts/demo-control.mjs stop` e `start`. Login da administração da demo: impresso no console (`admin@demo.local`, senha de demonstração do script). A arena que o dono usa para testar na demo se chama `arenalmd`.

## Regras que não podem ser quebradas

- **Nunca** use `data/` nem credenciais reais para testes. Testes e revisões criam banco temporário (`mkdtemp`) com dados fictícios.
- Não apague nem substitua `data/`, arquivos WAL/SHM, chave local (`platform.key`) ou credenciais para "resolver" inicialização.
- Não exponha segredos em chat, Git, logs, prints ou frontend. `.env` e `data/` estão no `.gitignore`.
- **Acesso das arenas vem só do License Control** (decisão do dono em 08/12/2026): a arena abre enquanto houver licença `ativo: true` para o CPF/CNPJ dela (aceita CPF, CNPJ numérico e CNPJ alfanumérico; regras em `document.mjs`) (`license-control.mjs`, `LICENCA.md`). A venda de planos pelo Quadra Rápida foi desligada; as tabelas antigas `plans` e `subscription_charges` ficaram só como histórico. Não reintroduza planos, checkout de assinatura nem liberação manual em produção.
- Reservas pagam a conta Mercado Pago da própria arena. Credenciais são por recebedor, sem fallback global entre empresas.
- Pagamento só é confirmado consultando a API do Mercado Pago (valor, moeda, recebedor, referência, ambiente), nunca pelo retorno do checkout.
- Confirmação de e-mail é obrigatória em produção. Só a demo (`PLATFORM_MODE=test`) pode desligá-la.
- Preserve: conflito de horários, bloqueio entre quadras, recorrência atômica, estoque, idempotência de cobranças/webhooks e segregação de empresas.
- Superadministrador da plataforma e administrador da arena são papéis diferentes; não há impersonação.
- Modos de acesso (`tenants.access_mode`): `license` (padrão, segue a licença), `disabled` (bloqueio manual, vence a licença) e `manual` (liberação só na demonstração, `PLATFORM_MODE=test`). Arena nova exige CPF ou CNPJ válido e único. Documento sempre normalizado com `normalizarDocumento` (sem pontuação, maiúsculas, mantém letras); nunca use `replace(/\D/g,'')` em CPF/CNPJ.
- Não faça cobranças, envios de e-mail/WhatsApp reais nem publicação sem autorização explícita.

## Identidade visual (design system)

- Tokens em `public/platform.css` (plataforma, conta, portal) e `public/arena.css` (gestão da arena, camada carregada por último sobre `style.css`/`reference.css`).
- Cores: grafite `#0c1222` (ink), índigo `#4b3bff` (brand), volt `#cbf23d` (destaque), fundo `#f3f4ef`. Fontes locais: Bricolage Grotesque (títulos) e Manrope (texto) em `public/assets`. Ícones Phosphor Light locais (`phosphor-light.css`); a gestão ainda usa Font Awesome em parte.
- Marca: `public/brand-mark.svg` + "Quadra *Rápida*". Menu lateral escuro com padrão de quadra.
- Ao mudar CSS/JS públicos, suba a versão `?v=AAAA.MM.DDx` em `public/index.html` (arena.css) e `public/platform.html` (platform.css e platform-ui.js). **Não** ponha versão no `src="/app.js"`: um teste confere essa tag exata.

## Mapa do código

- `platform.mjs`: rotas das três áreas, cadastro em etapas, sincronização do License Control, portal do jogador, motor por arena (`engine(t)`), preenchimento inicial de Meus Dados.
- `license-control.mjs`: endpoint de sincronização do License Control (token, idempotência, fora de ordem) e consulta da licença por CPF/CNPJ (`tipo_documento`).
- `document.mjs`: CPF/CNPJ (inclusive alfanumérico): normalizar, validar, formatar e máscara. Compartilhado com o navegador em `/document.mjs`.
- `platform-store.mjs`: contas, empresas (com CPF/CNPJ), sessões, regra de acesso, portal, perfil do jogador (`customer_profiles`).
- `server.mjs`: motor de uma arena (registros, validações, agenda, tarifas, materiais, configurações).
- `modules.mjs`: definição dos cadastros (campos, tipos) e das configurações (`meus-dados`, `reserva-online`).
- `public-booking.mjs`: disponibilidade, reservas do jogador, aluguel de materiais, perfil.
- `onboarding.mjs`: cadastro em 5 etapas e semeadura da arena. `geo.mjs` + `geo/`: municípios oficiais do IBGE.
- `cash.mjs`: caixa da arena (abertura, sangria, suprimento, fechamento, recebimentos do balcão e do PDV). `booking-payments.mjs`: receber reserva no balcão (parcial, troco, crédito do cliente) e cancelar com devolução, crédito ou retenção. `features.mjs`: módulos que o superadministrador liga/desliga por arena em `/admin` (fora do License Control; arena sem registro = tudo ligado). `public/cash-view.mjs`: telas do caixa e painel da reserva.
- Aulas: `school.mjs` (turma ocupa a quadra sem virar reserva, chamada, aula cancelada, mensalidade automática; rotas `/api/school/*`) + `public/school-view.mjs`. Horários da turma sempre por `classSlots`/`lessonsOn` de `modules.mjs`, nunca pelo campo antigo `day`.
- `weather.mjs`: previsão do tempo (Open-Meteo) com cache. Lista de espera e divisão do valor ficam em `public-booking.mjs` (tabelas `waitlist`, `booking_splits`, `split_shares`; partes pagas em `cotas-reserva`).
- `bi-data.mjs` (compartilhado em `/bi-data.mjs`) + `public/results-view.mjs`: Resultados e Indicadores (financeiro dia/semana/mês, planilha CSV, PDF pela impressão, ocupação por dia × hora, horários ociosos, ticket médio, recorrentes).
- Lanchonete: `catalog.mjs` (produto, grupos Complementos/Sabores/Retiradas, preço da linha; compartilhado em `/catalog.mjs`), `public/catalog-view.mjs`, `public/pdv-view.mjs`. Importação em `product-import.mjs` (monta produtos a partir das linhas no navegador e grava no servidor, compartilhado em `/product-import.mjs`) + `public/product-import-view.mjs` + `public/xlsx-read.mjs` (lê `.xlsx` sem biblioteca; modelo em `public/modelo-produtos.xlsx`). Exportação dos produtos cadastrados em `productSheet` (`GET /api/products/sheet`); na volta, `overwrite` troca preços e dados diferentes (casa pelo `id`, em branco não muda, nada é apagado, estoque não muda) e devolve `changes` com antes e depois. Gerador de mesas: `planTables` em `catalog.mjs` + `public/tables-view.mjs` (`POST /api/pdv/tables`); comanda não tem cadastro. Planilha do estoque: `stock-sheet.mjs` (compartilhado em `/stock-sheet.mjs`), `xlsx-write.mjs` (gera `.xlsx`) e `public/stock-view.mjs`; muda o saldo sempre por movimento em `estoque-lanchonete`. Produto guarda em `hiddenItems` os itens do grupo que não usa: leia o grupo sempre por `productGroup`.
- Promoções: cupons (`cupons`, regra em `couponProblem` no `server.mjs`, aplicado só em reserva com tarifa; uso = pedido distinto não cancelado), pacotes (`pacotes` vendidos como cobrança avulsa com `packageId`; crédito liberado no `syncLedger` quando recebida) e fidelidade (`loyalty.mjs`: pontos calculados das reservas pagas + indicação; trocas gravadas em `creditos.points`; configuração em Configurações › `fidelidade`).
- Impressão: `printing.mjs` (fila, robôs pareados, impressora por destino; tabelas `print_*` no banco mestre), `print-doc.mjs` (documento da via, layout 58/80 mm, ESC/POS; compartilhado em `/print-doc.mjs`), `zip.mjs` (zip do download), `agent/windows/` (robô em PowerShell: `Instalar.cmd`, `instalar.ps1`, `agente.ps1`), `public/print-view.mjs` (Configuração › Impressão, personalização do cupom em `/api/printing/receipt`, envio ao robô, navegador e RawBT no Android). Rotas do robô: `/api/print-agent/{pair,hello,jobs}` e `/downloads/robo-impressao-windows.zip`. Vias de preparo saem de `onOrderItems` (setor do produto).
- Tutorial (botão de interrogação): textos por página em `public/help-content.mjs` (chaves `rota`, `rota/tela` ou `rota?aba`) e painel de texto em `public/help-view.mjs`. O botão abre primeiro o tutorial visual (`public/help-tour.mjs`), que destaca na tela o alvo de cada passo; alvos em `public/help-targets.mjs`, na mesma ordem dos passos. **Página ou aba nova, ou botão renomeado: atualize o texto e o alvo**; um teste acusa página do menu sem tutorial e passo sem alvo.
- Domínio próprio: `custom-domain.mjs` (tabela `tenant_domains` no banco mestre, conferência do DNS, HTTPS sob demanda no Caddy, visita pelo `Host`) + `public/domain-view.mjs` (Configuração › Domínio próprio). Módulo `dominio-proprio` é `optIn` em `features.mjs`: começa desligado e só vale para a página de reservas. Links ao jogador saem de `store.domains.pageUrl`. Destino do CNAME em `CUSTOM_DOMAIN_TARGET` (vazio = indisponível).
- Avaliações: `reviews.mjs` (tabela `reviews` no banco mestre, uma por jogador e arena; só avalia quem jogou, `played()` em `public-booking.mjs`; o dono responde e pede revisão; só o superadministrador oculta em `/admin` › Avaliações).
- Central de notificações: tabela `notifications` no banco mestre (`account_id=''` = equipe da arena; preenchido = jogador). Eventos de reserva saem do motor por `onBookingEvent` (pago/cancelado) e viram aviso em `platform.mjs` (`tellPlayer`, `staffAlert`); e-mail ao jogador quando o SMTP estiver configurado. Sino no portal e na gestão (página `#notificacoes`).
- Agenda: `bloqueios-agenda` (manutenção/evento), visão semanal, remarcar (`/api/agenda/{id}/reschedule`). Quadra: capacidade e iluminação (`lightingCents` em `modules.mjs`).
- `payments.mjs`: Mercado Pago Checkout Pro, webhooks, conciliação. `integrations.mjs`: SMTP e WhatsApp Meta.
- `public/app.js`, `reference-ui.mjs` (menu e títulos), `tenant-view.mjs`, `dashboard-view.mjs`, `finance-view.mjs`: gestão da arena.
- `public/platform-ui.js`: landing, login, cadastro, conta, administração e portal do jogador.
- `tests/`: testes automatizados (`arena-review.test.mjs` cobre as correções de outubro). `scripts/`: demo, revisões Playwright, operação.

## Pendências conhecidas

Veja a seção "O que ainda falta" em `continuidade/SESSOES_CLAUDE_CODE.md` e a fila maior em `continuidade/PENDENCIAS.md` (SMTP real, domínio/HTTPS, Mercado Pago da plataforma e das arenas, WhatsApp Meta, produção com backup).
