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

# 3. Entorno de Python del agente
PY="$(brew --prefix python@3.12)/bin/python3.12"
# En algunas Mac, pip falla al leer la versión de macOS para usar los
# certificados del sistema; esto le hace usar sus propios certificados.
export PIP_USE_DEPRECATED=legacy-certs
echo "→ Preparando el agente..."
if ! .venv/bin/python -m pip --version >/dev/null 2>&1; then
  rm -rf .venv
  "$PY" -m venv --without-pip .venv
  # Arreglo para Mac donde Python no lee bien la versión de macOS.
  SP="$(.venv/bin/python -c 'import sysconfig; print(sysconfig.get_paths()["purelib"])')"
  cp herramientas/arreglo_mac.py "$SP/"
  echo "import arreglo_mac" > "$SP/arreglo_mac.pth"
  if ! .venv/bin/python -m ensurepip --upgrade; then
    echo "→ Reintentando de otra forma..."
    curl -fsSL https://bootstrap.pypa.io/get-pip.py -o "$TMPDIR/get-pip.py"
    .venv/bin/python "$TMPDIR/get-pip.py"
  fi
fi
.venv/bin/python -m pip install --upgrade pip >/dev/null
.venv/bin/python -m pip install -r requirements.txt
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
