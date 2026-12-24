# Quadra Rápida na VPS (Painel do Servidor)

O Quadra Rápida roda na VPS Windows do mesmo jeito do License Control, do PIGO e do LMD Cobrança:
a pasta de produção é um clone do GitHub (branch `main`), o Caddy compartilhado publica o domínio
com HTTPS e o **Painel do Servidor** inicia, para, atualiza e faz backup sem digitar comandos.

| Item | Valor |
| --- | --- |
| Pasta de produção | `C:\Projetos\Quadra-Rapida` |
| Porta interna | `PORT` do `.env` (sugestão `4030`; o License Control usa 6000 e o PIGO 4024) |
| Tarefa de início automático | `QuadraRapida-Backend` (conta SYSTEM, ao ligar o Windows) |
| Backups | `C:\Projetos\backups\quadra-rapida` (os 15 mais recentes) |
| Logs | `C:\Projetos\Quadra-Rapida\logs` |
| Dados (fora do Git) | `C:\Projetos\Quadra-Rapida\data\platform` (bancos SQLite e `platform.key`) |

Não há etapa de build nem banco externo: o servidor roda os arquivos `.mjs` direto com o Node.js
e usa SQLite (um arquivo por arena). As tabelas novas são criadas sozinhas ao iniciar.

## Instalação (uma vez só)

1. **Programas:** Node.js 24 LTS (24.15 ou mais novo) e Git for Windows. O Caddy já existe em `C:\Projetos\caddy`.
2. **Baixar o código** no PowerShell como Administrador:
   ```powershell
   cd C:\Projetos
   git clone https://github.com/lmdsistemasLLM/Quadra-Rapida.git Quadra-Rapida
   cd Quadra-Rapida
   npm ci --omit=dev
   copy .env.example .env
   notepad .env
   ```
3. **Preencher o `.env`:**
   ```env
   APP_PUBLIC_URL=https://quadrarapida.lmdsistemasdev.qzz.io
   PLATFORM_MODE=production
   NODE_ENV=production
   PORT=4030
   HOST=127.0.0.1
   LICENSE_SYNC_TOKEN=<token gerado, o mesmo do painel do License Control>
   ```
   Confira antes que a porta está livre: `Get-NetTCPConnection -LocalPort 4030 -State Listen` não deve mostrar nada.
4. **Criar o superadministrador** (pede nome, e-mail e senha no terminal):
   ```powershell
   node --env-file=.env scripts/platform-admin.mjs
   ```
5. **DNS:** crie o registro do domínio `quadrarapida.lmdsistemasdev.qzz.io` apontando para o IP da VPS.
6. **Caddy:** acrescente um bloco próprio no `C:\Projetos\caddy\CaddyFile.production`, sem mexer nos blocos dos outros sistemas:
   ```caddyfile
   quadrarapida.lmdsistemasdev.qzz.io {
     encode gzip
     reverse_proxy 127.0.0.1:4030
   }
   ```
   Depois recarregue sem derrubar os outros sites:
   ```powershell
   cd C:\Projetos\caddy
   .\caddy.exe validate --config CaddyFile.production --adapter caddyfile
   .\caddy.exe reload --config CaddyFile.production --adapter caddyfile
   ```
7. **Abrir o painel:** dê dois cliques em `C:\Projetos\Quadra-Rapida\Painel do Servidor.cmd` (pede Administrador),
   clique em **Iniciar sistema** e depois em **Iniciar com o Windows**.
8. **License Control:** em Projetos › Integração, cole `https://<domínio>/api/internal/license-control/tenants/sync`,
   o mesmo token, marque Integração ativa e clique em **Reenviar** (detalhes em `LICENCA.md`).
9. **E-mail:** em `https://<domínio>/admin` › Integrações, configure o SMTP. Sem ele os donos de arena não confirmam o cadastro.

> **Limite de tentativas de login:** o sistema separa os visitantes pelo endereço que o Caddy informa (`X-Forwarded-For`).
> São 15 tentativas por conta e 60 por endereço a cada 15 minutos. Se um dia houver outro serviço na frente do Caddy
> (ex.: proxy do Cloudflare), configure `trusted_proxies` no Caddy, senão todos voltam a contar como um endereço só.

## Domínio próprio das arenas (quando houver o endereço definitivo)

A arena com o módulo **Domínio próprio** ligado em `/admin` pode usar um endereço dela na página de reservas.
Nada disso é necessário enquanto o módulo não for usado.

1. Defina o endereço definitivo da plataforma e aponte o registro **A** dele para o IP da VPS.
2. No `.env`, preencha só o nome: `CUSTOM_DOMAIN_TARGET=app.seudominio.com.br`. O CNAME de cada cliente aponta para
   ele; se mudar depois, todos os clientes precisam editar o registro. Reinicie o sistema.
3. No `C:\Projetos\caddy\CaddyFile.production`, junte a opção abaixo ao bloco global, que é o primeiro do arquivo, sem nome
   (se não existir, crie no topo):
   ```caddyfile
   {
     on_demand_tls {
       ask http://127.0.0.1:4030/api/internal/domains/allow
     }
   }
   ```
4. Acrescente no fim do arquivo a regra para os domínios das arenas. Os sites que já têm bloco próprio continuam iguais:
   ```caddyfile
   https:// {
     tls {
       on_demand
     }
     encode gzip
     reverse_proxy 127.0.0.1:4030 {
       header_up X-Dominio-Arena 1
     }
   }
   ```
5. Valide e recarregue o Caddy como no passo 6 da instalação.

O Caddy só emite o certificado para domínio que o sistema já conferiu no DNS. As portas 80 e 443 precisam estar abertas.
O sistema confere os domínios pendentes sozinho e os ativos uma vez por dia. Se um domínio parar, a arena recebe um aviso e
os links voltam ao endereço da plataforma.

## Uso no dia a dia

1. Abra `Painel do Servidor.cmd`.
2. **Verificar atualizações** mostra o que chegou no GitHub.
3. **Atualizar sistema** faz, nesta ordem: `git pull --ff-only` (para se houver arquivo alterado direto na VPS),
   `npm ci --omit=dev`, backup, para o sistema, sobe de novo e confere se `/api/session` responde.
   Se a versão nova não responder, volta sozinho para o commit anterior e sobe de novo.
   O sistema fica fora do ar só por alguns segundos.

Pela linha de comando (PowerShell como Administrador, na pasta do projeto):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\backend.ps1 -Acao iniciar|parar|reiniciar|status
powershell -ExecutionPolicy Bypass -File .\scripts\atualizar.ps1 [-SemPull] [-SemBackup]
powershell -ExecutionPolicy Bypass -File .\scripts\backup.ps1
```

## Backup e restauração

O backup copia, com o sistema no ar, o banco mestre (`platform.sqlite`), o financeiro da plataforma,
o banco de cada arena (`tenants\*.sqlite`) e a chave local `platform.key`. **Sem a chave, as credenciais
salvas (SMTP, Mercado Pago e WhatsApp das arenas) não podem ser lidas**: guarde os backups fora da VPS também.

Para restaurar: pare o sistema pelo painel, renomeie `data\platform` para `data\platform-antes-da-restauracao`
(não apague), copie o conteúdo da pasta de backup escolhida para um novo `data\platform` e inicie o sistema.
