# Licença do Quadra Rápida (License Control)

O acesso de cada arena ao Quadra Rápida depende **só** da licença emitida pelo License Control, o sistema central de licenças da LMD Sistemas. A venda de planos pelo próprio Quadra Rápida foi desligada.

## Como funciona

- Cada arena tem um **CPF ou CNPJ** (pedido no cadastro em etapas; o superadministrador pode corrigir em `/admin` › Arenas › Gerenciar). Aceita CNPJ numérico e o **CNPJ alfanumérico** da Receita (julho de 2026). Dois cadastros não podem usar o mesmo documento.
- O documento é guardado sem pontuação e em maiúsculas (coluna `tenants.cnpj`, que manteve o nome). Regras de validação e máscara em `document.mjs`, as mesmas do License Control.
- O License Control avisa o Quadra Rápida, empresa por empresa, quando uma licença é criada, renovada, suspensa, vencida ou revogada.
- A arena abre (gestão em `/app/{arena}` e página de reservas em `/reservar/{arena}`) enquanto existir uma licença com `ativo: true` para o CPF/CNPJ dela.
- O superadministrador ainda pode **bloquear** uma arena em `/admin` mesmo com licença ativa. Ele não consegue liberar uma arena sem licença (a "liberação na demonstração" só existe com `PLATFORM_MODE=test`).
- `/admin` › **Integrações** mostra a URL de sincronização e se o token está configurado. `/admin` › **Licenças** lista todas as empresas recebidas, com a arena ligada a cada CNPJ.

## Variável de ambiente

| Variável | Onde pegar | Para quê |
| --- | --- | --- |
| `LICENSE_SYNC_TOKEN` | Gere um valor forte (veja abaixo) e coloque o mesmo no painel do License Control em Projetos › Editar › Integração › Token | Autentica os avisos do License Control |

Gerar o token (PowerShell):

```powershell
$b = New-Object byte[] 32; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ($b | % { $_.ToString('x2') }) -join ''
```

O token nunca é enviado ao navegador nem gravado em log.

## Endpoint de sincronização (Parte A do roteiro)

```
POST {APP_PUBLIC_URL}/api/internal/license-control/tenants/sync
Authorization: Bearer <LICENSE_SYNC_TOKEN>
Content-Type: application/json
```

- Token ausente ou errado: **401** (comparação em tempo constante). Sem `LICENSE_SYNC_TOKEN` no servidor: **503**.
- O campo continua se chamando `cnpj`, mas aceita CPF (11 dígitos), CNPJ numérico ou alfanumérico (14 caracteres), com ou sem pontuação, em maiúsculas ou minúsculas. Clientes com CPF chegam com `"tipo_documento": "cpf"`; sem o campo, é CNPJ. Documento com dígito verificador errado, ou `tipo_documento` que não confere com o documento, volta **400**.
- Idempotente por `tenant_id`: cria ou atualiza. Campos extras são aceitos. O acesso é decidido sempre pelo campo `ativo`; qualquer `status` é aceito.
- Aviso com `updated_at` mais antigo que o já salvo é ignorado (`action: "ignored"`).
- Respostas: `200 {"success":true,"action":"created"|"updated"|"disabled"|"ignored"}` ou `400 {"success":false,"errors":[...]}`.
- Os dados ficam na tabela `license_tenants` do banco mestre (`platform.sqlite`), com a coluna `tipo_documento` (`cpf` | `cnpj`). Bancos antigos ganham a coluna automaticamente na inicialização, preenchida pelo tamanho do documento.

## Revenda (campo opcional no aviso)

O License Control já sabe de qual revenda é cada cliente. Para o Quadra Rápida saber também, o aviso de sincronização precisa levar:

```json
"revenda": { "id": "REV-01", "nome": "Revenda Norte" }
```

- `id`: código fixo da revenda no License Control (letras, números, `.`, `-`, `_` ou `:`; até 100 caracteres). `nome`: nome para exibir.
- Também são aceitos os campos soltos `revenda_id` e `revenda_nome`.
- Cliente de venda direta da LMD: mande `"revenda": null` ou não mande o campo. Um aviso sem revenda apaga a revenda que havia antes.
- Nome sem `id`, ou `id` com caracteres inválidos, volta **400**.
- A revenda é só informativa: o acesso da arena continua sendo decidido pelo campo `ativo`.
- Em `/admin` › Revendas aparecem as revendas recebidas, as arenas de cada uma (pelo CPF/CNPJ da licença) e quem tem acesso de revenda. Uma conta com acesso de revenda consulta só as arenas da revenda dela em `GET /api/revenda/arenas`. A tela própria da revenda fica para uma próxima etapa.

## Parte B do roteiro (consulta com `LICENSE_KEY`)

Não foi implementada. Ela foi pensada para sistemas instalados um por cliente, com uma chave e um CNPJ por `.env`. O Quadra Rápida é um servidor só para todas as arenas, então a Parte A já basta para liberar e bloquear cada arena. Se no futuro for preciso validar também online, a chave de cada arena deve ficar no banco, não no `.env`.

## Como ligar

1. Publique o Quadra Rápida com domínio HTTPS (`APP_PUBLIC_URL`). O License Control precisa alcançar a URL acima.
2. Defina `LICENSE_SYNC_TOKEN` no `.env` e reinicie.
3. No License Control: Projetos › Novo Projeto `quadra-rapida`; em Integração cole a URL de `/admin` › Integrações, o mesmo token, marque **Integração ativa** e salve. Clique em **Reenviar**: deve terminar sem falhas.
4. Em `/admin` › Licenças confira as empresas recebidas. Uma licença sem arena ligada significa que nenhuma arena tem aquele CPF/CNPJ: corrija o documento da arena em Arenas › Gerenciar.

## Como testar

- Automático: `npm test` (arquivos `tests/license-control.test.mjs` e `tests/documento.test.mjs`: token errado, criar, atualizar, repetir, campos extras, suspender e reativar, fora de ordem, payload inválido, bloqueio manual, CNPJ de outra empresa, CPF, CNPJ alfanumérico, `tipo_documento` e migração).
- Na demonstração (`npm run demo:start`), o token é `demo-license-token`. Exemplo:

```bash
curl -X POST http://127.0.0.1:3100/api/internal/license-control/tenants/sync \
  -H "Authorization: Bearer demo-license-token" -H "Content-Type: application/json" \
  -d '{"tenant_id":"teste-1","cnpj":"98765432000198","empresa":"Society do Bairro","status":"active","ativo":true,"updated_at":"2026-12-08T12:00:00Z"}'
```

- Cliente com CPF (demonstração):

```bash
curl -X POST http://127.0.0.1:3100/api/internal/license-control/tenants/sync \
  -H "Authorization: Bearer demo-license-token" -H "Content-Type: application/json" \
  -d '{"tenant_id":"teste-cpf","cnpj":"52998224725","tipo_documento":"cpf","empresa":"Maria da Silva","status":"active","ativo":true,"updated_at":"2026-12-09T12:00:00Z"}'
```

- Documentos de teste: `529.982.247-25` (CPF válido), `11.222.333/0001-81` (CNPJ válido), `12.ABC.345/01DE-35` (CNPJ alfanumérico válido), `12.ABC.345/01DE-36` (inválido). A demonstração já traz a arena "Quadra da Ana" (CPF) e "Arena Nova Geração" (CNPJ alfanumérico) com licença ativa.
- Com o License Control real: cadastre uma empresa de teste com o projeto marcado, confira que a arena abre; desmarque o projeto (suspende) e confira que a gestão fecha; marque de novo e confira que volta.

## Grupos (`group.authorizedCnpjs`)

O Quadra Rápida guarda só `group_id` e `group_name`; a liberação de cada arena continua sendo pelo documento da própria licença. Se um dia `authorizedCnpjs` passar a liberar arenas, compare com `normalizarDocumento` dos dois lados (CPF e CNPJ podem vir misturados).

## Nota fiscal

O Quadra Rápida não emite NF-e, NFC-e nem NFS-e (o menu "Configuração de Nota fiscal" é só um item reservado). Se a emissão for criada, para CPF o XML usa a tag `CPF` em vez de `CNPJ` no destinatário/tomador.
