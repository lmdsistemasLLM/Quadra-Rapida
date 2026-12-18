# Instala o robô de impressão do Quadra Rápida neste computador e liga à arena pelo código de pareamento.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName Microsoft.VisualBasic
Add-Type -AssemblyName System.Security
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Origem = Split-Path -Parent $MyInvocation.MyCommand.Path
$Pasta = Join-Path $env:LOCALAPPDATA 'QuadraRapidaImpressao'
$Titulo = 'Robô de impressão · Quadra Rápida'

function Aviso([string]$texto, [string]$tipo = 'Information') {
  [void][System.Windows.Forms.MessageBox]::Show($texto, $Titulo, 'OK', $tipo)
}

try {
  $download = Get-Content (Join-Path $Origem 'servidor.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $servidor = [string]$download.server
  if (-not $servidor) { throw 'O arquivo servidor.json está sem o endereço do Quadra Rápida. Baixe o robô de novo pela gestão da arena.' }

  # Fecha o robô que estiver rodando (atualização ou novo pareamento).
  Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" | Where-Object { $_.CommandLine -like '*QuadraRapidaImpressao*agente.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

  New-Item -ItemType Directory -Force -Path $Pasta | Out-Null
  Copy-Item (Join-Path $Origem 'agente.ps1') (Join-Path $Pasta 'agente.ps1') -Force
  Get-ChildItem $Pasta -Filter *.ps1 | Unblock-File -ErrorAction SilentlyContinue

  $codigo = [Microsoft.VisualBasic.Interaction]::InputBox("Na gestão da arena, abra Configuração › Impressão e clique em ""Gerar código"".`n`nDigite aqui o código de 6 números:", $Titulo, '')
  $codigo = ($codigo -replace '\D', '')
  if ($codigo.Length -ne 6) { Aviso 'Instalação cancelada: o código tem 6 números.' 'Warning'; exit 1 }

  $corpo = @{ code = $codigo; name = $env:COMPUTERNAME; version = '1.0.0' } | ConvertTo-Json -Compress
  try {
    $resposta = Invoke-RestMethod -Method POST -Uri ($servidor.TrimEnd('/') + '/api/print-agent/pair') -Body ([Text.Encoding]::UTF8.GetBytes($corpo)) -ContentType 'application/json; charset=utf-8' -TimeoutSec 20 -UseBasicParsing
  } catch {
    $mensagem = $_.Exception.Message
    try { $mensagem = ($_.ErrorDetails.Message | ConvertFrom-Json).error } catch { }
    throw "Não foi possível parear: $mensagem"
  }

  # A chave do robô fica protegida pelo Windows (só este usuário deste computador consegue ler).
  $protegido = [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($resposta.token), $null, 'CurrentUser'))
  @{ server = $servidor; agentId = $resposta.agentId; tokenProtegido = $protegido } | ConvertTo-Json | Set-Content (Join-Path $Pasta 'config.json') -Encoding UTF8

  # Liga junto com o Windows.
  $inicializar = [Environment]::GetFolderPath('Startup')
  $atalho = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $inicializar 'Quadra Rapida Impressao.lnk'))
  $atalho.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $atalho.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $Pasta 'agente.ps1') + '"'
  $atalho.WorkingDirectory = $Pasta
  $atalho.Description = 'Robô de impressão do Quadra Rápida'
  $atalho.Save()

  Start-Process -FilePath $atalho.TargetPath -ArgumentList $atalho.Arguments -WindowStyle Hidden
  Aviso "Pronto! Este computador ($env:COMPUTERNAME) está ligado à arena.`n`nVolte à gestão, em Configuração › Impressão, escolha a impressora de cada destino e clique em Imprimir teste.`n`nO robô fica ao lado do relógio do Windows e liga sozinho junto com o computador."
} catch {
  Aviso ($_.Exception.Message) 'Error'
  exit 1
}
