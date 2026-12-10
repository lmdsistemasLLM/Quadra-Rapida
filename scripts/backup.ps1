# Backup dos bancos do Quadra Rapida (SQLite de todas as arenas + platform.key),
# guardado em C:\Projetos\backups\quadra-rapida. Pode rodar com o sistema no ar.
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\backup.ps1

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot 'comum.ps1')

try {
  Invoke-BackupBanco
} catch {
  Write-Host "ERRO: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
