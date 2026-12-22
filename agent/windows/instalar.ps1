# Instala o robô de impressão do Quadra Rápida neste computador e liga à arena pelo código de pareamento.
# Abre uma janela própria (sem tela preta): campo do código, botão para ligar e a confirmação no fim.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Security
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
[System.Windows.Forms.Application]::EnableVisualStyles()

$Origem = Split-Path -Parent $MyInvocation.MyCommand.Path
$Pasta = Join-Path $env:LOCALAPPDATA 'QuadraRapidaImpressao'
$Titulo = 'Robô de impressão · Quadra Rápida'
$Versao = '1.4.0'

function Aviso([string]$texto, [string]$tipo = 'Information') {
  [void][System.Windows.Forms.MessageBox]::Show($texto, $Titulo, 'OK', $tipo)
}
function Cor([int]$r, [int]$g, [int]$b) { [System.Drawing.Color]::FromArgb($r, $g, $b) }
# Registro do instalador, para achar o motivo se a janela não abrir: %TEMP%\QuadraRapida-instalador.log
$ArquivoLog = Join-Path $env:TEMP 'QuadraRapida-instalador.log'
function Registrar([string]$texto) { try { Add-Content -Path $ArquivoLog -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $texto) -Encoding UTF8 } catch { } }
Registrar ('Instalador aberto em ' + $Origem + ' (PowerShell ' + $PSVersionTable.PSVersion + ')')

try {
  $download = Get-Content (Join-Path $Origem 'servidor.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $servidor = [string]$download.server
  if (-not $servidor) { throw 'O arquivo servidor.json está sem o endereço do Quadra Rápida. Baixe o robô de novo pela gestão da arena.' }
} catch {
  Registrar ('Falhou ao ler servidor.json: ' + $_.Exception.Message)
  Aviso ('Não foi possível abrir o instalador: ' + $_.Exception.Message + "`n`nExtraia a pasta inteira e rode o Instalar.cmd de dentro dela.") 'Error'
  exit 1
}

$ArquivoIcone = Join-Path $Origem 'impressora.ico'
$iconeJanela = $null
$imagemIcone = $null
try { $iconeJanela = New-Object System.Drawing.Icon($ArquivoIcone, 48, 48); $imagemIcone = $iconeJanela.ToBitmap() } catch { Registrar ('Ícone não carregou: ' + $_.Exception.Message); $iconeJanela = $null }

function Instalar([string]$codigo) {
  $corpo = @{ code = $codigo; name = $env:COMPUTERNAME; version = $Versao } | ConvertTo-Json -Compress
  try {
    $resposta = Invoke-RestMethod -Method POST -Uri ($servidor.TrimEnd('/') + '/api/print-agent/pair') -Body ([Text.Encoding]::UTF8.GetBytes($corpo)) -ContentType 'application/json; charset=utf-8' -TimeoutSec 20 -UseBasicParsing
  } catch {
    $mensagem = $_.Exception.Message
    try { $mensagem = ($_.ErrorDetails.Message | ConvertFrom-Json).error } catch { }
    throw $mensagem
  }

  # Fecha o robô que estiver rodando (atualização ou novo pareamento).
  Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" | Where-Object { $_.CommandLine -like '*QuadraRapidaImpressao*agente.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

  New-Item -ItemType Directory -Force -Path $Pasta | Out-Null
  Copy-Item (Join-Path $Origem 'agente.ps1') (Join-Path $Pasta 'agente.ps1') -Force
  if (Test-Path $ArquivoIcone) { Copy-Item $ArquivoIcone (Join-Path $Pasta 'impressora.ico') -Force }
  Get-ChildItem $Pasta -Filter *.ps1 | Unblock-File -ErrorAction SilentlyContinue

  # A chave do robô fica protegida pelo Windows (só este usuário deste computador consegue ler).
  $protegido = [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($resposta.token), $null, 'CurrentUser'))
  @{ server = $servidor; agentId = $resposta.agentId; tokenProtegido = $protegido } | ConvertTo-Json | Set-Content (Join-Path $Pasta 'config.json') -Encoding UTF8

  # Atalhos com o ícone da impressora: um liga junto com o Windows, o outro fica no menu Iniciar.
  $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $argumentos = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $Pasta 'agente.ps1') + '"'
  $shell = New-Object -ComObject WScript.Shell
  foreach ($destino in @([Environment]::GetFolderPath('Startup'), [Environment]::GetFolderPath('Programs'))) {
    $atalho = $shell.CreateShortcut((Join-Path $destino 'Quadra Rapida Impressao.lnk'))
    $atalho.TargetPath = $powershell
    $atalho.Arguments = $argumentos
    $atalho.WorkingDirectory = $Pasta
    $atalho.WindowStyle = 7
    $atalho.Description = 'Robô de impressão do Quadra Rápida'
    if (Test-Path (Join-Path $Pasta 'impressora.ico')) { $atalho.IconLocation = (Join-Path $Pasta 'impressora.ico') + ',0' }
    $atalho.Save()
  }

  Start-Process -FilePath $powershell -ArgumentList $argumentos -WindowStyle Hidden
}

# ---------- janela ----------
# Qualquer erro ao montar a janela aparece numa mensagem (antes a janela só piscava e fechava).
try {
$fonte = 'Segoe UI'
$janela = New-Object System.Windows.Forms.Form
$janela.Text = $Titulo
$janela.ClientSize = New-Object System.Drawing.Size(440, 400)
$janela.FormBorderStyle = 'FixedDialog'
$janela.MaximizeBox = $false
$janela.MinimizeBox = $false
$janela.StartPosition = 'CenterScreen'
$janela.BackColor = Cor 243 244 239
$janela.Font = New-Object System.Drawing.Font($fonte, 10)
$janela.TopMost = $true
if ($iconeJanela) { $janela.Icon = $iconeJanela }

$topo = New-Object System.Windows.Forms.Panel
$topo.SetBounds(0, 0, 440, 92)
$topo.BackColor = Cor 12 18 34
$janela.Controls.Add($topo)
if ($imagemIcone) {
  $figura = New-Object System.Windows.Forms.PictureBox
  $figura.SetBounds(24, 22, 48, 48)
  $figura.SizeMode = 'Zoom'
  $figura.Image = $imagemIcone
  $topo.Controls.Add($figura)
}
$nome = New-Object System.Windows.Forms.Label
$nome.Text = 'Robô de impressão'
$nome.Font = New-Object System.Drawing.Font($fonte, 15, [System.Drawing.FontStyle]::Bold)
$nome.ForeColor = [System.Drawing.Color]::White
$nome.SetBounds(86, 20, 330, 32)
$topo.Controls.Add($nome)
$marca = New-Object System.Windows.Forms.Label
$marca.Text = 'Quadra Rápida'
$marca.ForeColor = Cor 203 242 61
$marca.SetBounds(88, 52, 330, 22)
$topo.Controls.Add($marca)

$instrucao = New-Object System.Windows.Forms.Label
$instrucao.Text = "Na gestão da arena, abra Configuração › Impressão e clique em Baixar robô ou Gerar código.`n`nDigite aqui o código de 6 números:"
$instrucao.SetBounds(28, 110, 384, 80)
$janela.Controls.Add($instrucao)

$campo = New-Object System.Windows.Forms.TextBox
$campo.Font = New-Object System.Drawing.Font('Consolas', 26, [System.Drawing.FontStyle]::Bold)
$campo.TextAlign = 'Center'
$campo.MaxLength = 9
$campo.SetBounds(100, 192, 240, 50)
$janela.Controls.Add($campo)

$mensagem = New-Object System.Windows.Forms.Label
$mensagem.ForeColor = Cor 220 38 38
$mensagem.TextAlign = 'MiddleCenter'
$mensagem.SetBounds(28, 248, 384, 44)
$janela.Controls.Add($mensagem)

$botao = New-Object System.Windows.Forms.Button
$botao.Text = 'Ligar este computador'
$botao.Font = New-Object System.Drawing.Font($fonte, 11, [System.Drawing.FontStyle]::Bold)
$botao.FlatStyle = 'Flat'
$botao.FlatAppearance.BorderSize = 0
$botao.BackColor = Cor 75 59 255
$botao.ForeColor = [System.Drawing.Color]::White
$botao.Cursor = [System.Windows.Forms.Cursors]::Hand
$botao.SetBounds(100, 298, 240, 46)
$janela.Controls.Add($botao)
$janela.AcceptButton = $botao

$rodape = New-Object System.Windows.Forms.Label
$rodape.Text = 'Computador: ' + $env:COMPUTERNAME
$rodape.ForeColor = Cor 100 106 120
$rodape.Font = New-Object System.Drawing.Font($fonte, 8.5)
$rodape.TextAlign = 'MiddleCenter'
$rodape.SetBounds(28, 356, 384, 24)
$janela.Controls.Add($rodape)

$script:pronto = $false
$botao.add_Click({
  if ($script:pronto) { $janela.Close(); return }
  $codigo = ($campo.Text -replace '\D', '')
  if ($codigo.Length -ne 6) { $mensagem.ForeColor = Cor 220 38 38; $mensagem.Text = 'O código tem 6 números. Confira na gestão da arena.'; $campo.Focus(); return }
  $botao.Enabled = $false; $campo.Enabled = $false
  $mensagem.ForeColor = Cor 75 59 255; $mensagem.Text = 'Ligando este computador à arena...'
  [System.Windows.Forms.Application]::DoEvents()
  try {
    Instalar $codigo
    Registrar 'Computador ligado à arena.'
    $script:pronto = $true
    $campo.Visible = $false
    $instrucao.Text = "Pronto! Este computador está ligado à arena.`n`nVolte à gestão, em Configuração › Impressão, escolha a impressora de cada destino e clique em Imprimir teste.`n`nO ícone da impressora fica ao lado do relógio do Windows e o robô liga sozinho junto com o computador."
    $instrucao.SetBounds(28, 110, 384, 170)
    $mensagem.Text = ''
    $botao.Text = 'Concluir'
    $botao.BackColor = Cor 22 163 74
    $botao.Enabled = $true; $botao.Focus()
  } catch {
    $mensagem.ForeColor = Cor 220 38 38
    $mensagem.Text = 'Não foi possível ligar: ' + $_.Exception.Message
    Registrar ('Pareamento falhou: ' + $_.Exception.Message)
    $botao.Enabled = $true; $campo.Enabled = $true; $campo.SelectAll(); $campo.Focus()
  }
})
$janela.add_Shown({ $janela.TopMost = $false; $janela.Activate(); $campo.Focus() })
Registrar 'Janela aberta.'
[void]$janela.ShowDialog()
} catch {
  Registrar ('Erro na janela: ' + $_.Exception.Message + ' | ' + $_.InvocationInfo.PositionMessage)
  Aviso ('O instalador encontrou um erro: ' + $_.Exception.Message + "`n`nDetalhes em: " + $ArquivoLog) 'Error'
  exit 1
}
