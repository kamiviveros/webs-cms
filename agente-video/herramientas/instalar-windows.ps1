# Instalador del Agente Editor de Video para Windows.
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

function Refrescar-Path {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
              [Environment]::GetEnvironmentVariable("Path", "User")
}

Write-Host ""
Write-Host "=================================================="
Write-Host "  Instalando el Agente Editor de Video (Windows)"
Write-Host "=================================================="
Write-Host ""

if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
  Write-Host "No encuentro 'winget'. Actualiza 'App Installer' desde la Microsoft Store y vuelve a intentarlo."
  exit 1
}

Write-Host "-> Instalando ffmpeg, Python y Git..."
$paquetes = @("Gyan.FFmpeg", "Python.Python.3.12", "Git.Git")
foreach ($p in $paquetes) {
  winget install -e --id $p --accept-source-agreements --accept-package-agreements --silent
}
Refrescar-Path

Write-Host "-> Preparando el agente..."
$py = "py"
if (-not (Get-Command py -ErrorAction SilentlyContinue)) { $py = "python" }
& $py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip | Out-Null
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

.\.venv\Scripts\python.exe herramientas\editor.py sonidos
Write-Host "-> Descargando el modelo de transcripcion (una sola vez, ~500 MB)..."
.\.venv\Scripts\python.exe -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8')"

if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
  Write-Host "-> Instalando Claude Code..."
  Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression
}

Refrescar-Path
.\.venv\Scripts\python.exe herramientas\editor.py verificar

Write-Host ""
Write-Host "Listo. Ahora:"
Write-Host "  1. Abre 'Terminal' o 'PowerShell', escribe:  cd `"$(Get-Location)`"  y luego:  claude"
Write-Host "  2. Inicia sesion con tu cuenta de Claude (la primera vez)."
Write-Host "  3. Pon tu video en la carpeta 'entrada' y escribe: Hola"
