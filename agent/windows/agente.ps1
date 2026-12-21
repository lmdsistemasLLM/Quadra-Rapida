# Robô de impressão do Quadra Rápida (Windows).
# Busca a fila de impressão da arena e manda as vias direto para a impressora térmica (USB ou rede), sem janela de impressão.
# Fica ao lado do relógio do Windows. Registros em %LOCALAPPDATA%\QuadraRapidaImpressao\agente.log.
$ErrorActionPreference = 'Stop'
$Versao = '1.3.0'
$Pasta = Join-Path $env:LOCALAPPDATA 'QuadraRapidaImpressao'
$ArquivoConfig = Join-Path $Pasta 'config.json'
$ArquivoLog = Join-Path $Pasta 'agente.log'

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Security
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# Um robô por usuário do Windows.
$criado = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\QuadraRapidaImpressao', [ref]$criado)
if (-not $criado) { exit }

function Registrar([string]$texto) {
  try {
    if ((Test-Path $ArquivoLog) -and (Get-Item $ArquivoLog).Length -gt 1MB) { Move-Item $ArquivoLog ($ArquivoLog + '.antigo') -Force }
    Add-Content -Path $ArquivoLog -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $texto) -Encoding UTF8
  } catch { }
}

# Impressão RAW pelo spooler do Windows (impressora USB instalada no Windows).
if (-not ('QrRawPrinter' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class QrRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }
  [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool OpenPrinter(string name, out IntPtr handle, IntPtr defaults);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr handle);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool StartDocPrinter(IntPtr handle, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFO info);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr handle, IntPtr buffer, int count, out int written);
  public static void Send(string printer, string title, byte[] bytes) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("Impressora nao encontrada no Windows: " + printer);
    try {
      DOCINFO info = new DOCINFO(); info.pDocName = title; info.pDataType = "RAW";
      if (!StartDocPrinter(h, 1, info)) throw new Exception("A impressora recusou o documento.");
      try {
        StartPagePrinter(h);
        IntPtr p = Marshal.AllocCoTaskMem(bytes.Length);
        try {
          Marshal.Copy(bytes, 0, p, bytes.Length);
          int written;
          if (!WritePrinter(h, p, bytes.Length, out written) || written != bytes.Length) throw new Exception("A impressora nao recebeu a via inteira.");
        } finally { Marshal.FreeCoTaskMem(p); }
        EndPagePrinter(h);
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
'@
}

function Ler-Config {
  if (-not (Test-Path $ArquivoConfig)) { return $null }
  $c = Get-Content $ArquivoConfig -Raw -Encoding UTF8 | ConvertFrom-Json
  $bytes = [Convert]::FromBase64String($c.tokenProtegido)
  $c | Add-Member -NotePropertyName token -NotePropertyValue ([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, 'CurrentUser'))) -Force
  return $c
}

function Chamar([string]$metodo, [string]$caminho, $corpo) {
  $opcoes = @{ Method = $metodo; Uri = ($Config.server.TrimEnd('/') + $caminho); Headers = @{ Authorization = ('Bearer ' + $Config.token) }; TimeoutSec = 15; UseBasicParsing = $true }
  if ($null -ne $corpo) { $opcoes.Body = [Text.Encoding]::UTF8.GetBytes(($corpo | ConvertTo-Json -Depth 5 -Compress)); $opcoes.ContentType = 'application/json; charset=utf-8' }
  return Invoke-RestMethod @opcoes
}

# Tira acentos: as térmicas usam tabelas de caracteres diferentes; sem acento sai legível em todas.
function Sem-Acento([string]$texto) {
  $n = $texto.Normalize([Text.NormalizationForm]::FormD)
  $sb = New-Object Text.StringBuilder
  foreach ($ch in $n.ToCharArray()) {
    $cat = [Globalization.CharUnicodeInfo]::GetUnicodeCategory($ch)
    if ($cat -ne [Globalization.UnicodeCategory]::NonSpacingMark) {
      $code = [int]$ch
      if ($code -lt 128) { [void]$sb.Append($ch) } elseif ($ch -eq [char]0x00BA) { [void]$sb.Append('.') } elseif ($ch -eq [char]0x00AA) { [void]$sb.Append('a') } elseif ($ch -eq [char]0x00B0) { [void]$sb.Append('o') } elseif ($ch -eq [char]0x00B7) { [void]$sb.Append('-') } else { [void]$sb.Append('?') }
    }
  }
  return $sb.ToString()
}

# Monta os bytes ESC/POS de uma via: as linhas já vêm cortadas na largura da bobina.
function Montar-Via($via) {
  $b = New-Object System.Collections.Generic.List[byte]
  $b.AddRange([byte[]](0x1B, 0x40))
  foreach ($linha in $via.lines) {
    if ($linha.img) {
      # Logo: imagem de 1 bit centralizada (GS v 0).
      $dados = [Convert]::FromBase64String([string]$linha.img.d)
      $xb = [int]$linha.img.w / 8; $alt = [int]$linha.img.h
      $b.AddRange([byte[]](0x1B, 0x61, 0x01, 0x1D, 0x76, 0x30, 0x00, ($xb -band 255), ($xb -shr 8), ($alt -band 255), ($alt -shr 8)))
      $b.AddRange($dados)
      $b.AddRange([byte[]](0x1B, 0x61, 0x00))
      continue
    }
    $negrito = [bool]$linha.b; $grande = [bool]$linha.big
    if ($negrito) { $b.AddRange([byte[]](0x1B, 0x45, 0x01)) }
    if ($grande) { $b.AddRange([byte[]](0x1D, 0x21, 0x11)) }
    $b.AddRange([Text.Encoding]::ASCII.GetBytes((Sem-Acento ([string]$linha.s))))
    $b.Add(0x0A)
    if ($grande) { $b.AddRange([byte[]](0x1D, 0x21, 0x00)) }
    if ($negrito) { $b.AddRange([byte[]](0x1B, 0x45, 0x00)) }
  }
  $b.AddRange([byte[]](0x1B, 0x64, 0x04, 0x1D, 0x56, 0x42, 0x00))
  return $b.ToArray()
}

function Enviar-Para-Impressora([string]$impressora, [string]$titulo, [byte[]]$bytes) {
  # Impressora de rede: 192.168.0.50 ou 192.168.0.50:9100.
  if ($impressora -match '^(\d{1,3}(\.\d{1,3}){3})(:(\d{1,5}))?$') {
    $porta = 9100; if ($Matches[4]) { $porta = [int]$Matches[4] }
    $cliente = New-Object System.Net.Sockets.TcpClient
    try {
      $tentativa = $cliente.BeginConnect($Matches[1], $porta, $null, $null)
      if (-not $tentativa.AsyncWaitHandle.WaitOne(5000)) { throw "A impressora de rede $impressora nao respondeu." }
      $cliente.EndConnect($tentativa)
      $fluxo = $cliente.GetStream(); $fluxo.Write($bytes, 0, $bytes.Length); $fluxo.Flush()
    } finally { $cliente.Close() }
    return
  }
  [QrRawPrinter]::Send($impressora, $titulo, $bytes)
}

function Impressoras-Do-Windows {
  try { return @(Get-Printer | Select-Object -ExpandProperty Name) } catch { }
  try { return @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters) } catch { return @() }
}

# ---------- bandeja do Windows ----------
$Config = Ler-Config
$icone = New-Object System.Windows.Forms.NotifyIcon
$icone.Icon = [System.Drawing.SystemIcons]::Application
$icone.Visible = $true
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$itemEstado = $menu.Items.Add('Ligando...'); $itemEstado.Enabled = $false
$itemArena = $menu.Items.Add('Abrir a gestão da arena')
$itemLog = $menu.Items.Add('Ver registros')
[void]$menu.Items.Add('-')
$itemSair = $menu.Items.Add('Fechar o robô')
$icone.ContextMenuStrip = $menu
$itemArena.add_Click({ if ($Config) { Start-Process ($Config.server.TrimEnd('/') + '/conta') } })
$itemLog.add_Click({ if (Test-Path $ArquivoLog) { Start-Process notepad.exe $ArquivoLog } })
$itemSair.add_Click({ $icone.Visible = $false; [System.Windows.Forms.Application]::Exit() })

function Estado([string]$texto) {
  $itemEstado.Text = $texto
  $curto = 'Quadra Rápida Impressão: ' + $texto; if ($curto.Length -gt 63) { $curto = $curto.Substring(0, 63) }
  $icone.Text = $curto
}

$script:ocupado = $false
$script:ultimoOla = [datetime]::MinValue
$script:avisouOffline = $false
$script:impressas = 0

$relogio = New-Object System.Windows.Forms.Timer
$relogio.Interval = 3000
$relogio.add_Tick({
  if ($script:ocupado) { return }
  $script:ocupado = $true
  try {
    if (-not $Config) { Estado 'não pareado. Rode o instalador de novo.'; $relogio.Interval = 60000; return }
    if (((Get-Date) - $script:ultimoOla).TotalSeconds -ge 60) {
      $ola = Chamar 'POST' '/api/print-agent/hello' @{ version = $Versao; printers = @(Impressoras-Do-Windows) }
      $script:ultimoOla = Get-Date
      if ($ola.poll) { $relogio.Interval = [Math]::Max(2, [int]$ola.poll) * 1000 }
    }
    # A lista vem como um objeto só no PowerShell; o ForEach-Object separa cada via.
    $vias = @(Chamar 'GET' '/api/print-agent/jobs' $null | ForEach-Object { $_ })
    foreach ($via in $vias) {
      if ($null -eq $via -or -not $via.id) { continue }
      try {
        # O servidor manda os bytes prontos (acentos, logo, corte); Montar-Via fica de reserva.
        if ($via.raw) { $bytes = [Convert]::FromBase64String([string]$via.raw) } else { $bytes = Montar-Via $via }
        Enviar-Para-Impressora $via.printer $via.title $bytes
        [void](Chamar 'POST' ('/api/print-agent/jobs/' + $via.id) @{ ok = $true })
        $script:impressas++
        Registrar ('Impresso: ' + $via.title + ' -> ' + $via.printer)
      } catch {
        $erro = $_.Exception.Message
        Registrar ('Falhou: ' + $via.title + ' -> ' + $via.printer + ': ' + $erro)
        try { [void](Chamar 'POST' ('/api/print-agent/jobs/' + $via.id) @{ ok = $false; error = $erro }) } catch { }
        $icone.ShowBalloonTip(5000, 'Impressão falhou', ($via.printer + ': ' + $erro), [System.Windows.Forms.ToolTipIcon]::Warning)
      }
    }
    Estado ('online · ' + $script:impressas + ' vias impressas')
    $script:avisouOffline = $false
  } catch {
    $codigo = 0; try { $codigo = [int]$_.Exception.Response.StatusCode } catch { }
    if ($codigo -eq 401) {
      Estado 'desligado da arena. Pareie de novo.'; $relogio.Interval = 60000
      if (-not $script:avisouOffline) { $icone.ShowBalloonTip(8000, 'Robô desligado da arena', 'Gere um código em Configuração › Impressão e rode o instalador de novo.', [System.Windows.Forms.ToolTipIcon]::Warning); $script:avisouOffline = $true }
    } else {
      Estado 'sem internet. Tentando de novo...'
      if (-not $script:avisouOffline) { Registrar ('Sem contato com o servidor: ' + $_.Exception.Message); $script:avisouOffline = $true }
    }
  } finally { $script:ocupado = $false }
})
Estado 'ligando...'
Registrar ('Robô ' + $Versao + ' iniciado.')
$relogio.Start()
[System.Windows.Forms.Application]::Run()
$relogio.Stop(); $icone.Dispose(); $mutex.ReleaseMutex()
