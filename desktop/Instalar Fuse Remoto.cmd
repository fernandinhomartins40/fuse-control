@echo off
rem Instala o Fuse Remoto (liga este computador ao painel Fuse Control).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1" %*
pause
