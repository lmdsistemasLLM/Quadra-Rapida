# Licença do Quadra Rápida (License Control)

O acesso de cada arena ao Quadra Rápida depende **só** da licença emitida pelo License Control, o sistema central de licenças da LMD Sistemas. A venda de planos pelo próprio Quadra Rápida foi desligada.

## Como funciona

- Cada arena tem um **CNPJ** (pedido no cadastro em etapas; o superadministrador pode corrigir em `/admin` › Arenas › Gerenciar). Dois cadastros não podem usar o mesmo CNPJ.
- O License Control avisa o Quadra Rápida, empresa por empresa, quando uma licença é criada, renovada, suspensa, vencida ou revogada.
- A arena abre (gestão em `/app/{arena}` e página de reservas em `/reservar/{arena}`) enquanto existir uma licença com `ativo: true` para o CNPJ dela.
- O superadministrador ainda pode **bloquear** uma arena em `/admin` mesmo com licença ativa. Ele não consegue liberar uma arena sem licença (a "liberação na demonstração" só existe com `PLATFORM_MODE=test`).
- `/admin` › **Licenças** mostra a URL de sincronização, se o token está configurado e todas as empresas recebidas, com a arena ligada a cada CNPJ.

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
- Idempotente por `tenant_id`: cria ou atualiza. Campos extras são aceitos. O acesso é decidido sempre pelo campo `ativo`; qualquer `status` é aceito.
- Aviso com `updated_at` mais antigo que o já salvo é ignorado (`action: "ignored"`).
- Respostas: `200 {"success":true,"action":"created"|"updated"|"disabled"|"ignored"}` ou `400 {"success":false,"errors":[...]}`.
- Os dados ficam na tabela `license_tenants` do banco mestre (`platform.sqlite`).

## Parte B do roteiro (consulta com `LICENSE_KEY`)

Não foi implementada. Ela foi pensada para sistemas instalados um por cliente, com uma chave e um CNPJ por `.env`. O Quadra Rápida é um servidor só para todas as arenas, então a Parte A já basta para liberar e bloquear cada arena. Se no futuro for preciso validar também online, a chave de cada arena deve ficar no banco, não no `.env`.

## Como ligar

1. Publique o Quadra Rápida com domínio HTTPS (`APP_PUBLIC_URL`). O License Control precisa alcançar a URL acima.
2. Defina `LICENSE_SYNC_TOKEN` no `.env` e reinicie.
3. No License Control: Projetos › Novo Projeto `quadra-rapida`; em Integração cole a URL de `/admin` › Licenças, o mesmo token, marque **Integração ativa** e salve. Clique em **Reenviar**: deve terminar sem falhas.
4. Em `/admin` › Licenças confira as empresas recebidas. Uma licença sem arena ligada significa que nenhuma arena tem aquele CNPJ: corrija o CNPJ da arena em Arenas › Gerenciar.

## Como testar

- Automático: `npm test` (arquivo `tests/license-control.test.mjs`: token errado, criar, atualizar, repetir, campos extras, suspender e reativar, fora de ordem, payload inválido, bloqueio manual, CNPJ de outra empresa).
- Na demonstração (`npm run demo:start`), o token é `demo-license-token`. Exemplo:

```bash
curl -X POST http://127.0.0.1:3100/api/internal/license-control/tenants/sync \
  -H "Authorization: Bearer demo-license-token" -H "Content-Type: application/json" \
  -d '{"tenant_id":"teste-1","cnpj":"98765432000198","empresa":"Society do Bairro","status":"active","ativo":true,"updated_at":"2026-12-08T12:00:00Z"}'
```

- Com o License Control real: cadastre uma empresa de teste com o projeto marcado, confira que a arena abre; desmarque o projeto (suspende) e confira que a gestão fecha; marque de novo e confira que volta.
