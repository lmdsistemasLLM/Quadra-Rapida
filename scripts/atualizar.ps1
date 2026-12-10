# Atualiza o Quadra Rapida na VPS (mesmo padrao do License Control):
#   1. git pull --ff-only
#   2. dependencias (npm ci --omit=dev)
#   3. backup dos bancos SQLite e da chave local
#   4. para o sistema e sobe de novo (as tabelas novas sao criadas na inicializacao)
#   5. confere se o sistema respondeu; se nao, volta para o commit anterior e sobe de novo
#
# O Quadra Rapida nao tem etapa de build: o servidor roda direto os arquivos .mjs.
#
# Uso (PowerShell como Administrador, na pasta do projeto):
#   powershell -ExecutionPolicy Bypass -File .\scripts\atualizar.ps1
# Ou pelo Painel do Servidor (botao "Atualizar sistema").
#
# Opcoes:
#   -SemPull      nao executa git pull (usa o codigo que ja esta na pasta)
#   -SemBackup    nao faz o backup antes de atualizar

param(
  [switch]$SemPull,
  [switch]$SemBackup
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot 'comum.ps1')

function Write-Etapa {
  param([string]$Texto)
  Write-Host ''
  Write-Host "==> $Texto" -ForegroundColor Cyan
}

# Executa um comando externo e para o script se ele falhar
function Invoke-Comando {
  param(
    [Parameter(Mandatory = $true)][string]$Descricao,
    [Parameter(Mandatory = $true)][scriptblock]$Comando
  )

  & $Comando
  if ($LASTEXITCODE -ne 0) {
    throw "Falha em: $Descricao (codigo $LASTEXITCODE)"
  }
}

# O sistema responde em /api/session quando terminou de abrir os bancos
function Test-SistemaRespondendo {
  $limite = (Get-Date).AddSeconds(30)
  while ((Get-Date) -lt $limite) {
    try {
      $resposta = Invoke-WebRequest -Uri "http://127.0.0.1:$PortaBackend/api/session" -UseBasicParsing -TimeoutSec 5
      if ($resposta.StatusCode -eq 200) { return $true }
    } catch {
      Start-Sleep -Seconds 1
    }
  }
  return $false
}

if (-not (Test-Administrador)) {
  Write-Host 'Aviso: este PowerShell nao esta como Administrador. Se o sistema foi iniciado como Administrador, ele nao podera ser parado.' -ForegroundColor Yellow
}

Push-Location $RepoRoot
$backendParado = $false
$commitAnterior = (git rev-parse HEAD).Trim()
try {
  if (-not $SemPull) {
    Write-Etapa 'Baixando atualizacoes (git pull)'
    $alteracoes = git status --porcelain --untracked-files=no
    if ($alteracoes) {
      Write-Host $alteracoes
      throw 'Existem arquivos alterados na pasta. Salve-os (git stash ou commit) antes de atualizar.'
    }
    Invoke-Comando 'git pull' { git pull --ff-only }
  }

  Write-Etapa 'Instalando dependencias'
  Invoke-Comando 'npm ci' { npm ci --omit=dev }

  if (-not $SemBackup) {
    Write-Etapa 'Backup dos bancos'
    try {
      Invoke-BackupBanco
    } catch {
      Write-Host "Aviso: backup nao realizado ($($_.Exception.Message)). Continuando a atualizacao." -ForegroundColor Yellow
    }
  }

  Write-Etapa 'Parando o sistema'
  Stop-Backend
  $backendParado = $true
} catch {
  Write-Host ''
  Write-Host "ERRO: $($_.Exception.Message)" -ForegroundColor Red
  $falhou = $true
} finally {
  # Mesmo com erro, o sistema volta a subir
  if ($backendParado -or -not (Get-ProcessoBackend)) {
    Write-Etapa 'Subindo o sistema'
    try {
      Start-Backend
      if (-not (Test-SistemaRespondendo)) { throw 'O sistema subiu mas nao respondeu em /api/session.' }
      Write-Host 'Sistema respondendo.'
    } catch {
      Write-Host "ERRO: $($_.Exception.Message)" -ForegroundColor Red
      $falhou = $true
      $atual = (git rev-parse HEAD).Trim()
      if ($atual -ne $commitAnterior) {
        Write-Etapa "Voltando para a versao anterior ($($commitAnterior.Substring(0, 7)))"
        try {
          Stop-Backend
          git reset --hard $commitAnterior | Out-Host
          npm ci --omit=dev | Out-Host
          Start-Backend
          if (Test-SistemaRespondendo) {
            Write-Host 'Versao anterior no ar. A atualizacao foi desfeita; veja logs\backend.err.log.' -ForegroundColor Yellow
          }
        } catch {
          Write-Host "ERRO ao voltar a versao anterior: $($_.Exception.Message)" -ForegroundColor Red
        }
      }
    }
  }
  Pop-Location
}

Write-Host ''
if (Get-Variable -Name falhou -ValueOnly -ErrorAction SilentlyContinue) {
  Write-Host 'Atualizacao terminou com erro. Veja as mensagens acima.' -ForegroundColor Red
  exit 1
}

Write-Host 'Atualizacao concluida. Abra o sistema e aperte Ctrl+F5.' -ForegroundColor Green
