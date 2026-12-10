# Controle do sistema do Quadra Rapida (mesmo padrao do License Control).
# Uso (PowerShell como Administrador):
#   powershell -ExecutionPolicy Bypass -File .\scripts\backend.ps1 -Acao iniciar|parar|reiniciar|status
# Tambem usado pelo Painel do Servidor.

param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('iniciar', 'parar', 'reiniciar', 'status', 'inicio-automatico-ligar', 'inicio-automatico-desligar', 'iniciar-site', 'verificar-atualizacoes')]
  [string]$Acao
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot 'comum.ps1')

try {
  switch ($Acao) {
    'iniciar' { Start-Backend }
    'parar' { Stop-Backend }
    'reiniciar' {
      Stop-Backend
      Start-Backend
    }
    'status' {
      $processo = Get-ProcessoBackend
      if ($processo) {
        Write-Host "Sistema rodando (PID $($processo.ProcessId)): $($processo.CommandLine)"
      } else {
        Write-Host 'Sistema parado.'
      }
    }
    'inicio-automatico-ligar' { Enable-InicioAutomatico }
    'inicio-automatico-desligar' { Disable-InicioAutomatico }
    'iniciar-site' { Start-Caddy }
    'verificar-atualizacoes' {
      Push-Location $RepoRoot
      try {
        Write-Host 'Consultando o GitHub...'
        git fetch --quiet
        if ($LASTEXITCODE -ne 0) { throw "git fetch falhou (codigo $LASTEXITCODE)." }
        $pendentes = [int](git rev-list --count 'HEAD..@{u}')
        if ($pendentes -gt 0) {
          Write-Host "$pendentes atualizacao(oes) disponivel(is):"
          git log --oneline 'HEAD..@{u}'
        } else {
          Write-Host 'O sistema ja esta na versao mais recente.'
        }
      } finally {
        Pop-Location
      }
    }
  }
} catch {
  Write-Host "ERRO: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
