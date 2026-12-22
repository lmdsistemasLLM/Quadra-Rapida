@echo off
rem Instala o robo de impressao do Quadra Rapida neste computador.
if not exist "%~dp0instalar.ps1" (
  echo.
  echo  Extraia a pasta antes de instalar.
  echo  Clique com o botao direito no arquivo QuadraRapida-Impressao.zip, escolha "Extrair tudo"
  echo  e de dois cliques no Instalar.cmd que fica dentro da pasta extraida.
  echo.
  pause
  exit /b 1
)
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0instalar.ps1"
