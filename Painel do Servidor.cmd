@echo off
rem Abre o Painel do Servidor do Quadra Rapida (pede permissao de Administrador)
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0scripts\painel-servidor.ps1"
