# Arreglo para algunas Mac: Python no logra leer la versión de macOS
# (platform.mac_ver() devuelve vacío) y pip falla. Aquí se completa con sw_vers.
# El instalador de Mac lo copia dentro de .venv junto a arreglo_mac.pth,
# que hace que Python lo cargue siempre al arrancar.
import platform
import subprocess

_mac_ver_original = platform.mac_ver


def _mac_ver(release="", versioninfo=("", "", ""), machine=""):
    r = _mac_ver_original(release, versioninfo, machine)
    if r[0] and r[0].split(".")[0].isdigit():
        return r
    v = ""
    try:
        v = subprocess.run(["/usr/bin/sw_vers", "-productVersion"],
                           capture_output=True, text=True, timeout=5).stdout.strip()
    except Exception:
        pass
    if not v or not v.split(".")[0].isdigit():
        v = "14.0"
    return (v, r[1], r[2] or platform.machine())


platform.mac_ver = _mac_ver
