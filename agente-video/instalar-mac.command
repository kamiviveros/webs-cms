#!/bin/bash
# Instalador del Agente Editor de Video para Mac. Doble clic para ejecutarlo.
set -e
cd "$(dirname "$0")"
echo ""
echo "=============================================="
echo "  Instalando el Agente Editor de Video (Mac)"
echo "=============================================="
echo ""

# 1. Homebrew (gestor de programas de Mac)
if ! command -v brew >/dev/null 2>&1; then
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do [ -x "$b" ] && eval "$("$b" shellenv)"; done
fi
if ! command -v brew >/dev/null 2>&1; then
  echo "→ Instalando Homebrew (te pedirá la contraseña de tu Mac)..."
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do [ -x "$b" ] && eval "$("$b" shellenv)"; done
fi

# 2. ffmpeg (motor de video) y Python
echo "→ Instalando ffmpeg y Python..."
brew install ffmpeg python@3.12

# 3. Entorno de Python del agente (con uv, que funciona también en macOS nuevos)
echo "→ Preparando el agente..."
if [ ! -x "$HOME/.local/bin/uv" ] && ! command -v uv >/dev/null 2>&1; then
  curl -LsSf https://astral.sh/uv/install.sh | sh
fi
UV="$(command -v uv || echo "$HOME/.local/bin/uv")"
if ! .venv/bin/python -c "import numpy, faster_whisper" >/dev/null 2>&1; then
  rm -rf .venv
  "$UV" venv --python 3.12 .venv
  "$UV" pip install --python .venv/bin/python -r requirements.txt
fi
chmod +x editor

# 4. Efectos de sonido y modelo de transcripción
.venv/bin/python herramientas/editor.py sonidos
echo "→ Descargando el modelo de transcripción (una sola vez, ~500 MB)..."
.venv/bin/python -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8')"

# 5. Claude Code
if ! command -v claude >/dev/null 2>&1 && [ ! -x "$HOME/.local/bin/claude" ]; then
  echo "→ Instalando Claude Code..."
  curl -fsSL https://claude.ai/install.sh | bash
fi

echo ""
./editor verificar
echo ""
echo "✅ ¡Listo! Ahora:"
echo "   1. Abre la app Terminal, escribe:  cd \"$(pwd)\"  y luego:  claude"
echo "   2. Inicia sesión con tu cuenta de Claude (la primera vez)."
echo "   3. Pon tu video en la carpeta 'entrada' y escribe: Hola"
echo ""
read -r -p "Presiona Enter para cerrar..."
