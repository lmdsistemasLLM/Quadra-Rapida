# Conversas com o Claude Code — o que foi pedido, decidido e feito

Registro para continuar o projeto em outra conversa. Período: 17/10/2026 a 08/12/2026. Ordem cronológica. Os commits citados estão no `main`.

## 1. Migração do Codex para o Claude Code (17/10)

- O projeto chegou como pacote ZIP exportado do Codex (`historico/quadrinha-main.bundle`, documentos em `continuidade/`). O Git foi restaurado a partir do bundle, com base no commit `b086505`.
- Testes travavam no Windows (pasta temporária apagada antes de fechar o SQLite → EBUSY; conexões keep-alive presas). Corrigido em `aa9df28`.
- **Banco**: o dono pediu "o melhor" para ~50 arenas e ~1000 jogadores com pouca simultaneidade. Decisão: manter SQLite, um arquivo por arena. Postgres só se houver várias instâncias do servidor.

## 2. Marca e identidade própria (17–18/10)

- Nome escolhido: **Quadra Rápida** (já existe um concorrente chamado quadrinha.com.br).
- O dono pediu identidade própria e inovadora, pesquisando concorrentes (Playtomic, ArenaAi, Partiu Play, Arena Manager), sem copiar ninguém. Resultado: grafite `#0c1222`, índigo `#4b3bff`, volt `#cbf23d`, fundo `#f3f4ef`, Bricolage Grotesque + Manrope locais, marca com raio sobre quadra (`public/brand-mark.svg`), menu lateral escuro com padrão de quadra.
- `55a7adc`: landing, login, **cadastro do dono em 5 etapas** (conta, CPF/CNPJ, endereço da página, CEP, quadras, horários, preço por hora e plano), validação no servidor antes de criar a conta, arena já semeada com quadras, horários, tarifas e página de reservas não publicada. Nova administração com menu lateral (visão geral, arenas, planos, pagamentos, integrações, atividade).
- `f7e1e9d`: a gestão da arena (`/app/{arena}`) recebeu a mesma identidade pela camada `public/arena.css`, sem mudar ids nem comportamento.
- `7238481`, `e9b8aec`: botões e superfícies redesenhados, página do jogador com faixa de dias, horários por período e barra de reserva; o dono pode **solicitar um plano sem pagamento online** e o administrador confirma o pagamento recebido por fora (auditado, uma vez só).
- `66f5377`: personalização da página de reservas (cores, logo, capa, recado, regras, WhatsApp/Instagram), reserva de vários horários de uma vez (tudo ou nada), **política de cancelamento e reembolso** por arena, cidades validadas pela lista oficial do IBGE, CEP via ViaCEP com BrasilAPI de reserva, agenda de 1 a 31 dias.
- `de9a14f`, `8df1a4f`: a demo pode dispensar confirmação de e-mail (só em `PLATFORM_MODE=test`); a demo roda por um supervisor fora do terminal do app (`Iniciar-demonstracao.cmd`, `demo-control.mjs start|stop|status`), porque o terminal do app derrubava o processo ao fechar.

## 3. Primeira rodada de correções do dono (22/10) — `e7e4438`

Pedidos do dono (com prints) e o que foi feito:

1. *"Não vejo necessidade da página /conta quando o dono faz login"* → dono com **uma** arena liberada entra direto em `/app/{arena}`. Com várias arenas ou plano pendente, continua em `/conta`. `/conta` segue acessível pelo menu do perfil.
2. *Cores das legendas da agenda fugindo do design* → legendas viraram chips com pontos nas cores do sistema (Pago verde, Parcial âmbar, Não pago vermelho…).
3. *Tirar "quadras a visualizar" e "página"* → removidos; a agenda mostra todas as quadras ativas.
4. *Ativo/inativo, lixeira e lápis antigos* → interruptor verde e ícones de linha (Phosphor) no estilo do site.
5. *Esportes escolhidos não aparecem no cadastro da quadra* → o seletor mostra "Futevôlei, Vôlei de Praia".
6. *Duas tarifas avulsas no mesmo dia/horário* → o servidor recusa tarifa que se sobrepõe (mesma quadra, tipo, modalidade, dias e duração em comum, horários cruzando). Tarifas antigas duplicadas só são barradas quando editadas.
7. *Jogador sem cadastro completo* → celular obrigatório, CPF, nascimento e endereço opcionais; card "Meu cadastro" para editar; os dados vão para o cliente da arena (tabela `customer_profiles`).
8. *Problema com a observação na barra de reserva* → a observação ganhou linha própria, rótulo e dica.
9. *Problema com cadastro de sócio* e 10. *Fluxo de aulas não volta ao terminar um cadastro* → a causa era precisar de um cadastro relacionado (cliente, turma) e perder o formulário ao sair para criá-lo. Agora há o botão **"+ Novo"** ao lado de cada seleção: cria o registro e **volta ao formulário de origem com ele já selecionado** (funciona também no diálogo da agenda).
11. *Dados do cadastro inicial não aparecem em Meus Dados* → Meus Dados virou "dados do estabelecimento", preenchido com o que o dono informou no cadastro em etapas.
12. *Preferências e Meus Dados iguais* → separados (depois Preferências foi removida, ver seção 4).
13. *Definições de pagamento com botão de página de reservas* → "Configurações de Pagamento" abre direto a configuração financeira (Mercado Pago).
14. *Horários 12:30–13:30 com tarifa de 1 h* → para durações de 60/120 min, o portal mostra só horas cheias.

Também: largura corrigida nos filtros de clientes e nos filtros de data do financeiro no celular.

## 4. Segunda rodada de correções (22–23/10) — `a70930f`

1. *Máscara do telefone e do ano da data de nascimento com problema* → máscaras de celular `(32) 98885-8711`, CPF e CEP; nascimento limitado de 1900 até hoje.
2. *"Cabeçalho acompanha a página" não funcionava* → com a opção ligada, a grade da agenda rola dentro da tela e os nomes das quadras ficam fixos no topo.
3. *Filtros de clientes tortos* → grade alinhada (Nome, Listar, E-mail, Celular, Telefone, Cidade, UF); telefones formatados nas listas.
4. *Material não aparece na página de reserva para alugar* → **aluguel de materiais** implementado: materiais ativos, com valor e "Exibido na Reserva Online = Sim" aparecem na barra de reserva com botões +/−. O valor é somado à reserva (cobrado uma vez, no primeiro horário escolhido), o preço fica gravado na reserva e o **estoque vale por horário** (soma o que já está alugado em reservas que se sobrepõem; quantidade 0 = sem limite). Campo `materials` na agenda.
5. *Meus Dados aceita cidade/UF errada* → UF virou lista; a cidade é conferida na lista do IBGE no navegador e no servidor, com o nome oficial corrigido ("muriae" → "Muriaé"); CEP preenche o endereço; CPF/CNPJ, telefone e CEP formatados. O mesmo vale para o endereço do jogador.
6. *Tirar o menu Aplicativo* → removido (com Notícias, Espaços e Notificações do app).
7. *Duração em Preferências e em Reserva Online são a mesma coisa?* → eram diferentes (uma só valia para a agenda interna). Ficou só a de **Reserva Online**, que agora vale também para nova reserva criada clicando na agenda. Preferências foi removida.

Rodou `npm run check`, 60/60 testes e a revisão Playwright.

## 5. Envio ao GitHub (08/12)

- Repositório novo do dono: **https://github.com/lmdsistemasLLM/Quadra-Rapida** (remoto `quadra-rapida`, que passa a ser o oficial). O antigo `lmdsistemas-lmd/quadrinha` (remoto `origin`) tem um commit a mais, só com a pasta `exportacoes/` do Codex, que não foi trazido.
- `CLAUDE.md` reescrito com o estado atual; este arquivo criado; `scripts/review-arena.mjs` (`npm run review:arena`) guarda a revisão Playwright das correções acima (19 verificações).

## 6. Caixa, pagamento no balcão e módulos (11/12)

Pedido: "hoje só paga online e nada off", controle de caixa e módulos que o administrador controla fora do License Control. Telas de proposta aprovadas pelo dono (`/mnt/project-files/quadra-rapida/telas/caixa/`).

- **Caixa** (Financeiro › Caixa): um caixa por arena, cada movimento registra quem fez. Abertura com troco, suprimento, sangria (com motivo), fechamento com valor contado, diferença em dinheiro e troco que fica. Histórico de caixas e impressão.
- **Reserva no balcão**: clicar na reserva abre o painel com valor, pago e falta; recebe dinheiro (com troco), Pix, débito, crédito ou crédito do cliente, inclusive em partes. Com o módulo Caixa ligado, receber exige caixa aberto (o painel oferece abrir).
- **Cancelar**: esta reserva ou também as próximas semanas; devolver (sai do caixa), virar crédito do cliente ou reter, com percentual sugerido pela política de cancelamento. A parte paga online vira pedido em Reserva Online › Reembolsos a fazer.
- **PDV da lanchonete** passa a lançar no caixa (exige caixa aberto).
- **Módulos** no `/admin` (gaveta da arena): Reserva online, Pagamentos online, Caixa, Lanchonete, Aulas, Sócios, Financeiro, Relatórios, Importar clientes; padrão para arenas novas. Módulo desligado some do menu e a API responde 403.
- Verificação: 106 testes, `review:arena` 22/22. `verify:ui` 51/54, as mesmas 3 falhas da `main` neste ambiente.

## 7. Página de reservas compacta e PDV com comandas por pessoa (11/12)

- Página do jogador: dias e horários menores, setinha "Ver horários" em cada quadra, setas para passar os dias (até o limite da arena), horários com cantos retos.
- PDV: quantidade digitada no item; comanda por número ou nome da pessoa; vários pedidos na mesma mesa (um por pessoa, campo `person`); "Pagar parte" (`POST /api/pedidos-lanchonete/:id/pagar-parte`, cria um pedido Recebido com os itens escolhidos e divide taxa, desconto e acréscimo na proporção, tudo numa transação); acréscimo em R$ ou % com motivo (`surcharge`, `surchargeReason`).
- Várias pessoas na mesma comanda/mesa: botão "Pessoa" no PDV escolhe de quem são os próximos itens (cada linha guarda `person`); em "Pagar parte", "Tudo de: João" seleciona os itens da pessoa. Taxa, desconto e acréscimo proporcionais arredondados ao centavo.
- Lista de pedidos: busca (cliente, comanda, mesa, nome, produto), De/Até, tipo e situação; "alterar" num pedido aberto abre direto no PDV; comandas sem grade de números automáticos; colunas Comanda/Mesa e Itens.

## 8. Etapa 1 do upgrade: diferenciais do jogador (17/12)

Plano aprovado pelo dono (modelo só licença, sem comissão; sem vitrine, favoritos nem login Google). Tudo pode ser ligado/desligado em Reserva Online › Recursos para o jogador.
- **Clima** (`weather.mjs`): Open-Meteo pela cidade/UF de Meus Dados, cache no banco mestre (cidade 30 dias, previsão 1 h). Chip por horário na página do jogador, aviso de chuva para quadras descobertas e temperatura na coluna de horários da agenda. Nunca cancela reserva. Rotas `/reservar/{arena}/api/weather` e `/app/{arena}/api/weather`.
- **Disponível agora**: desconto (5–70%) para horários livres de hoje que começam dentro da janela (1–12 h). A reserva grava `promo.percent` e o servidor recalcula o valor com o desconto.
- **Lista de espera** (tabela `waitlist`): jogador entra na fila de horário ocupado; quando vaga (cancelamento, prazo de pagamento, divisão não paga), o primeiro é avisado e o horário fica guardado para ele pelo prazo da arena (padrão 30 min); depois passa para o próximo. Varredura a cada minuto e a cada consulta.
- **Dividir o valor** (`booking_splits`, `split_shares`, registros `cotas-reserva` no banco da arena): partes iguais, link `?dividir=` para os amigos, cada parte paga pela conta da arena (Mercado Pago ou PixPDV, confirmada só pela API). Prazo das partes (horas antes do jogo), prazo extra do responsável; sem pagamento a reserva é cancelada, quem pagou recebe reembolso (Reembolsos a fazer, um clique) ou crédito, e o horário vai para a lista de espera. Cada parte paga vira lançamento próprio (`recebimento-cota-…`), sem receita em dobro; o painel Receber da agenda mostra as partes.
- Avisos ao jogador ficam em `notifications` com `account_id` do jogador (base da central de notificações da Etapa 3) e vão por e-mail só com o SMTP da plataforma configurado.
- Verificação: 114 testes, `review:arena` 22/22, prints em 1366 e 375 px com Pix e clima simulados.

## 9. Etapa 2 do upgrade: painel do dono (17/12)

- Quadra: capacidade e iluminação (taxa por hora a partir do horário da luz, somada no portal e na agenda).
- Agenda: visão semanal por quadra, bloqueios de horário (manutenção, evento, torneio; somem da página de reservas e recusam reserva), cores por situação, remarcar reserva mantendo valor e pagamentos (avisa o jogador), botão de mensagem pelo WhatsApp.
- Relatórios › Resultados e Indicadores: financeiro por dia/semana/mês, planilha (CSV para Excel) e PDF; ocupação por dia × hora, horários ociosos, ticket médio, clientes recorrentes, cancelamentos.
- Promoções: cupons de desconto (código no carrinho da página de reservas, limites por jogador e total), pacotes de crédito (venda pela ficha do cliente; crédito liberado só ao receber) e fidelidade (pontos por real pago e por amigo indicado, troca por crédito pelo jogador ou pelo dono).
- Corrigido: saldo de créditos na ficha do cliente somava os usos em vez de subtrair.

## 10. Etapa 3 do upgrade: avaliações e central de notificações (17/12)

- Avaliações na página de reservas: só quem já jogou (reserva própria ou parte paga de divisão, com o horário encerrado) avalia de 1 a 5 estrelas com comentário; uma avaliação por jogador, que pode ser atualizada. Nota média e distribuição no topo da página.
- O dono responde em Configuração › Avaliações e pode pedir revisão; quem oculta é o superadministrador em `/admin` › Avaliações (com motivo). Avaliação oculta sai da página e da nota.
- Central de notificações: sino com contador no portal do jogador e na gestão. O jogador recebe resposta da arena, pagamento confirmado e reserva cancelada pela arena; o dono recebe reservas online, avaliações, pagamentos e cancelamentos. E-mail ao jogador quando o SMTP estiver configurado. WhatsApp ficou de fora: a integração Meta atual só envia modelos aprovados sem variáveis; precisa de um modelo aprovado por evento. Push fica para depois.

## 11. Impressão e robô de impressão (18/12)

- Fila de impressão no banco mestre (`printing.mjs`): robôs pareados por arena, impressora por destino (Balcão, Cozinha, Bar; cozinha e bar sem impressora própria saem no balcão), vias com idempotência por chave e reimpressão.
- Produto da lanchonete tem **Setor de preparo** (Nenhum, Cozinha, Bar). Ao lançar itens num pedido (PDV, comanda, celular) o servidor gera uma via por setor só com o que foi acrescentado (`onOrderItems` no `server.mjs`).
- Cupom do PDV e comprovantes do caixa vão para o robô; sem robô, abre a impressão do navegador. Opção de imprimir o cupom sozinho ao concluir a venda.
- Robô para Windows em PowerShell (`agent/windows/`), sem instalar nada: baixado em Configuração › Impressão (`/downloads/robo-impressao-windows.zip`, com o endereço do servidor), `Instalar.cmd` pede o código de pareamento de 6 dígitos, guarda o token protegido (DPAPI) e inicia com o Windows. Imprime em ESC/POS na impressora USB do Windows (RAW) ou de rede (IP:9100). Ícone na bandeja. Rotas `/api/print-agent/{pair,hello,jobs}`.
- Celular: lançamentos feitos no celular saem no robô (iPhone sempre assim). Android sem computador pode imprimir em térmica Bluetooth pelo app RawBT (opção guardada no aparelho, em Configuração › Impressão).
- Testado até uma impressora de rede simulada (bytes ESC/POS conferidos). Impressora USB, bandeja e DPAPI só rodam no Windows: falta o teste num PC real. O exemplo enviado pelo dono (Agente AquiPede) foi só analisado, não executado; o robô foi escrito do zero.
- Em aberto com o dono: modelos das impressoras, largura do papel (58 ou 80 mm) e se vale comprar certificado de assinatura de código.

## 12. Limite de login e domínio próprio (24/12)

- Limite de tentativas: atrás do Caddy todos os jogadores contavam como um endereço só. Agora são 15 por conta e 60 por endereço (`clientIp` em `platform-security.mjs`).
- Domínio próprio da arena (`custom-domain.mjs`): o dono escolheu registro CNAME (não name servers do Cloudflare), só na página de reservas e como módulo ligado por arena, que começa desligado.
- Com o domínio ativo, login, e-mails, convites e volta do pagamento usam o endereço da arena. O aviso do Mercado Pago continua na plataforma. Painel e administração não abrem no domínio da arena.
- A regra do Caddy foi testada com o Caddy 2.10.2 no Linux e emissor interno. Falta o teste real: VPS, Let's Encrypt e um domínio de verdade.
- Em aberto: o endereço definitivo da plataforma ainda não existe. Quando existir, preencher `CUSTOM_DOMAIN_TARGET` e seguir `docs/painel-servidor.md`. Até lá a tela mostra "Ainda não disponível".
- `verify:ui` tem 3 verificações de licença que já falhavam antes desta mudança (Licenças e copiar URL).

## 13. Revisão das telas de licença (24/12)

- As 3 falhas do `verify:ui` eram da revisão, que não acompanhou duas mudanças: arena nova sem licença aparece "Em demonstração" por 7 dias (só depois "Aguardando") e a URL de sincronização foi de Licenças para Integrações. A revisão agora confere as telas atuais.
- Corrigido: a validade da licença aparecia um dia antes (31/12 virava 30/12) no `/admin` e em Minhas arenas, porque o License Control envia o dia como meia-noite UTC (`licenseDate` em `platform-ui.js`). Era só exibição; o acesso segue o campo `ativo`.

## 14. Faturar na lista de locações, professores e turmas (29/12)

- Agenda/Locações: o botão "$" só marcava como recebido, sem forma de pagamento e sem entrar no caixa. Agora abre a mesma janela da agenda (`bookingPanel`).
- Turma seleciona o professor do cadastro (`teacherId`; `teacher` guarda o nome). Turma antiga com nome digitado igual ao de um cadastro é ligada sozinha (`classTeacher` em `modules.mjs`); nome sem cadastro pede a escolha ao editar.
- Professor mais completo: CPF/CNPJ, nascimento, CREF, entrada na arena, esportes, observações e as turmas (`classIds` só existe no envio; quem guarda é a turma).
- Esportes da turma passaram a incluir os mesmos da quadra (Futsal, Pádel...).
- Frequência, Mensalidades e Cobranças de aulas mostravam só a data da matrícula na escolha do aluno; agora mostram aluno e turma (`refLabel` em `public/app.js`).
- Cobranças Agenda também recebe pela janela com forma de pagamento (entrou em `CHARGE_MODULES`). Reserva com parte já recebida é recusada ali, para não duplicar.

## 15. Gestão de Aulas revisada (29/12)

- Regras em `school.mjs`, telas em `public/school-view.mjs`, horários e valor em `modules.mjs` (`classSlots`, `lessonsOn`, `enrollmentValue`).
- Turma: vários dias (`days`), horário próprio por dia (`times`), início das aulas (`from`) e se ocupa a quadra (`blockCourt`, padrão Sim). A aula não vira reserva: a ocupação é calculada na hora e vale na agenda, no remarcar e na página de reservas. Módulo Aulas desligado libera as quadras.
- Gravar turma recusa conflito com outra turma ou com reserva futura. Reservas antigas no horário continuam editáveis.
- Aluno: plano, valor combinado, vencimento, isento e responsável (obrigatório para menor, em matrícula nova).
- Mensalidade automática: criada 10 dias antes do vencimento, ao abrir a gestão. Uma por aluno e mês (id `mens-aluno-mês`): a excluída não volta e a lançada à mão conta. Nunca cobra meses anteriores à ativação, matrícula ou reativação. Liga e desliga na aba Mensalidades (`settings.aulas-mensalidades`).
- Chamada por dia e turma, com cancelar aula (libera a quadra). Frequência é o resumo do mês por aluno. A aba Aulas deixou de existir.
- Contrato: campos `{aluno}`, `{responsavel}` etc. preenchidos na impressão, pelo botão na lista de Alunos.

## 16. Importação de produtos com acréscimos, complementos e retiradas (29/12)

- A importação só aceitava nome, custo, valor, estoque e código de barras. Agora aceita categoria, tamanhos, descrição, setor, acréscimos, complementos, sabores e retiradas, com escolha das colunas e conferência antes de gravar.
- Dois jeitos no mesmo arquivo: listas em uma célula (`Bacon=4,00 | Queijo=3,00`) ou uma linha por item de grupo, repetindo o nome do produto.
- Conferência (`dryRun`) grava dentro da transação e desfaz: mostra os mesmos erros da importação. Produto com erro não entra; os demais entram.
- Produto existente (código de barras ou nome) não duplica: recebe só o que falta. Grupo igual é aproveitado; com itens diferentes vira "Acréscimos · Produto".
- Tipo de grupo novo, `Retiradas`: sem preço e sem limite, "Sem cebola" no PDV, e em maiúsculas e negrito na via da cozinha.
- Sem estoque no arquivo, o produto não controla estoque.

## 17. Cadastro único de adicionais (29/12)

- "Grupos de Complementos" virou "Adicionais e Complementos". O produto só marca os grupos cadastrados; tocar em um item tira esse item só daquele produto (`hiddenItems`, aplicado por `productGroup` em `catalog.mjs`).
- Marcar um grupo em produto simples transforma em Montável com o tamanho "Único", mantendo preço e estoque.
- Importação lê `.xlsx` direto (`public/xlsx-read.mjs`, sem biblioteca) e continua lendo CSV. Modelo em `public/modelo-produtos.xlsx`: aba Adicionais (um item por linha) e aba Produtos, com a coluna `grupos` citando os nomes.
- Grupo que já existe recebe só os itens que faltam; preço diferente é avisado e o do cadastro fica.

- PDV: com muitos produtos os cartões ficavam achatados, porque as linhas da grade encolhiam para caber na tela. Agora a linha tem a altura do cartão e a lista rola (`grid-auto-rows:max-content`).

## 18. Planilha do estoque (30/12)

- Lanchonete › Estoque › Exportar / Importar planilha. Exporta `.xlsx` com o saldo e importa a coluna `novo_estoque` (quantidade final, não soma). Em branco não muda.
- Cada mudança vira entrada ou saída com a observação "Planilha de estoque". Produto sem controle passa a controlar.
- A conferência avisa quando o saldo mudou depois que a planilha foi baixada.

## 19. Gerador de mesas e planilha com os produtos cadastrados (30/12/2026)

Pedido do dono: "a planilha poderia trazer os proprios produtos cadastrados no sistema" e "colocar um gerador de mesas/comandas".

- **Gerar várias mesas** (Lanchonete › Mesas / Comandas): nome, do número, até o número e zero à esquerda, com prévia. Até 200 por vez. "Mesa 1" e "Mesa 01" contam como a mesma. A lista e o PDV passam a mostrar as mesas em ordem numérica.
- Comanda não precisa de cadastro: o PDV aceita qualquer número ou nome. O que é gerado aqui aparece no PDV como mesa.
- **Exportar meus produtos** (Lanchonete › Produtos › Exportar / Importar planilha): abas Produtos, Adicionais e Como alterar, com o `id` de cada um.
- **Importar de volta**: a opção de atualizar preços e dados vem marcada quando o arquivo tem `id`. A conferência mostra o antes e o depois. Em branco não muda, apagar linha não apaga produto e o estoque continua só na planilha do estoque. O mesmo `id` com dois nomes é recusado, para uma linha copiada não trocar o produto errado.

## 20. Tutorial no botão de interrogação (30/12/2026)

Pedido do dono: "ao clicar no botao de interrogacao informar as informacoes [da página] como se fosse um tutorialzinho, entao mudaria de acordo com a pagina".

- O painel abre ao lado da tela, com para que serve, passo a passo, dicas e páginas relacionadas. Continua aberto e troca sozinho ao mudar de página ou de aba. Esc fecha.
- O dono pediu em seguida "opcao visual mostrando na tela o que esta fazendo". O botão passou a abrir o **tutorial visual**: escurece a tela, destaca o botão ou os campos de cada passo e mostra um balão com Voltar e Próximo. Ele abre a tela de cadastro quando o passo é lá e, no fim, volta para onde a pessoa estava. Nada é clicado nem gravado. Quem já está preenchendo um cadastro não sai dele. "Ver em texto" abre o painel.
- Há texto para todas as páginas do menu, as 9 abas da Gestão de Aulas e as telas próprias (PDV, planilhas, gerar mesas). O PDV ganhou o seu botão, porque esconde o topo.
- No celular o botão, antes escondido, agora aparece e o painel ocupa a tela toda.
- Corrigido junto: em Produtos, no celular, o botão "Exportar / Importar planilha" saía cortado.

## Como o trabalho foi verificado (repita nas próximas mudanças)

1. `npm run check` e `npm test`.
2. `npm run review:arena` e `npm run verify:ui` (precisam de `QF_PLAYWRIGHT_MODULE`, ver `CLAUDE.md`). Para um problema novo, copie o estilo de `scripts/review-arena.mjs`: banco temporário, cadastro de arena fictícia, Playwright clicando como o usuário.
3. Conferir prints em 1366 px e 375 px (sem rolagem horizontal).
4. Reiniciar a demo (`demo-control.mjs stop` e `start`) para o dono testar em http://127.0.0.1:3100.

## O que ainda falta

- **Serviços externos** (implementados, mas sem credenciais reais): SMTP, domínio com HTTPS e `APP_PUBLIC_URL`, Mercado Pago da plataforma e de cada arena, WhatsApp Meta. Nada foi cobrado ou enviado de verdade.
- **Produção**: hospedagem, backup e restauração de todos os bancos e da chave, monitoramento.
- **Funções**: reembolso automático pelo Mercado Pago (hoje o reembolso é registrado e feito pelo dono), retenção/expiração de reservas pendentes, feriados e pacotes de tarifas, reserva automática da quadra das turmas, lembretes por WhatsApp, relatórios em PDF, recompensas de indicação. Fila detalhada em `continuidade/PENDENCIAS.md` (texto da fase Codex; os itens de "fidelidade visual ao original" não valem mais).
- A gestão ainda mistura Font Awesome e Phosphor; `style.css`/`reference.css` continuam como base sobrescrita por `arena.css`.
