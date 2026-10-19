@echo off
rem Desliga a demonstracao do Quadra Rapida.
cd /d "%~dp0"
node scripts\demo-control.mjs stop
pause
