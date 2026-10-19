@echo off
rem Liga a demonstracao do Quadra Rapida (http://127.0.0.1:3100). Ela continua no ar mesmo fechando esta janela.
cd /d "%~dp0"
node scripts\demo-control.mjs start
if not errorlevel 1 start "" http://127.0.0.1:3100
pause
