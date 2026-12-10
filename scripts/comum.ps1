# Funcoes compartilhadas pelos scripts do servidor do Quadra Rapida (atualizar.ps1, backend.ps1,
# backup.ps1 e painel-servidor.ps1). Mesmo padrao do License Control, do PIGO e do LMD Cobranca.
# Carregar com:  . (Join-Path $PSScriptRoot 'comum.ps1')
#
# A pasta de producao (ex.: C:\Projetos\Quadra-Rapida) e um clone do GitHub (branch main).
# Ficam fora do Git: .env, data\ (bancos SQLite e platform.key) e logs\.

$script:RepoRoot = Split-Path -Parent $PSScriptRoot
$script:LogsDir = Join-Path $script:RepoRoot 'logs'
$script:BackupDir = Join-Path (Split-Path -Parent $script:RepoRoot) 'backups\quadra-rapida'
$script:NomeTarefaInicio = 'QuadraRapida-Backend'
$script:CaddyDir = 'C:\Projetos\caddy'
$script:CaddyConfig = 'CaddyFile.production'

New-Item -ItemType Directory -Force -Path $script:LogsDir | Out-Null

function Get-EnvValor {
  param([string]$Nome)
  $arquivo = Join-Path $script:RepoRoot '.env'
  if (-not (Test-Path $arquivo)) {
    return ''
  }
  $linha = Select-String -Path $arquivo -Pattern "^\s*$Nome\s*=" | Select-Object -First 1
  if (-not $linha) {
    return ''
  }
  return ($linha.Line -replace "^\s*$Nome\s*=\s*", '').Trim().Trim('"').Trim("'")
}

# Porta e endereco publico vem do .env (PORT e APP_PUBLIC_URL)
$script:PortaBackend = 4030
$portaEnv = Get-EnvValor -Nome 'PORT'
if ($portaEnv -match '^\d+$') { $script:PortaBackend = [int]$portaEnv }
$script:UrlPainel = Get-EnvValor -Nome 'APP_PUBLIC_URL'
if (-not $script:UrlPainel) { $script:UrlPainel = "http://127.0.0.1:$($script:PortaBackend)" }
$script:UrlPainel = $script:UrlPainel.TrimEnd('/') + '/admin'

function Test-Administrador {
  $identidade = [Security.Principal.WindowsIdentity]::GetCurrent()
  return ([Security.Principal.WindowsPrincipal]$identidade).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator
  )
}

function Get-ProcessoPorta {
  param([int]$Porta)
  $conexao = Get-NetTCPConnection -LocalPort $Porta -State Listen -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if (-not $conexao) {
    return $null
  }
  return Get-CimInstance Win32_Process -Filter "ProcessId = $($conexao.OwningProcess)" -ErrorAction SilentlyContinue
}

function Get-ProcessoBackend {
  return Get-ProcessoPorta -Porta $script:PortaBackend
}

function Get-NodeExe {
  $nodeExe = (Get-Command node.exe -ErrorAction Stop).Source
  $versao = (& $nodeExe --version) -replace '^v', ''
  if ([version]$versao -lt [version]'24.15.0') {
    throw "O Quadra Rapida precisa do Node.js 24.15 ou mais novo (instalado: $versao)."
  }
  return $nodeExe
}

function Stop-Backend {
  $processo = Get-ProcessoBackend
  if (-not $processo) {
    Write-Host "Sistema nao esta rodando na porta $($script:PortaBackend)."
    return
  }

  if ($processo.Name -ne 'node.exe') {
    throw "A porta $($script:PortaBackend) esta em uso por '$($processo.Name)' (PID $($processo.ProcessId)), nao pelo Quadra Rapida."
  }

  # Modo desenvolvimento (npm run dev / node --watch): encerra tambem o processo pai
  $pai = Get-CimInstance Win32_Process -Filter "ProcessId = $($processo.ParentProcessId)" -ErrorAction SilentlyContinue
  $ids = @($processo.ProcessId)
  if ($pai -and $pai.CommandLine -match 'npm|--watch') {
    $ids += $pai.ProcessId
  }

  Write-Host "Parando o sistema (PID $($ids -join ', '))..."
  try {
    Stop-Process -Id $ids -Force -ErrorAction Stop
  } catch {
    if (-not (Test-Administrador)) {
      throw 'Acesso negado ao parar o sistema. Abra o PowerShell (ou o Painel do Servidor) como Administrador.'
    }
    throw
  }

  $limite = (Get-Date).AddSeconds(15)
  while ((Get-ProcessoBackend) -and (Get-Date) -lt $limite) {
    Start-Sleep -Milliseconds 500
  }
  if (Get-ProcessoBackend) {
    throw 'O sistema nao parou em 15 segundos.'
  }
  Write-Host 'Sistema parado.'
}

function Start-Backend {
  if (Get-ProcessoBackend) {
    Write-Host "Sistema ja esta rodando na porta $($script:PortaBackend)."
    return
  }
  if (-not (Test-Path (Join-Path $script:RepoRoot '.env'))) {
    throw "Arquivo .env nao encontrado em $($script:RepoRoot). Copie o .env.example e preencha (veja docs\painel-servidor.md)."
  }

  $nodeExe = Get-NodeExe
  $saida = Join-Path $script:LogsDir 'backend.out.log'
  $erro = Join-Path $script:LogsDir 'backend.err.log'

  Write-Host 'Subindo o sistema em segundo plano...'
  Start-Process -FilePath $nodeExe `
    -ArgumentList '--no-warnings', '--use-env-proxy', '--env-file-if-exists=.env', 'platform.mjs' `
    -WorkingDirectory $script:RepoRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput $saida `
    -RedirectStandardError $erro | Out-Null

  $limite = (Get-Date).AddSeconds(45)
  while (-not (Get-ProcessoBackend)) {
    if ((Get-Date) -gt $limite) {
      Write-Host "Ultimas linhas de ${erro}:"
      if (Test-Path $erro) { Get-Content $erro -Tail 20 }
      throw "O sistema nao subiu na porta $($script:PortaBackend) em 45 segundos."
    }
    Start-Sleep -Seconds 1
  }

  Write-Host "Sistema no ar na porta $($script:PortaBackend)."
}

# Backup dos bancos SQLite (todas as arenas, banco mestre) e da chave local. Mantem os 15 mais recentes.
# Pode rodar com o sistema no ar.
function Invoke-BackupBanco {
  $nodeExe = Get-NodeExe
  New-Item -ItemType Directory -Force -Path $script:BackupDir | Out-Null
  Push-Location $script:RepoRoot
  try {
    & $nodeExe --no-warnings --env-file-if-exists=.env scripts/backup-banco.mjs $script:BackupDir 15
    if ($LASTEXITCODE -ne 0) {
      throw "Backup falhou (codigo $LASTEXITCODE)."
    }
  } finally {
    Pop-Location
  }
}

function Test-InicioAutomatico {
  return [bool](Get-ScheduledTask -TaskName $script:NomeTarefaInicio -ErrorAction SilentlyContinue)
}

# Tarefa agendada que sobe o sistema quando o Windows liga (mesmo sem ninguem logado)
function Enable-InicioAutomatico {
  $nodeExe = Get-NodeExe
  $saida = Join-Path $script:LogsDir 'backend.out.log'
  $erro = Join-Path $script:LogsDir 'backend.err.log'
  $comando = "/c `"`"$nodeExe`" --no-warnings --use-env-proxy --env-file-if-exists=.env platform.mjs >> `"$saida`" 2>> `"$erro`"`""

  $acao = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument $comando -WorkingDirectory $script:RepoRoot
  $gatilho = New-ScheduledTaskTrigger -AtStartup
  $usuario = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  $config = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable

  Register-ScheduledTask -TaskName $script:NomeTarefaInicio -Action $acao -Trigger $gatilho `
    -Principal $usuario -Settings $config -Force | Out-Null
  Write-Host 'Inicio automatico ativado: o sistema sobe sozinho quando o Windows ligar.'
}

function Disable-InicioAutomatico {
  Unregister-ScheduledTask -TaskName $script:NomeTarefaInicio -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host 'Inicio automatico desativado.'
}

# O Caddy e compartilhado com os outros sistemas da VPS: so sobe se nao estiver rodando.
function Start-Caddy {
  if (Get-ProcessoPorta -Porta 443) {
    Write-Host 'O site (Caddy) ja esta rodando.'
    return
  }
  $caddyExe = Join-Path $script:CaddyDir 'caddy.exe'
  if (-not (Test-Path $caddyExe)) {
    throw "caddy.exe nao encontrado em $($script:CaddyDir)."
  }
  Write-Host 'Subindo o site (Caddy)...'
  Start-Process -FilePath $caddyExe `
    -ArgumentList "run --config $($script:CaddyConfig) --adapter caddyfile" `
    -WorkingDirectory $script:CaddyDir -WindowStyle Hidden | Out-Null
  Start-Sleep -Seconds 3
  if (Get-ProcessoPorta -Porta 443) {
    Write-Host 'Site (Caddy) no ar.'
  } else {
    throw 'O Caddy nao subiu. Verifique o arquivo de configuracao.'
  }
}
