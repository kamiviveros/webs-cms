@echo off
REM Instalador del Agente Editor de Video para Windows. Doble clic para ejecutarlo.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0herramientas\instalar-windows.ps1"
pause
