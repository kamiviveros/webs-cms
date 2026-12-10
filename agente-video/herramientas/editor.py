#!/usr/bin/env python3
"""
Motor del Agente Editor de Video (multicliente).

Claude Code usa estos comandos (a través del lanzador ./editor) para editar
videos verticales y horizontales: hablados a cámara, con voz en off o tomas sin
voz. Transcribe, propone cortes, corta, agrega subtítulos y textos con la marca
de cada cliente, gráficos animados, imágenes y clips de apoyo, música y
efectos de sonido, y renderiza en alta calidad.

Ver README.md para la lista de comandos.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import shutil
import subprocess
import sys
import unicodedata
import urllib.parse
import urllib.request
import wave
from functools import lru_cache
from pathlib import Path

import numpy as np

RAIZ = Path(__file__).resolve().parent.parent
TRABAJO = RAIZ / "trabajo"
ENTREGA = RAIZ / "entrega"
CLIENTES = RAIZ / "clientes"
SONIDOS_DIR = RAIZ / "herramientas" / "sonidos"
CONFIG = RAIZ / "config.json"

MULETILLAS = {
    "eh", "ehh", "eeh", "ehm", "em", "emm", "mm", "mmm", "hmm", "hm", "mhm",
    "ah", "aah", "ahh", "uh", "uhm", "um", "umm", "eeeh",
}

FORMATOS = {"9:16": (1080, 1920), "1:1": (1080, 1080), "4:5": (1080, 1350), "16:9": (1920, 1080)}
EXT_VIDEO = {".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi"}
EXT_AUDIO = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}
EXT_IMAGEN = {".jpg", ".jpeg", ".png", ".webp"}

MARCA_POR_DEFECTO = {
    "nombre": "Mi Marca",
    "logo": None,
    "logo_posicion": "arriba-izquierda",
    "colores": {
        "texto": "#FFFFFF",
        "resaltado": "#FFD400",
        "acento": "#FF3B5C",
        "borde": "#000000",
        "caja": "#111111",
    },
    "fuente": "Montserrat",
    "mayusculas": True,
    "estilo": "animado",
    "subtitulos_estilo": "resaltado",
    "palabras_por_linea": 3,
    "formato": "9:16",
    "sonidos": True,
    "volumen_sonidos": 0.35,
    "calidad": "alta",
    "idioma": "es",
    "modelo_transcripcion": "small",
}

USER_AGENT = "agente-video/1.0"


# ----------------------------------------------------------------- utilidades

def fallar(msg: str) -> None:
    print(f"\n❌ {msg}", file=sys.stderr)
    sys.exit(1)


def ejecutar(cmd: list[str], silencioso: bool = True) -> subprocess.CompletedProcess:
    r = subprocess.run(cmd, cwd=RAIZ, capture_output=silencioso, text=True,
                       encoding="utf-8", errors="replace")
    if r.returncode != 0:
        detalle = (r.stderr or "")[-2500:] if silencioso else ""
        fallar(f"Falló el comando: {' '.join(cmd[:3])} ...\n{detalle}")
    return r


def revisar_ffmpeg() -> None:
    for prog in ("ffmpeg", "ffprobe"):
        if shutil.which(prog) is None:
            fallar(f"No encuentro '{prog}'. Ejecuta el instalador o instala ffmpeg.")


@lru_cache(maxsize=1)
def tiene_zscale() -> bool:
    r = subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True)
    return " zscale " in r.stdout


def slug(texto: str) -> str:
    t = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    t = re.sub(r"[^a-zA-Z0-9]+", "-", t).strip("-").lower()
    return t or "video"


def normalizar_palabra(w: str) -> str:
    t = unicodedata.normalize("NFKD", w.lower()).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]", "", t)


def leer_json(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def escribir_json(p: Path, data) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def rel(p: Path) -> str:
    """Ruta relativa a la raíz con barras normales (evita problemas en Windows con ffmpeg)."""
    p = Path(p).resolve()
    try:
        return p.relative_to(RAIZ).as_posix()
    except ValueError:
        return p.as_posix()


def carpeta(nombre: str) -> Path:
    d = TRABAJO / slug(Path(nombre).stem if "." in nombre else nombre)
    if not d.exists():
        fallar(f"No existe trabajo/{d.name}. Primero ejecuta: ./editor preparar entrada/<video>")
    return d


def fmt_t(s: float) -> str:
    m, s = divmod(max(0.0, s), 60)
    return f"{int(m):02d}:{s:05.2f}"


def par(x: float) -> int:
    return max(2, int(round(x / 2)) * 2)


# ------------------------------------------------------------------ clientes

def lista_clientes() -> list[str]:
    if not CLIENTES.exists():
        return []
    return sorted(p.name for p in CLIENTES.iterdir()
                  if (p / "marca.json").exists() and not p.name.startswith("_"))


def resolver_cliente(nombre: str | None) -> str:
    clientes = lista_clientes()
    if nombre:
        s = slug(nombre)
        if s not in clientes:
            fallar(f"No existe el cliente '{s}'. Clientes: {', '.join(clientes) or '(ninguno)'}. "
                   f"Créalo con: ./editor nuevo-cliente \"{nombre}\"")
        return s
    if len(clientes) == 1:
        return clientes[0]
    if not clientes:
        fallar("NO_HAY_CLIENTES: crea el primero con ./editor nuevo-cliente \"Nombre\" y configura su marca.")
    fallar(f"Hay varios clientes ({', '.join(clientes)}). Indica cuál con --cliente.")
    return ""


def dir_cliente(cliente: str) -> Path:
    return CLIENTES / cliente


def cargar_marca(cliente: str) -> dict:
    p = dir_cliente(cliente) / "marca.json"
    marca = json.loads(json.dumps(MARCA_POR_DEFECTO))
    if p.exists():
        datos = leer_json(p)
        colores = datos.pop("colores", {})
        marca.update(datos)
        marca["colores"].update(colores)
    marca["_dir"] = dir_cliente(cliente)
    marca["_cliente"] = cliente
    return marca


def ruta_cliente(marca: dict, archivo: str | None) -> Path | None:
    if not archivo:
        return None
    for base in (marca["_dir"], RAIZ):
        p = (base / archivo)
        if p.exists():
            return p
    return None


# --------------------------------------------------------------- info de video

def info_video(ruta: Path) -> dict:
    r = ejecutar([
        "ffprobe", "-v", "error", "-print_format", "json",
        "-show_streams", "-show_format", str(ruta),
    ])
    d = json.loads(r.stdout)
    v = next((s for s in d["streams"] if s["codec_type"] == "video"
              and s.get("disposition", {}).get("attached_pic", 0) == 0), None)
    a = next((s for s in d["streams"] if s["codec_type"] == "audio"), None)
    if v is None and a is None:
        fallar("El archivo no tiene ni video ni audio.")
    dur = float(d["format"].get("duration") or 0)
    info = {
        "archivo": rel(ruta),
        "tiene_video": v is not None,
        "tiene_audio": a is not None,
        "duracion": dur,
        "canales_audio": int(a.get("channels", 2)) if a else 0,
        "hdr": None,
    }
    if v is None:
        info.update({"ancho": None, "alto": None, "fps": 30.0, "vertical": True})
        return info

    w, h = int(v["width"]), int(v["height"])
    rot = 0
    for sd in v.get("side_data_list", []) or []:
        if "rotation" in sd:
            rot = int(float(sd["rotation"]))
    if "rotate" in v.get("tags", {}):
        rot = int(v["tags"]["rotate"])
    if abs(rot) % 180 == 90:
        w, h = h, w

    def fraccion(s: str | None) -> float:
        try:
            n, dd = (s or "0/0").split("/")
            return float(n) / float(dd) if float(dd) else 0.0
        except ValueError:
            return 0.0

    r_fps, a_fps = fraccion(v.get("r_frame_rate")), fraccion(v.get("avg_frame_rate"))
    if 5 <= r_fps <= 120 and (not a_fps or abs(r_fps - a_fps) / r_fps < 0.02):
        fps = r_fps
    elif 5 <= a_fps <= 240:
        fps = a_fps
    else:
        fps = 30.0
    comun = min((23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120), key=lambda c: abs(fps - c))
    if abs(fps - comun) < 0.02:
        fps = comun
    trc = v.get("color_transfer")
    info.update({
        "ancho": w, "alto": h, "fps": fps, "vertical": h > w,
        "hdr": trc if trc in ("smpte2084", "arib-std-b67") else None,
    })
    if not dur:
        info["duracion"] = float(v.get("duration") or 0)
    return info


def extraer_audio(video: Path | str, destino: Path, sr: int, canales: int) -> None:
    ejecutar([
        "ffmpeg", "-y", "-v", "error", "-i", str(video), "-vn",
        "-ac", str(canales), "-ar", str(sr), "-c:a", "pcm_s16le", rel(destino),
    ])


def leer_wav(p: Path) -> tuple[np.ndarray, int]:
    with wave.open(str(p), "rb") as f:
        sr, ch, n = f.getframerate(), f.getnchannels(), f.getnframes()
        data = np.frombuffer(f.readframes(n), dtype=np.int16).reshape(-1, ch)
    return data, sr


def escribir_wav(p: Path, data: np.ndarray, sr: int) -> None:
    if data.ndim == 1:
        data = data[:, None]
    with wave.open(str(p), "wb") as f:
        f.setnchannels(data.shape[1])
        f.setsampwidth(2)
        f.setframerate(sr)
        f.writeframes(np.ascontiguousarray(data.astype(np.int16)).tobytes())


# ------------------------------------------------------------- transcripción

def transcribir(video: Path, d: Path, marca: dict, modelo: str | None) -> dict:
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        fallar("Falta la librería de transcripción. Ejecuta el instalador (pip install faster-whisper).")
    wav16 = d / "audio16k.wav"
    nombre_modelo = modelo or marca.get("modelo_transcripcion", "small")
    print(f"🎙️  Transcribiendo con el modelo '{nombre_modelo}' (la primera vez lo descarga)...")
    m = WhisperModel(nombre_modelo, device="auto", compute_type="int8")
    segmentos, _ = m.transcribe(
        str(wav16),
        language=marca.get("idioma", "es"),
        word_timestamps=True,
        vad_filter=False,
        condition_on_previous_text=False,
        # Ayuda a que Whisper escriba las muletillas en vez de omitirlas.
        initial_prompt="Eh, mmm... bueno, o sea, este video es, eh, sobre esto.",
    )
    palabras = []
    for seg in segmentos:
        for w in seg.words or []:
            texto = w.word.strip()
            if not texto:
                continue
            palabras.append({
                "w": texto,
                "inicio": round(float(w.start), 3),
                "fin": round(float(w.end), 3),
                "prob": round(float(w.probability), 3),
            })
            print(f"   {fmt_t(w.start)}  {texto}          ", end="\r")
    print()
    return {"palabras": palabras}


# ----------------------------------------------------------------- cortes

def energia_db(d: Path) -> tuple[np.ndarray, float]:
    """RMS en dBFS cada 10 ms del audio a 16k."""
    data, sr = leer_wav(d / "audio16k.wav")
    x = data[:, 0].astype(np.float32) / 32768.0
    hop = sr // 100
    n = len(x) // hop
    if n == 0:
        return np.array([-90.0]), 0.01
    frames = x[: n * hop].reshape(n, hop)
    rms = np.sqrt((frames ** 2).mean(axis=1) + 1e-12)
    return 20 * np.log10(rms + 1e-9), 0.01


def proponer_cortes(d: Path, umbral_pausa: float = 0.45, margen: float = 0.12) -> list[dict]:
    info = leer_json(d / "info.json")
    pal = leer_json(d / "transcripcion.json")["palabras"]
    if not pal:
        return []
    dur = info["duracion"]
    db, paso = energia_db(d)
    voz_ref = np.percentile(db, 80) if len(db) else -20

    def ruido_en(a: float, b: float) -> float:
        i, j = int(a / paso), max(int(b / paso), int(a / paso) + 1)
        seg = db[i:j]
        if len(seg) == 0:
            return 0.0
        return float((seg > voz_ref - 18).mean())

    cortes: list[dict] = []

    def agregar(a, b, motivo, texto=""):
        a, b = max(0.0, a), min(dur, b)
        if b - a >= 0.08:
            cortes.append({"inicio": round(a, 3), "fin": round(b, 3), "motivo": motivo, "texto": texto})

    if pal[0]["inicio"] - margen > 0.25:
        agregar(0, pal[0]["inicio"] - margen, "silencio al inicio")
    if dur - (pal[-1]["fin"] + margen * 2) > 0.25:
        agregar(pal[-1]["fin"] + margen * 2, dur, "silencio al final")

    for i, w in enumerate(pal):
        n = normalizar_palabra(w["w"])
        if n in MULETILLAS:
            agregar(w["inicio"] - 0.03, w["fin"] + 0.03, "muletilla", w["w"])
        if i + 1 < len(pal):
            sig = pal[i + 1]
            if len(n) > 2 and n == normalizar_palabra(sig["w"]) and sig["inicio"] - w["fin"] < 0.8:
                agregar(w["inicio"] - 0.02, sig["inicio"] - 0.02, "palabra repetida", f'{w["w"]} {sig["w"]}')
            hueco = sig["inicio"] - w["fin"]
            if hueco > umbral_pausa:
                a, b = w["fin"] + margen, sig["inicio"] - margen
                if b - a > 0.15:
                    motivo = "pausa"
                    if ruido_en(a, b) > 0.3:
                        motivo = "sonido sin palabras (¿muletilla/respiración?)"
                    agregar(a, b, motivo)

    return unir_cortes(cortes)


def unir_cortes(cortes: list[dict]) -> list[dict]:
    cortes = sorted(cortes, key=lambda c: c["inicio"])
    unidos: list[dict] = []
    for c in cortes:
        if unidos and c["inicio"] <= unidos[-1]["fin"] + 0.05:
            u = unidos[-1]
            u["fin"] = max(u["fin"], c["fin"])
            if c["motivo"] not in u["motivo"]:
                u["motivo"] += " + " + c["motivo"]
            if c.get("texto"):
                u["texto"] = (u.get("texto", "") + " " + c["texto"]).strip()
        else:
            unidos.append(dict(c))
    for k, c in enumerate(unidos, 1):
        c["id"] = k
    return unidos


def tabla_cortes(cortes: list[dict]) -> str:
    if not cortes:
        return "No hay cortes propuestos."
    filas = ["  #  | desde    | hasta    | dura  | motivo / texto", "-" * 72]
    total = 0.0
    for c in cortes:
        dur = c["fin"] - c["inicio"]
        total += dur
        txt = f' "{c["texto"]}"' if c.get("texto") else ""
        filas.append(f'{c["id"]:>4} | {fmt_t(c["inicio"])} | {fmt_t(c["fin"])} | {dur:4.1f}s | {c["motivo"]}{txt}')
    filas.append("-" * 72)
    filas.append(f"Total a quitar: {total:.1f} s")
    return "\n".join(filas)


def texto_con_tiempos(pal: list[dict], pausa: float = 0.5) -> str:
    if not pal:
        return "(sin voz: no hay palabras transcritas)"
    lineas, actual, ini = [], [], 0
    for i, w in enumerate(pal):
        if not actual:
            ini = i
        actual.append(w["w"])
        fin_frase = w["w"].rstrip().endswith((".", "?", "!", "…"))
        hueco = (pal[i + 1]["inicio"] - w["fin"]) if i + 1 < len(pal) else 99
        if fin_frase or hueco > pausa or len(actual) >= 16:
            lineas.append(
                f"[{fmt_t(pal[ini]['inicio'])}–{fmt_t(w['fin'])}] (#{ini}–#{i}) " + " ".join(actual)
            )
            actual = []
    return "\n".join(lineas)


# -------------------------------------------------------------- aplicar cortes

def segmentos_a_mantener(dur: float, cortes: list[dict], fps: float) -> list[tuple[float, float]]:
    seg, t = [], 0.0
    for c in sorted(cortes, key=lambda c: c["inicio"]):
        if c["inicio"] > t:
            seg.append((t, c["inicio"]))
        t = max(t, c["fin"])
    if t < dur:
        seg.append((t, dur))
    # ajustar a la rejilla de fotogramas para que audio y video queden sincronizados
    out = []
    for a, b in seg:
        fa, fb = round(a * fps), math.floor(b * fps + 1e-6)
        if fb - fa >= 2:
            out.append((fa / fps, fb / fps))
    return out


def remapear(pal: list[dict], segs: list[tuple[float, float]]) -> list[dict]:
    out, base = [], 0.0
    for a, b in segs:
        for w in pal:
            centro = (w["inicio"] + w["fin"]) / 2
            if a <= centro < b:
                ni = base + max(w["inicio"], a) - a
                nf = base + min(w["fin"], b) - a
                out.append({**w, "inicio": round(ni, 3), "fin": round(nf, 3)})
        base += b - a
    return out


def medidas_salida(info: dict, formato: str) -> tuple[int, int, str | None]:
    """Devuelve (ancho, alto, filtro de recorte/escala) para el formato pedido."""
    if formato == "original":
        if not info["tiene_video"]:
            formato = "9:16"
        else:
            return par(info["ancho"]), par(info["alto"]), None
    if formato not in FORMATOS:
        fallar(f"Formato desconocido '{formato}'. Usa: original, {', '.join(FORMATOS)}.")
    W, H = FORMATOS[formato]
    if not info["tiene_video"]:
        return W, H, None
    w, h = info["ancho"], info["alto"]
    # Tamaño del recorte; si da para 4K, se entrega en 4K (no se pierde resolución)
    cw = min(w, h * W / H)
    k = 2 if cw >= W * 2 * 0.95 else 1
    return W * k, H * k, formato


def filtro_formato(info: dict, W: int, H: int, centro_x: float, centro_y: float) -> list[str]:
    w, h = info["ancho"], info["alto"]
    objetivo = W / H
    actual = w / h
    f = []
    if abs(actual - objetivo) > 0.01:
        if actual > objetivo:
            cw, ch = par(h * objetivo), h
        else:
            cw, ch = w, par(w / objetivo)
        x = int(min(max(0, (w - cw) * centro_x), w - cw))
        y = int(min(max(0, (h - ch) * centro_y), h - ch))
        f.append(f"crop={cw}:{ch}:{x}:{y}")
        w, h = cw, ch
    if (w, h) != (W, H):
        f.append(f"scale={W}:{H}:flags=lanczos")
    return f


def filtro_hdr(info: dict) -> list[str]:
    """Convierte HDR (iPhone, Android) a SDR para que no se vea lavado en redes."""
    if not info.get("hdr"):
        return []
    if not tiene_zscale():
        # Plan B sin zscale (p. ej. el ffmpeg de Homebrew): conversión de color
        # aproximada. Va muy bien con HLG (iPhone); en PQ puede quedar algo plano.
        if info["hdr"] != "arib-std-b67":
            print("⚠️  Video HDR (PQ): conversión aproximada, revisa los colores en la vista previa.")
        return ["format=yuv420p10le",
                "colorspace=all=bt709:iall=bt2020:itrc=bt2020-10:fast=0:format=yuv420p",
                "eq=saturation=1.08"]
    tin = info["hdr"]
    return [
        f"zscale=tin={tin}:min=bt2020nc:pin=bt2020:rin=tv:t=linear:npl=203",
        "format=gbrpf32le", "zscale=p=bt709",
        "tonemap=tonemap=hable:desat=0",
        "zscale=t=bt709:m=bt709:r=tv",
    ]


def cmd_cortar(args) -> None:
    revisar_ffmpeg()
    d = carpeta(args.nombre)
    info = leer_json(d / "info.json")
    marca = cargar_marca(info["cliente"])
    cortes = leer_json(d / "cortes_propuestos.json") if (d / "cortes_propuestos.json").exists() else []
    if args.aprobar == "ninguno":
        aprobados = []
    elif args.aprobar == "todos":
        aprobados = list(cortes)
    else:
        ids = parse_ids(args.aprobar)
        aprobados = [c for c in cortes if c["id"] in ids]
    if args.excluir:
        ex = parse_ids(args.excluir)
        aprobados = [c for c in aprobados if c["id"] not in ex]
    escribir_json(d / "cortes_aprobados.json", aprobados)

    fps = info["fps"]
    segs = segmentos_a_mantener(info["duracion"], aprobados, fps)
    if not segs:
        fallar("Los cortes eliminan todo el video.")
    formato = args.formato or ("9:16" if args.vertical else marca.get("formato", "9:16"))
    W, H, _ = medidas_salida(info, formato)
    print(f"✂️  Aplicando {len(aprobados)} cortes → {len(segs)} tramos · formato {formato} ({W}x{H})...")

    # Audio: cortar en numpy con micro-fundidos de 8 ms para evitar clics
    sr = 48000
    canales = 2 if info["canales_audio"] >= 2 else 1
    if info["tiene_audio"]:
        wav = d / "audio48k.wav"
        extraer_audio(RAIZ / info["archivo"], wav, sr, canales)
        audio, _ = leer_wav(wav)
    else:
        audio = np.zeros((int(info["duracion"] * sr) + sr, 2), np.int16)
    fade = int(0.008 * sr)
    rampa = np.linspace(0, 1, fade, dtype=np.float32)[:, None]
    partes = []
    for a, b in segs:
        p = audio[int(round(a * sr)): int(round(b * sr))].astype(np.float32)
        if len(p) > 2 * fade:
            p[:fade] *= rampa
            p[-fade:] *= rampa[::-1]
        esperado = int(round((b - a) * sr))
        if len(p) < esperado:
            p = np.vstack([p, np.zeros((esperado - len(p), p.shape[1]), np.float32)])
        partes.append(p[:esperado])
    escribir_wav(d / "audio_cortado.wav", np.concatenate(partes), sr)

    # Video: seleccionar fotogramas de los tramos que se mantienen
    if info["tiene_video"]:
        entrada = ["-i", info["archivo"]]
    else:  # solo audio (voz en off): lienzo de color sobre el que van imágenes y textos
        fondo = marca.get("colores", {}).get("fondo", "#000000").lstrip("#")
        entrada = ["-f", "lavfi", "-i", f"color=c=0x{fondo}:s={W}x{H}:r={fps}:d={info['duracion'] + 1}"]
    medio = 0.5 / fps
    expr = "+".join(f"between(t,{a - medio:.5f},{b - medio:.5f})" for a, b in segs)
    filtros = [f"select='{expr}'", f"setpts=N/({fps}*TB)"]
    if info["tiene_video"]:
        filtros += filtro_hdr(info)
        filtros += filtro_formato(info, W, H, args.centro_x, args.centro_y)
    filtros.append("format=yuv420p")
    (d / "filtro_cortes.txt").write_text(f"[0:v]{','.join(filtros)}[v]", encoding="utf-8")
    salida = d / "cortado.mp4"
    ejecutar([
        "ffmpeg", "-y", "-v", "error", *entrada, "-i", rel(d / "audio_cortado.wav"),
        "-filter_complex_script", rel(d / "filtro_cortes.txt"),
        "-map", "[v]", "-map", "1:a", "-r", str(fps), "-fps_mode", "cfr",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "12",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-c:a", "aac", "-b:a", "256k", rel(salida),
    ])
    pal = leer_json(d / "transcripcion.json")["palabras"]
    nueva_dur = sum(b - a for a, b in segs)
    escribir_json(d / "transcripcion_cortada.json", {"palabras": remapear(pal, segs)})
    escribir_json(d / "info_cortado.json", {
        **info, "archivo": rel(salida), "ancho": W, "alto": H, "formato": formato,
        "duracion": nueva_dur, "vertical": H > W, "hdr": None, "tiene_video": True,
    })
    print(f"✅ Video cortado: {rel(salida)}  ({fmt_t(info['duracion'])} → {fmt_t(nueva_dur)})")


def parse_ids(s: str) -> set[int]:
    ids: set[int] = set()
    for parte in s.replace(" ", "").split(","):
        if not parte:
            continue
        if "-" in parte:
            a, b = parte.split("-")
            ids.update(range(int(a), int(b) + 1))
        else:
            ids.add(int(parte))
    return ids


# ------------------------------------------------------------ subtítulos ASS

def color_ass(hexcolor: str, alfa: int = 0) -> str:
    h = hexcolor.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    r, g, b = h[0:2], h[2:4], h[4:6]
    return f"&H{alfa:02X}{b}{g}{r}".upper()


def t_ass(s: float) -> str:
    cs_total = int(round(max(0.0, s) * 100))
    h, resto = divmod(cs_total, 360000)
    m, resto = divmod(resto, 6000)
    sec, cs = divmod(resto, 100)
    return f"{h}:{m:02d}:{sec:02d}.{cs:02d}"


def limpiar_ass(t: str) -> str:
    return t.replace("\\", "/").replace("{", "(").replace("}", ")").replace("\n", " ")


def envolver(texto: str, max_chars: int) -> list[str]:
    lineas = []
    for parrafo in texto.split("\n"):
        actual = ""
        for p in parrafo.split():
            if actual and len(actual) + 1 + len(p) > max_chars:
                lineas.append(actual)
                actual = p
            else:
                actual = f"{actual} {p}".strip()
        if actual:
            lineas.append(actual)
    return lineas


class Lienzo:
    """Zona segura y medidas según el formato del video."""

    def __init__(self, ancho: int, alto: int):
        self.W, self.H = ancho, alto
        self.vertical = alto / ancho > 1.5
        self.base = min(ancho, alto)
        if self.vertical:
            # Zonas que tapan TikTok / Reels / Shorts: arriba (pestañas),
            # abajo (descripción y audio) y a la derecha (botones).
            self.x_min, self.x_max = 0.06, 0.82
            self.y_min, self.y_max = 0.12, 0.76
        elif alto > ancho:  # 4:5 (feed de Instagram)
            self.x_min, self.x_max = 0.06, 0.94
            self.y_min, self.y_max = 0.07, 0.90
        else:
            self.x_min, self.x_max = 0.05, 0.95
            self.y_min, self.y_max = 0.08, 0.90

    def px(self, x: float, y: float) -> tuple[int, int]:
        x = min(max(x, self.x_min), self.x_max)
        y = min(max(y, self.y_min), self.y_max)
        return int(x * self.W), int(y * self.H)

    @property
    def centro_x(self) -> float:
        return (self.x_min + self.x_max) / 2

    def chars(self, escala: float = 1.0) -> int:
        """Caracteres por línea aproximados para una letra de tamaño 'escala'."""
        ancho_util = (self.x_max - self.x_min) * self.W
        return max(8, int(ancho_util / (self.base * 0.068 * 0.62 * escala)))


def dibujo_rect_redondeado(w: float, h: float, r: float) -> str:
    r = min(r, w / 2, h / 2)
    k = r * 0.4477  # aproximación de cuarto de círculo con bézier
    return (
        f"m {r:.0f} 0 l {w - r:.0f} 0 b {w - k:.0f} 0 {w:.0f} {k:.0f} {w:.0f} {r:.0f} "
        f"l {w:.0f} {h - r:.0f} b {w:.0f} {h - k:.0f} {w - k:.0f} {h:.0f} {w - r:.0f} {h:.0f} "
        f"l {r:.0f} {h:.0f} b {k:.0f} {h:.0f} 0 {h - k:.0f} 0 {h - r:.0f} "
        f"l 0 {r:.0f} b 0 {k:.0f} {k:.0f} 0 {r:.0f} 0"
    )


def dibujo_circulo(r: float) -> str:
    k = r * 0.5523
    d = 2 * r
    return (
        f"m {r:.0f} 0 b {r + k:.0f} 0 {d:.0f} {r - k:.0f} {d:.0f} {r:.0f} "
        f"b {d:.0f} {r + k:.0f} {r + k:.0f} {d:.0f} {r:.0f} {d:.0f} "
        f"b {r - k:.0f} {d:.0f} 0 {r + k:.0f} 0 {r:.0f} "
        f"b 0 {r - k:.0f} {r - k:.0f} 0 {r:.0f} 0"
    )


DIRECCIONES = {
    "derecha": 0, "arriba-derecha": 45, "arriba": 90, "arriba-izquierda": 135,
    "izquierda": 180, "abajo-izquierda": 225, "abajo": 270, "abajo-derecha": 315,
}

SONIDO_POR_GRAFICO = {
    "titulo": "whoosh", "caja": "pop", "notificacion": "ding", "flecha": "swoosh",
    "circulo": "pop", "subrayado": "click", "texto": None,
    "imagen": "whoosh", "clip": "whoosh", "superposicion": None,
}
TIPOS_SUPERPUESTOS = {"imagen", "clip", "superposicion"}


def color_marca(col: dict, valor: str | None, defecto: str) -> str:
    if not valor:
        return col[defecto]
    return col.get(valor, valor)


def construir_ass(info: dict, pal: list[dict], plan: dict, marca: dict) -> tuple[str, list[tuple[float, str]]]:
    L = Lienzo(info["ancho"], info["alto"])
    col = marca["colores"]
    estilo = plan.get("estilo") or marca.get("estilo", "animado")
    animado = estilo != "sobrio"
    fuente = plan.get("fuente") or marca.get("fuente", "Montserrat")
    t_sub = int(L.base * (0.068 if L.vertical else 0.058))
    borde = max(3, int(t_sub * 0.09))

    cfg_sub = plan.get("subtitulos", {})
    estilo_sub = cfg_sub.get("estilo", marca.get("subtitulos_estilo", "resaltado"))
    y_sub = float(cfg_sub.get("y", 0.70 if L.vertical else 0.86))
    y_sub = min(max(y_sub, L.y_min + 0.05), L.y_max)
    margen_v = int(L.H * (1 - y_sub))
    margen_l = int(L.W * L.x_min)
    margen_r = int(L.W * (1 - L.x_max))
    sombra = 0 if not animado else max(1, borde // 2)

    cab = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {L.W}
PlayResY: {L.H}
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,{fuente},{t_sub},{color_ass(col['texto'])},{color_ass(col['resaltado'])},{color_ass(col['borde'])},{color_ass('#000000', 0x80)},-1,0,0,0,100,100,0,0,1,{borde},{sombra},2,{margen_l},{margen_r},{margen_v},1
Style: SubCaja,{fuente},{int(t_sub * 0.9)},{color_ass(col['texto'])},{color_ass(col['resaltado'])},{color_ass(col['caja'], 0x30)},{color_ass(col['caja'], 0x30)},-1,0,0,0,100,100,0,0,3,{int(t_sub * 0.22)},0,2,{margen_l},{margen_r},{margen_v},1
Style: Titulo,{fuente},{int(t_sub * 1.1)},{color_ass(col['texto'])},{color_ass(col['texto'])},{color_ass(col['acento'])},{color_ass(col['acento'])},-1,0,0,0,100,100,0,0,3,{int(t_sub * 0.32)},0,5,0,0,0,1
Style: Caja,{fuente},{int(t_sub * 0.78)},{color_ass(col['texto'])},{color_ass(col['texto'])},{color_ass(col['caja'], 0x20)},{color_ass(col['caja'], 0x20)},-1,0,0,0,100,100,0,0,3,{int(t_sub * 0.3)},0,5,0,0,0,1
Style: Texto,{fuente},{t_sub},{color_ass(col['texto'])},{color_ass(col['texto'])},{color_ass(col['borde'])},{color_ass('#000000', 0x70)},-1,0,0,0,100,100,0,0,1,{max(2, borde // 2)},{max(2, borde // 2)},5,0,0,0,1
Style: Grafico,{fuente},{t_sub},{color_ass(col['acento'])},{color_ass(col['acento'])},{color_ass(col['acento'])},{color_ass('#000000', 0x60)},0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: Notif,Arial,{int(t_sub * 0.5)},{color_ass('#111111')},{color_ass('#111111')},{color_ass('#000000', 0xFF)},{color_ass('#000000', 0xFF)},0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev: list[str] = []
    sonidos: list[tuple[float, str]] = []

    def evento(capa, a, b, estilo_, texto):
        ev.append(f"Dialogue: {capa},{t_ass(a)},{t_ass(b)},{estilo_},,0,0,0,,{texto}")

    # ---- subtítulos palabra por palabra
    if cfg_sub.get("activar", True) and pal:
        estilo_ev = "SubCaja" if estilo_sub == "caja" else "Sub"
        resaltar = estilo_sub != "simple"
        claves = {normalizar_palabra(p) for p in plan.get("palabras_clave", [])}
        max_pal = int(cfg_sub.get("palabras_por_linea", marca.get("palabras_por_linea", 3)))
        max_chars = min(L.chars(), 18 if L.vertical else 32) if max_pal <= 4 else L.chars() * 2
        mayus = cfg_sub.get("mayusculas", marca.get("mayusculas", True))
        ocultar = [(float(g["inicio"]), float(g.get("fin", g["inicio"] + 2))) for g in plan.get("graficos", [])
                   if g.get("ocultar_subtitulos")]
        grupos, actual = [], []
        for i, w in enumerate(pal):
            actual.append(w)
            texto = " ".join(x["w"] for x in actual)
            sig = pal[i + 1] if i + 1 < len(pal) else None
            corta = (
                sig is None
                or len(actual) >= max_pal
                or len(texto) + 1 + len(sig["w"]) > max_chars
                or w["w"].endswith((".", "?", "!", ",", ":", ";"))
                or sig["inicio"] - w["fin"] > 0.35
            )
            if corta:
                grupos.append(actual)
                actual = []
        for gi, g in enumerate(grupos):
            sig_inicio = grupos[gi + 1][0]["inicio"] if gi + 1 < len(grupos) else g[-1]["fin"] + 0.6
            fin_grupo = min(g[-1]["fin"] + 0.3, sig_inicio)
            for k, w in enumerate(g):
                a = w["inicio"]
                b = g[k + 1]["inicio"] if k + 1 < len(g) else fin_grupo
                if b - a < 0.02 or any(x0 <= a < x1 for x0, x1 in ocultar):
                    continue
                partes = []
                for j, x in enumerate(g):
                    t = re.sub(r"[.,;:]+$", "", x["w"].strip())
                    t = limpiar_ass(t.upper() if mayus else t)
                    es_clave = normalizar_palabra(x["w"]) in claves
                    if j == k and resaltar:
                        c = col["acento"] if es_clave else col["resaltado"]
                        esc = "\\fscx112\\fscy112" if animado else ""
                        partes.append(f"{{\\c{color_ass(c)}{esc}}}{t}{{\\c{color_ass(col['texto'])}\\fscx100\\fscy100}}")
                    elif es_clave:
                        partes.append(f"{{\\c{color_ass(col['acento'])}}}{t}{{\\c{color_ass(col['texto'])}}}")
                    else:
                        partes.append(t)
                entrada = ""
                if animado and k == 0:
                    entrada = "{\\fscx85\\fscy85\\t(0,90,\\fscx100\\fscy100)}"
                evento(1, a, b, estilo_ev, entrada + " ".join(partes))

    # ---- gráficos y textos
    for gfx in plan.get("graficos", []):
        tipo = gfx.get("tipo")
        a = float(gfx["inicio"])
        b = float(gfx.get("fin", a + 2.0))
        if b <= a:
            continue
        sonido = gfx.get("sonido", SONIDO_POR_GRAFICO.get(tipo))
        if tipo in ("imagen", "clip") and gfx.get("modo", "completa") == "tarjeta" and "sonido" not in gfx:
            sonido = "pop"
        fad = "\\fad(120,150)" if animado else "\\fad(220,220)"

        if tipo in TIPOS_SUPERPUESTOS:
            pass  # se dibujan con ffmpeg (ver superposiciones)

        elif tipo == "titulo":
            x, y = L.px(gfx.get("x", L.centro_x), gfx.get("y", 0.2))
            lineas = envolver(limpiar_ass(gfx["texto"]).upper(), min(16, L.chars(1.1)) if L.vertical else 28)
            mov = f"\\move({x},{y - int(L.H * 0.03)},{x},{y},0,220)" if animado else f"\\pos({x},{y})"
            evento(5, a, b, "Titulo", f"{{{mov}{fad}}}" + "\\N".join(lineas))

        elif tipo == "caja":
            x, y = L.px(gfx.get("x", L.centro_x), gfx.get("y", 0.3))
            lineas = envolver(limpiar_ass(gfx["texto"]), 22 if L.vertical else 36)
            entrada = "\\fscx70\\fscy70\\t(0,160,\\fscx100\\fscy100)" if animado else ""
            evento(5, a, b, "Caja", f"{{\\pos({x},{y}){fad}{entrada}}}" + "\\N".join(lineas))

        elif tipo == "texto":
            # Texto sobreimpreso libre (para tomas sin voz, voz en off, citas, listas...)
            esc = float(gfx.get("tam", 1.0))
            x, y = L.px(gfx.get("x", L.centro_x), gfx.get("y", 0.5))
            alin = {"izquierda": 4, "derecha": 6}.get(gfx.get("alinear", "centro"), 5)
            fondo = gfx.get("fondo", False)
            estilo_t = "Caja" if fondo else "Texto"
            c_txt = color_marca(col, gfx.get("color"), "texto")
            texto = limpiar_ass(gfx["texto"]) if "\n" not in gfx["texto"] else gfx["texto"]
            if gfx.get("mayusculas"):
                texto = texto.upper()
            lineas = envolver(texto, int(gfx.get("max_letras", L.chars(esc))))
            base_tags = f"\\an{alin}\\fs{int(t_sub * esc)}\\1c{color_ass(c_txt)}"
            if fondo and gfx.get("color_fondo"):
                cf = color_ass(color_marca(col, gfx["color_fondo"], "caja"))
                base_tags += f"\\3c{cf}\\4c{cf}"
            efecto = gfx.get("efecto", "deslizar" if animado else "aparecer")
            if efecto == "palabras":
                # aparece palabra por palabra a lo largo de 'duracion_efecto' segundos
                palabras = " \\N ".join(lineas).split(" ")
                visibles = [p for p in palabras if p != "\\N"]
                total = len(visibles)
                dur_ef = float(gfx.get("duracion_efecto", min(b - a, max(0.6, 0.28 * total))))
                cuenta = 0
                for i_p in range(total):
                    t0 = a + dur_ef * i_p / total
                    t1 = a + dur_ef * (i_p + 1) / total if i_p + 1 < total else b
                    cuenta = 0
                    trozos = []
                    for ptxt in palabras:
                        if ptxt == "\\N":
                            trozos.append("\\N")
                            continue
                        alfa = "&H00&" if cuenta <= i_p else "&HFF&"
                        trozos.append(f"{{\\alpha{alfa}}}{ptxt}")
                        cuenta += 1
                    salida = f"\\t({int((t1 - t0) * 1000) - 200},{int((t1 - t0) * 1000)},\\alpha&HFF&)" if t1 == b else ""
                    evento(4, t0, t1, estilo_t, f"{{\\pos({x},{y}){base_tags}{salida}}}" + " ".join(trozos).replace(" \\N ", "\\N"))
            else:
                if efecto == "deslizar":
                    pos = f"\\move({x},{y + int(L.H * 0.025)},{x},{y},0,260)"
                elif efecto == "zoom":
                    pos = f"\\pos({x},{y})\\fscx80\\fscy80\\t(0,220,\\fscx100\\fscy100)"
                else:
                    pos = f"\\pos({x},{y})"
                evento(4, a, b, estilo_t, f"{{{pos}{base_tags}{fad}}}" + "\\N".join(lineas))

        elif tipo == "notificacion":
            ancho = int(L.W * (0.74 if L.vertical else 0.4))
            lineas = envolver(limpiar_ass(gfx["texto"]), 34 if L.vertical else 40)[:3]
            tam = int(t_sub * 0.5)
            alto = int(tam * (2.6 + 1.25 * len(lineas)))
            x0 = int(L.W * L.centro_x - ancho / 2) if L.vertical else int(L.W * 0.95) - ancho
            y1 = int(L.H * gfx.get("y", 0.13))
            y0 = -alto - 10 if animado else y1
            dur_ms = int((b - a) * 1000)

            def mv(dx, dy):
                return f"\\move({x0 + dx},{y0 + dy},{x0 + dx},{y1 + dy},0,280)"
            salida = f"\\t({max(0, dur_ms - 200)},{dur_ms},\\alpha&HFF&)"
            evento(6, a, b, "Grafico", f"{{\\an7{mv(0, 0)}\\1c{color_ass('#FFFFFF')}\\1a&H10&\\bord0\\shad{max(2, tam // 6)}\\4a&HA0&{salida}\\p1}}{dibujo_rect_redondeado(ancho, alto, tam * 0.9)}")
            r_ic = int(tam * 0.95)
            pad = int(tam * 0.7)
            evento(7, a, b, "Grafico", f"{{\\an7{mv(pad, pad)}\\1c{color_ass(col['acento'])}\\bord0\\shad0{salida}\\p1}}{dibujo_circulo(r_ic)}")
            inicial = limpiar_ass((gfx.get("app") or marca.get("nombre", "A"))[:1].upper())
            evento(8, a, b, "Notif", f"{{\\an5{mv(pad + r_ic, pad + r_ic)}\\b1\\1c{color_ass('#FFFFFF')}{salida}}}{inicial}")
            tx = pad * 2 + r_ic * 2 - int(tam * 0.3)
            titulo = limpiar_ass(gfx.get("app") or marca.get("nombre", ""))
            evento(8, a, b, "Notif", f"{{{mv(tx, pad - int(tam * 0.15))}\\b1{salida}}}{titulo}{{\\b0\\1c{color_ass('#8A8A8E')}}}  ·  ahora")
            evento(8, a, b, "Notif", f"{{{mv(tx, pad + int(tam * 1.25))}{salida}}}" + "\\N".join(lineas))

        elif tipo == "flecha":
            tx, ty = L.px(gfx.get("x", 0.5), gfx.get("y", 0.45))
            ang = DIRECCIONES.get(gfx.get("direccion", "abajo"), 270)
            largo = int(L.base * float(gfx.get("tam", 0.22)))
            grosor = max(8, int(largo * 0.09))
            cabeza_l, cabeza_a = int(largo * 0.34), int(largo * 0.2)
            shaft = largo - cabeza_l
            # flecha horizontal apuntando a la derecha; la punta queda en (largo, cabeza_a)
            forma = (
                f"m 0 {cabeza_a - grosor // 2} l {shaft} {cabeza_a - grosor // 2} l {shaft} 0 "
                f"l {largo} {cabeza_a} l {shaft} {cabeza_a * 2} l {shaft} {cabeza_a + grosor // 2} "
                f"l 0 {cabeza_a + grosor // 2}"
            )
            px_, py_ = tx - largo, ty - cabeza_a
            rad = math.radians(ang)
            empuje = int(largo * 0.12)
            ex, ey = int(-math.cos(rad) * empuje), int(math.sin(rad) * empuje)
            c = color_marca(col, gfx.get("color"), "acento")
            base_tags = f"\\an7\\org({tx},{ty})\\frz{ang}\\1c{color_ass(c)}\\bord{max(2, grosor // 4)}\\3c{color_ass('#FFFFFF')}\\shad0{fad}"
            pos = f"\\move({px_ + ex},{py_ + ey},{px_},{py_},0,250)" if animado else f"\\pos({px_},{py_})"
            evento(5, a, b, "Grafico", f"{{{pos}{base_tags}\\p1}}{forma}")

        elif tipo == "circulo":
            cx, cy = L.px(gfx.get("x", 0.5), gfx.get("y", 0.45))
            r = int(L.base * float(gfx.get("tam", 0.12)))
            grosor = max(6, int(r * 0.09))
            c = color_marca(col, gfx.get("color"), "acento")
            entrada = "\\fscx0\\fscy0\\t(0,220,\\fscx100\\fscy100)" if animado else ""
            evento(5, a, b, "Grafico",
                   f"{{\\an5\\pos({cx},{cy})\\1a&HFF&\\3c{color_ass(c)}\\bord{grosor}\\shad0{fad}{entrada}\\p1}}{dibujo_circulo(r)}")

        elif tipo == "subrayado":
            x, y = L.px(gfx.get("x", 0.2), gfx.get("y", 0.5))
            ancho = int(L.W * float(gfx.get("ancho", 0.5)))
            ancho = min(ancho, int(L.W * L.x_max) - x)
            grosor = max(8, int(L.base * 0.014))
            c = color_marca(col, gfx.get("color"), "resaltado")
            evento(5, a, b, "Grafico",
                   f"{{\\an4\\pos({x},{y})\\1c{color_ass(c)}\\bord0\\shad0{fad}\\clip({x},{y - grosor * 2},{x + 1},{y + grosor * 2})\\t(0,300,\\clip({x},{y - grosor * 2},{x + ancho},{y + grosor * 2}))\\p1}}"
                   f"{dibujo_rect_redondeado(ancho, grosor, grosor / 2)}")
        else:
            print(f"⚠️  Tipo de gráfico desconocido: {tipo} (se ignora)")
            continue
        if sonido and marca.get("sonidos", True):
            sonidos.append((a, sonido))

    return cab + "\n".join(ev) + "\n", sonidos


# ------------------------------------------------------------------- sonidos

def _env(n: int, ataque: float, sr: int) -> np.ndarray:
    a = max(1, int(ataque * sr))
    e = np.ones(n, np.float32)
    e[:a] = np.linspace(0, 1, a)
    return e


def generar_sonidos(forzar: bool = False) -> None:
    """Crea efectos sutiles (estilo editor de reels) sintetizados, sin derechos de autor."""
    SONIDOS_DIR.mkdir(parents=True, exist_ok=True)
    sr = 48000
    rng = np.random.default_rng(7)

    def guardar(nombre, x):
        p = SONIDOS_DIR / f"{nombre}.wav"
        if p.exists() and not forzar:
            return
        x = x / (np.abs(x).max() + 1e-9) * 0.9
        escribir_wav(p, (x * 32767).astype(np.int16), sr)

    n = int(0.12 * sr)
    t = np.arange(n) / sr
    f = 900 * np.exp(-t * 25) + 300
    guardar("pop", np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-t * 40) * _env(n, 0.002, sr))

    n = int(0.05 * sr)
    t = np.arange(n) / sr
    guardar("click", (np.sin(2 * np.pi * 2200 * t) * 0.6 + rng.normal(0, 0.4, n)) * np.exp(-t * 140))

    n = int(0.9 * sr)
    t = np.arange(n) / sr
    x = (np.sin(2 * np.pi * 1318.5 * t) + 0.5 * np.sin(2 * np.pi * 1975.5 * t) * np.exp(-t * 3)) * np.exp(-t * 5)
    guardar("ding", x * _env(n, 0.003, sr))

    def barrido(dur, f0, f1, ancho_banda):
        n = int(dur * sr)
        espectro = np.fft.rfft(rng.normal(0, 1, n))
        frec = np.fft.rfftfreq(n, 1 / sr)
        salida = np.zeros(n)
        bloques = 24
        for k in range(bloques):
            fc = f0 * (f1 / f0) ** (k / (bloques - 1))
            parte = np.fft.irfft(espectro * np.exp(-0.5 * ((frec - fc) / ancho_banda) ** 2), n)
            i0, i1 = int(n * k / bloques), int(n * (k + 1) / bloques)
            salida[i0:i1] += parte[i0:i1]
        t = np.arange(n) / sr
        return salida * np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 1.5

    guardar("whoosh", barrido(0.45, 400, 3500, 600))
    guardar("swoosh", barrido(0.28, 2500, 700, 500))


def decodificar(ruta: Path, d: Path, sr: int, canales: int, nombre: str) -> np.ndarray:
    tmp = d / f"_{nombre}.wav"
    ejecutar(["ffmpeg", "-y", "-v", "error", "-i", rel(ruta), "-vn", "-ac", str(canales), "-ar", str(sr),
              "-c:a", "pcm_s16le", rel(tmp)])
    x, _ = leer_wav(tmp)
    return x.astype(np.float32) / 32768.0


def mezclar_audio(eventos: list[tuple[float, str]], marca: dict, plan: dict, d: Path) -> Path:
    """Voz cortada + música (con bajada automática bajo la voz) + efectos de sonido."""
    voz, sr = leer_wav(d / "audio_cortado.wav")
    musica_cfg = plan.get("musica")
    if not eventos and not musica_cfg and float(plan.get("volumen_voz", 1.0)) == 1.0:
        return d / "audio_cortado.wav"
    canales = voz.shape[1]
    mezcla = voz.astype(np.float32) / 32768.0 * float(plan.get("volumen_voz", 1.0))
    n = len(mezcla)

    if musica_cfg:
        ruta = ruta_cliente(marca, musica_cfg.get("archivo")) or (d / musica_cfg.get("archivo", "")) \
            if musica_cfg.get("archivo") else None
        if not ruta or not Path(ruta).exists():
            print(f"⚠️  No encuentro la música '{musica_cfg.get('archivo')}', se omite.")
        else:
            m = decodificar(Path(ruta), d, sr, canales, "musica")
            desde = int(float(musica_cfg.get("desde", 0)) * sr)
            m = m[desde:] if desde < len(m) else m
            if len(m) < n:  # repetir en bucle
                m = np.concatenate([m] * (n // max(1, len(m)) + 1))
            m = m[:n].copy()
            fi, fo = int(0.6 * sr), int(float(musica_cfg.get("fundido_final", 1.5)) * sr)
            m[:fi] *= np.linspace(0, 1, fi)[:, None]
            m[-fo:] *= np.linspace(1, 0, fo)[:, None]
            vol = float(musica_cfg.get("volumen", 0.18))
            # bajada automática (ducking) cuando hay voz
            if musica_cfg.get("bajar_con_voz", True) and np.abs(mezcla).max() > 0.01:
                hop = sr // 50
                env = np.sqrt(np.convolve((mezcla.mean(axis=1) ** 2), np.ones(hop) / hop, mode="same"))
                hay_voz = (20 * np.log10(env + 1e-9) > -38).astype(np.float32)
                suav = np.ones(int(0.25 * sr), np.float32) / int(0.25 * sr)
                ganancia = 1 - 0.7 * np.clip(np.convolve(hay_voz, suav, mode="same"), 0, 1)
                m *= ganancia[:, None]
            mezcla += m * vol

    if eventos:
        generar_sonidos()
        cache: dict[str, np.ndarray] = {}
        vol_sfx = float(marca.get("volumen_sonidos", 0.35))
        for t, nombre in eventos:
            if nombre not in cache:
                p = marca["_dir"] / "sonidos" / f"{nombre}.wav"
                if not p.exists():
                    p = SONIDOS_DIR / f"{nombre}.wav"
                if not p.exists():
                    print(f"⚠️  No encuentro el sonido '{nombre}', se omite.")
                    cache[nombre] = np.zeros((1, canales), np.float32)
                    continue
                cache[nombre] = decodificar(p, d, sr, canales, f"sfx_{nombre}")
            x = cache[nombre]
            i = int(t * sr)
            j = min(n, i + len(x))
            if i < n:
                mezcla[i:j] += x[: j - i] * vol_sfx

    mezcla = np.tanh(mezcla * 1.1) / np.tanh(1.1)  # limitador suave
    salida = d / "audio_mezcla.wav"
    escribir_wav(salida, (np.clip(mezcla, -1, 1) * 32767).astype(np.int16), sr)
    return salida


# ------------------------------------------- imágenes y clips superpuestos

def resolver_recurso(d: Path, marca: dict, archivo: str) -> Path:
    for base in (d, d / "recursos", marca["_dir"], marca["_dir"] / "plantillas", RAIZ):
        p = base / archivo
        if p.exists():
            return p
    fallar(f"No encuentro el recurso '{archivo}' (búscalo en trabajo/<nombre>/recursos/ "
           f"o en la carpeta plantillas/ del cliente).")
    return Path()


def superposiciones(info: dict, plan: dict, d: Path, marca: dict, primer_indice: int,
                    animado: bool) -> tuple[list[str], list[str], str]:
    """Imágenes y clips de apoyo: devuelve (entradas ffmpeg, filtros, etiqueta final)."""
    W, H, fps = info["ancho"], info["alto"], info["fps"]
    L = Lienzo(W, H)
    entradas: list[str] = []
    filtros: list[str] = []
    actual = "[0:v]"
    idx = primer_indice
    for k, g in enumerate([g for g in plan.get("graficos", []) if g.get("tipo") in TIPOS_SUPERPUESTOS]):
        a = float(g["inicio"])
        b = min(float(g.get("fin", a + 3)), info["duracion"])
        dur = b - a
        if dur <= 0.05:
            continue
        ruta = resolver_recurso(d, marca, g["archivo"])
        es_video = ruta.suffix.lower() in EXT_VIDEO
        tipo = g["tipo"]
        modo = g.get("modo", "pantalla" if tipo == "superposicion" else "completa")
        if not es_video:
            entradas += ["-loop", "1", "-framerate", str(fps), "-t", f"{dur:.3f}", "-i", rel(ruta)]
        else:
            if ruta.suffix.lower() == ".webm":
                entradas += ["-c:v", "libvpx-vp9"]  # conserva la transparencia de los .webm
            repetir = g.get("repetir", tipo == "clip")
            entradas += (["-stream_loop", "-1"] if repetir else []) + [
                "-ss", f"{float(g.get('desde', 0)):.3f}", "-t", f"{dur:.3f}", "-i", rel(ruta)]
        cadena = [f"fps={fps}"] if es_video else []
        if tipo == "superposicion":
            # plantilla del cliente (PNG/MOV/WEBM con transparencia): sin bordes ni zoom
            if modo == "pantalla":
                cadena += [f"scale={W}:{H}:force_original_aspect_ratio=decrease:flags=lanczos", "setsar=1"]
                x_expr, y_expr = "(main_w-overlay_w)/2", "(main_h-overlay_h)/2"
            else:
                tw = par(W * float(g.get("tam", 0.5)))
                cadena += [f"scale={tw}:-2:flags=lanczos", "setsar=1"]
                cx, cy = int(float(g.get("x", 0.5)) * W), int(float(g.get("y", 0.5)) * H)
                x_expr, y_expr = f"{cx}-overlay_w/2", f"{cy}-overlay_h/2"
        elif modo == "completa":
            zoom = float(g.get("zoom", 0.08 if g["tipo"] == "imagen" else 0))
            cadena += [f"scale={W}:{H}:force_original_aspect_ratio=increase:flags=lanczos",
                       f"crop={W}:{H}", "setsar=1"]
            if zoom > 0:  # efecto Ken Burns suave
                cadena += [f"scale=w='trunc({W}*(1+{zoom}*t/{dur:.3f})/2)*2':h=-2:eval=frame:flags=bicubic",
                           f"crop={W}:{H}"]
            x_expr, y_expr = "0", "0"
        else:  # tarjeta: recuadro con borde blanco
            tam = float(g.get("tam", 0.72))
            tw, th = par(W * tam), par(H * float(g.get("alto_max", 0.5)))
            bordo = max(4, int(L.base * 0.012))
            cadena += [f"scale={tw}:{th}:force_original_aspect_ratio=decrease:flags=lanczos", "setsar=1",
                       f"pad=iw+{2 * bordo}:ih+{2 * bordo}:{bordo}:{bordo}:color=white"]
            cx, cy = L.px(g.get("x", L.centro_x), g.get("y", 0.4))
            x_expr, y_expr = f"{cx}-overlay_w/2", f"{cy}-overlay_h/2"
        fade = 0.18 if animado else 0.3
        if g.get("transicion", "corte" if tipo == "superposicion" and es_video else "fundido") == "corte":
            fade = 0.0
        cadena += ["format=yuva420p"]
        if fade and dur > 2 * fade:
            cadena += [f"fade=t=in:st=0:d={fade}:alpha=1",
                       f"fade=t=out:st={max(0, dur - fade):.3f}:d={fade}:alpha=1"]
        cadena += [f"setpts=PTS-STARTPTS+{a:.3f}/TB"]
        etiqueta = f"[sp{k}]"
        filtros.append(f"[{idx}:v]{','.join(cadena)}{etiqueta}")
        salida = f"[ov{k}]"
        filtros.append(f"{actual}{etiqueta}overlay=x={x_expr}:y={y_expr}:eof_action=pass:"
                       f"enable='between(t,{a:.3f},{b:.3f})'{salida}")
        actual = salida
        idx += 1
    return entradas, filtros, actual


# ------------------------------------------------------------------- render

def cargar_trabajo(d: Path) -> tuple[dict, dict, dict, list[dict]]:
    base = d / "info_cortado.json"
    if not base.exists():
        fallar("Aún no hay video cortado. Ejecuta primero: ./editor cortar <nombre> --aprobar ...")
    info = leer_json(base)
    marca = cargar_marca(info["cliente"])
    pal = leer_json(d / "transcripcion_cortada.json")["palabras"]
    plan_p = d / "plan.json"
    plan = leer_json(plan_p) if plan_p.exists() else {}
    return info, marca, plan, pal


def construir_filtro(d: Path, info: dict, marca: dict, plan: dict, pal: list[dict]) -> tuple[str, list[str], list]:
    ass, sonidos = construir_ass(info, pal, plan, marca)
    ruta_ass = d / "subtitulos.ass"
    ruta_ass.write_text(ass, encoding="utf-8")
    animado = (plan.get("estilo") or marca.get("estilo", "animado")) != "sobrio"

    entradas, filtros, actual = superposiciones(info, plan, d, marca, 1, animado)
    fuentes = marca["_dir"] / "fuentes"
    fuentes.mkdir(parents=True, exist_ok=True)
    filtros.append(f"{actual}ass=filename='{rel(ruta_ass)}':fontsdir='{rel(fuentes)}'[sub]")
    actual = "[sub]"

    logo = ruta_cliente(marca, marca.get("logo"))
    if logo and plan.get("logo", True):
        L = Lienzo(info["ancho"], info["alto"])
        idx = 1 + sum(1 for x in entradas if x == "-i")
        ancho_logo = par(L.W * (0.16 if L.vertical else 0.09))
        pos = marca.get("logo_posicion", "arriba-izquierda")
        mx = int(L.W * L.x_min)
        my = int(L.H * (L.y_min - 0.02 if L.vertical else 0.05))
        x = f"{mx}" if "izquierda" in pos else f"main_w-overlay_w-{int(L.W * (1 - L.x_max))}"
        y = f"{my}" if "arriba" in pos else f"main_h-overlay_h-{int(L.H * (1 - L.y_max))}"
        entradas += ["-i", rel(logo)]
        filtros.append(f"[{idx}:v]scale={ancho_logo}:-1,format=rgba,colorchannelmixer=aa=0.9[lg]")
        filtros.append(f"{actual}[lg]overlay={x}:{y}[logo]")
        actual = "[logo]"
    filtros.append(f"{actual}format=yuv420p[v]")
    return ";".join(filtros), entradas, sonidos


def piezas_fijas(d: Path, marca: dict, plan: dict) -> dict[str, dict]:
    """Intro y cierre del cliente (o del plan). Acepta "archivo" o {"archivo":..., "duracion":...}."""
    piezas = {}
    for clave in ("intro", "cierre"):
        valor = plan.get(clave, marca.get(clave))
        if not valor:
            continue
        cfg = {"archivo": valor} if isinstance(valor, str) else dict(valor)
        ruta = resolver_recurso(d, marca, cfg["archivo"])
        if ruta.suffix.lower() in EXT_IMAGEN:
            cfg.update({"ruta": ruta, "imagen": True, "duracion": float(cfg.get("duracion", 2.5)), "audio": False})
        else:
            i = info_video(ruta)
            cfg.update({"ruta": ruta, "imagen": False, "duracion": i["duracion"], "audio": i["tiene_audio"]})
        piezas[clave] = cfg
    return piezas


def cmd_render(args) -> None:
    revisar_ffmpeg()
    d = carpeta(args.nombre)
    info, marca, plan, pal = cargar_trabajo(d)
    filtro, entradas, sonidos = construir_filtro(d, info, marca, plan, pal)
    audio = mezclar_audio(sonidos if marca.get("sonidos", True) else [], marca, plan, d)
    idx_audio = 1 + sum(1 for x in entradas if x == "-i")
    entradas += ["-i", rel(audio)]
    mapa_v, mapa_a = "[v]", f"{idx_audio}:a"
    piezas = piezas_fijas(d, marca, plan)
    duracion_total = info["duracion"] + sum(p["duracion"] for p in piezas.values())
    if piezas:
        W, H, fps = info["ancho"], info["alto"], info["fps"]
        fmt_a = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"
        partes = []
        filtro += f";[{idx_audio}:a]{fmt_a}[a_main]"
        idx = idx_audio + 1
        for clave in ("intro", "cierre"):
            if clave not in piezas:
                continue
            pz = piezas[clave]
            if pz["imagen"]:
                entradas += ["-loop", "1", "-framerate", str(fps), "-t", f"{pz['duracion']:.3f}", "-i", rel(pz["ruta"])]
            else:
                entradas += ["-i", rel(pz["ruta"])]
            filtro += (f";[{idx}:v]scale={W}:{H}:force_original_aspect_ratio=decrease:flags=lanczos,"
                       f"pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps={fps},format=yuv420p[v_{clave}]")
            if pz["audio"]:
                filtro += f";[{idx}:a]{fmt_a}[a_{clave}]"
            else:
                filtro += f";anullsrc=r=48000:cl=stereo,atrim=duration={pz['duracion']:.3f}[a_{clave}]"
            partes.append(clave)
            idx += 1
        orden = (["intro"] if "intro" in partes else []) + ["main"] + (["cierre"] if "cierre" in partes else [])
        etiquetas = "".join(f"[v_{o}][a_{o}]" if o != "main" else "[v][a_main]" for o in orden)
        filtro += f";{etiquetas}concat=n={len(orden)}:v=1:a=1[vfin][afin]"
        mapa_v, mapa_a = "[vfin]", "[afin]"
    (d / "filtro_render.txt").write_text(filtro, encoding="utf-8")
    cmd = ["ffmpeg", "-y", "-v", "error", "-stats", "-i", info["archivo"], *entradas,
           "-filter_complex_script", rel(d / "filtro_render.txt"), "-map", mapa_v, "-map", mapa_a,
           "-r", str(info["fps"]), "-fps_mode", "cfr"]
    if args.rapido:
        destino = d / "vista_previa.mp4"
        cmd += ["-c:v", "libx264", "-preset", "ultrafast", "-crf", "28", "-c:a", "aac", "-b:a", "128k", rel(destino)]
    else:
        carpeta_ent = ENTREGA / info["cliente"]
        carpeta_ent.mkdir(parents=True, exist_ok=True)
        destino = carpeta_ent / f"{d.name}_final.mp4"
        calidad = marca.get("calidad", "alta")
        crf, preset = ("14", "slow") if calidad == "maxima" else ("17", "medium")
        cmd += ["-c:v", "libx264", "-preset", preset, "-crf", crf, "-pix_fmt", "yuv420p", "-profile:v", "high",
                "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-movflags", "+faststart", rel(destino)]
    print("🎬 Renderizando...")
    ejecutar(cmd, silencioso=False)
    extra = f" con {' y '.join(piezas)}" if piezas else ""
    print(f"\n✅ Listo: {rel(destino)}  ({fmt_t(duracion_total)}{extra}, {info['ancho']}x{info['alto']}, {info['fps']:g} fps)")


def cmd_captura(args) -> None:
    revisar_ffmpeg()
    d = carpeta(args.nombre)
    info, marca, plan, pal = cargar_trabajo(d)
    filtro, entradas, _ = construir_filtro(d, info, marca, plan, pal)
    capturas = d / "capturas"
    capturas.mkdir(exist_ok=True)
    salidas = []
    for t in args.t:
        out = capturas / f"t{t:07.2f}.png"
        ejecutar([
            "ffmpeg", "-y", "-v", "error", "-ss", f"{t}", "-copyts", "-i", info["archivo"], *entradas,
            "-filter_complex", filtro + ";[v]scale=iw/2:-2[s]", "-map", "[s]", "-frames:v", "1", rel(out),
        ])
        salidas.append(rel(out))
    print("🖼️  Capturas (ábrelas con la herramienta de lectura de imágenes para revisarlas):")
    for s in salidas:
        print("   " + s)


# ----------------------------------------------------- escenas y hojas de contacto

def hoja_contactos(imagenes: list[Path], destino: Path, celda: tuple[int, int] = (240, 320), columnas: int = 4) -> None:
    tmp = destino.parent / "_hoja"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    cw, ch = celda
    for i, img in enumerate(imagenes, 1):
        ejecutar(["ffmpeg", "-y", "-v", "error", "-i", rel(img), "-frames:v", "1", "-vf",
                  f"scale={cw}:{ch}:force_original_aspect_ratio=decrease,pad={cw}:{ch}:(ow-iw)/2:(oh-ih)/2:color=white",
                  rel(tmp / f"f{i:03d}.png")])
    filas = math.ceil(len(imagenes) / columnas)
    ejecutar(["ffmpeg", "-y", "-v", "error", "-framerate", "1", "-i", rel(tmp / "f%03d.png"),
              "-vf", f"tile={columnas}x{filas}:padding=6:margin=6:color=white", "-frames:v", "1", rel(destino)])
    shutil.rmtree(tmp, ignore_errors=True)


def detectar_cambios(archivo: str, umbral: float) -> list[float]:
    """Instantes (s) donde cambia la escena."""
    r = subprocess.run(["ffmpeg", "-hide_banner", "-i", archivo, "-vf",
                        f"scale=320:-2,select='gt(scene,{umbral})',showinfo", "-f", "null", "-"],
                       cwd=RAIZ, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return [float(x) for x in re.findall(r"pts_time:([\d.]+)", r.stderr)]


def cmd_escenas(args) -> None:
    """Detecta cambios de escena y crea una hoja de contactos para 'ver' el material."""
    revisar_ffmpeg()
    d = carpeta(args.nombre)
    usar_cortado = (d / "info_cortado.json").exists() and not args.original
    info = leer_json(d / ("info_cortado.json" if usar_cortado else "info.json"))
    if not info["tiene_video"]:
        fallar("Este trabajo es solo audio: no hay escenas que mirar.")
    cambios = detectar_cambios(info["archivo"], args.umbral)
    dur = info["duracion"]
    limites = [0.0] + [c for c in cambios if 0.3 < c < dur - 0.3] + [dur]
    escenas = [(limites[i], limites[i + 1]) for i in range(len(limites) - 1) if limites[i + 1] - limites[i] > 0.2]
    # Las escenas largas (o una toma continua) se subdividen para ver todo el material
    paso = args.cada or max(1.0, dur / 12)
    muestras = []
    for a, b in escenas:
        partes = max(1, round((b - a) / paso))
        muestras += [(a + (b - a) * i / partes, a + (b - a) * (i + 1) / partes) for i in range(partes)]
    if len(muestras) > 24:
        salto = len(muestras) / 24
        muestras = [muestras[int(i * salto)] for i in range(24)]
    carpeta_esc = d / "escenas"
    shutil.rmtree(carpeta_esc, ignore_errors=True)
    carpeta_esc.mkdir()
    imagenes = []
    for i, (a, b) in enumerate(muestras, 1):
        t = (a + b) / 2
        p = carpeta_esc / f"{i:02d}_{t:07.2f}.jpg"
        ejecutar(["ffmpeg", "-y", "-v", "error", "-ss", f"{t:.3f}", "-i", info["archivo"], "-frames:v", "1",
                  "-vf", "scale=480:-2", "-q:v", "4", rel(p)])
        imagenes.append(p)
    hoja = carpeta_esc / "hoja.png"
    celda = (240, 427) if info["vertical"] else (320, 180)
    hoja_contactos(imagenes, hoja, celda, columnas=6 if info["vertical"] else 4)
    escribir_json(carpeta_esc / "escenas.json", [{"n": i + 1, "inicio": round(a, 2), "fin": round(b, 2)}
                                                  for i, (a, b) in enumerate(muestras)])
    print(f"🎞️  {len(escenas)} escena(s) detectada(s), {len(muestras)} muestras en {'el video cortado' if usar_cortado else 'el original'} "
          f"({fmt_t(dur)}). Hoja de contactos (de izquierda a derecha, de arriba abajo):")
    print(f"   {rel(hoja)}")
    for i, (a, b) in enumerate(muestras, 1):
        print(f"   {i:>2}. {fmt_t(a)}–{fmt_t(b)}  ({b - a:.1f}s)")
    print("Abre la hoja (o cada imagen de trabajo/<nombre>/escenas/) para ver qué pasa en cada escena.")


# ------------------------------------------------- referencias y estilo visual

def pixeles(archivo: Path, tiempos: list[float] | None, lado: int = 48) -> np.ndarray:
    """Píxeles RGB (N x 3) de una imagen o de varios fotogramas de un video, a baja resolución."""
    bloques = []
    for t in (tiempos or [None]):
        cmd = ["ffmpeg", "-v", "error"] + (["-ss", f"{t:.3f}"] if t is not None else []) + [
            "-i", rel(archivo), "-frames:v", "1", "-vf",
            f"scale={lado}:{lado}:force_original_aspect_ratio=decrease", "-f", "rawvideo", "-pix_fmt", "rgba", "-"]
        r = subprocess.run(cmd, cwd=RAIZ, capture_output=True)
        if r.returncode == 0 and r.stdout:
            px = np.frombuffer(r.stdout, np.uint8).reshape(-1, 4)
            bloques.append(px[px[:, 3] > 128][:, :3])  # ignora lo transparente
    return np.concatenate(bloques).astype(np.float32) if bloques else np.zeros((0, 3), np.float32)


def paleta(px: np.ndarray, k: int = 6) -> list[tuple[str, float]]:
    """Colores dominantes (k-means simple). Devuelve [(#hex, proporción)]."""
    if len(px) < k:
        return []
    rng = np.random.default_rng(0)
    centros = px[rng.choice(len(px), k, replace=False)]
    for _ in range(15):
        dist = ((px[:, None, :] - centros[None, :, :]) ** 2).sum(axis=2)
        grupo = dist.argmin(axis=1)
        for j in range(k):
            if (grupo == j).any():
                centros[j] = px[grupo == j].mean(axis=0)
    cuenta = np.bincount(grupo, minlength=k) / len(px)
    out: list[tuple[str, float]] = []
    for j in np.argsort(-cuenta):
        c = centros[j]
        if any(np.abs(c - np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)])).sum() < 40 for h, _ in out):
            continue
        out.append(("#%02X%02X%02X" % tuple(int(v) for v in c), round(float(cuenta[j]), 3)))
    return out


def muestra_paleta(colores: list[tuple[str, float]], destino: Path) -> None:
    if not colores:
        return
    ancho = 600
    franjas = []
    for hexc, prop in colores:
        w = max(20, int(ancho * prop / sum(p for _, p in colores)))
        franjas.append(np.tile(np.array([int(hexc[i:i + 2], 16) for i in (1, 3, 5)], np.uint8), (80, w, 1)))
    img = np.concatenate(franjas, axis=1)
    tmp = destino.with_suffix(".ppm")
    with open(tmp, "wb") as f:
        f.write(f"P6 {img.shape[1]} {img.shape[0]} 255\n".encode() + img.tobytes())
    ejecutar(["ffmpeg", "-y", "-v", "error", "-i", rel(tmp), rel(destino)])
    tmp.unlink()


def analizar_un_archivo(ruta: Path, destino: Path, transcribir_voz: bool, marca: dict) -> dict:
    destino.mkdir(parents=True, exist_ok=True)
    ext = ruta.suffix.lower()
    res: dict = {"archivo": rel(ruta), "carpeta_analisis": rel(destino)}
    if ext in EXT_IMAGEN:
        r = ejecutar(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries",
                      "stream=width,height,pix_fmt", "-of", "json", str(ruta)])
        st = json.loads(r.stdout)["streams"][0]
        px = pixeles(ruta, None, 96)
        colores = paleta(px)
        muestra_paleta(colores, destino / "paleta.png")
        transparencia = any(x in st.get("pix_fmt", "") for x in ("rgba", "ya", "pal8")) and \
            len(px) < 0.97 * (96 * 96)
        res.update({"tipo": "imagen", "ancho": st["width"], "alto": st["height"], "paleta": colores,
                    "transparencia": transparencia})
        return res

    info = info_video(ruta)
    res.update({"tipo": "video" if info["tiene_video"] else "audio", "duracion": round(info["duracion"], 2)})
    if info["tiene_video"]:
        dur = info["duracion"]
        cambios = [c for c in detectar_cambios(rel(ruta), 0.3) if 0.2 < c < dur - 0.2]
        tomas = np.diff([0.0] + cambios + [dur])
        res.update({
            "resolucion": f"{info['ancho']}x{info['alto']}", "fps": info["fps"],
            "formato": "vertical" if info["vertical"] else "horizontal",
            "cortes_de_plano": len(cambios),
            "duracion_media_plano_s": round(float(tomas.mean()), 2),
            "cortes_por_minuto": round(len(cambios) / max(dur, 1) * 60, 1),
        })
        # hoja de contactos de todo el video (una imagen por plano, máx. 18)
        mitad = [(a + b) / 2 for a, b in zip([0.0] + cambios, cambios + [dur])]
        if len(mitad) < 8:
            mitad = list(np.linspace(dur * 0.05, dur * 0.95, 8))
        if len(mitad) > 18:
            mitad = [mitad[int(i * len(mitad) / 18)] for i in range(18)]
        fotos = []
        for i, t in enumerate(mitad, 1):
            pth = destino / f"plano_{i:02d}_{t:06.2f}.jpg"
            ejecutar(["ffmpeg", "-y", "-v", "error", "-ss", f"{t:.3f}", "-i", rel(ruta), "-frames:v", "1",
                      "-vf", "scale=540:-2", "-q:v", "3", rel(pth)])
            fotos.append(pth)
        celda = (200, 356) if info["vertical"] else (320, 180)
        hoja_contactos(fotos, destino / "hoja.png", celda, 6 if info["vertical"] else 4)
        # el gancho: primeros 3 segundos, cada 0.5 s
        gancho = []
        for i, t in enumerate(np.arange(0, min(3.01, dur), 0.5)):
            pth = destino / f"_gancho_{i:02d}.jpg"
            ejecutar(["ffmpeg", "-y", "-v", "error", "-ss", f"{t:.3f}", "-i", rel(ruta), "-frames:v", "1",
                      "-vf", "scale=540:-2", "-q:v", "3", rel(pth)])
            gancho.append(pth)
        hoja_contactos(gancho, destino / "gancho.png", celda, len(gancho))
        for g in gancho:
            g.unlink()
        colores = paleta(pixeles(ruta, list(np.linspace(dur * 0.05, dur * 0.95, 10)), 64))
        muestra_paleta(colores, destino / "paleta.png")
        res["paleta"] = colores
        res["imagenes"] = {"hoja": rel(destino / "hoja.png"), "gancho": rel(destino / "gancho.png"),
                           "paleta": rel(destino / "paleta.png")}
    if info["tiene_audio"]:
        wav = destino / "_audio16k.wav"
        extraer_audio(ruta, wav, 16000, 1)
        data, sr = leer_wav(wav)
        x = data[:, 0].astype(np.float32) / 32768
        res["volumen_medio_db"] = round(float(20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)), 1)
        if transcribir_voz:
            tmp_d = destino
            (tmp_d / "audio16k.wav").write_bytes(wav.read_bytes())
            pal = transcribir(ruta, tmp_d, marca, None)["palabras"]
            (tmp_d / "audio16k.wav").unlink()
            (destino / "transcripcion.txt").write_text(texto_con_tiempos(pal), encoding="utf-8")
            if pal:
                minutos = max(0.1, (pal[-1]["fin"] - pal[0]["inicio"]) / 60)
                res["palabras_por_minuto"] = round(len(pal) / minutos)
                res["primeras_palabras"] = " ".join(w["w"] for w in pal[:20])
                res["transcripcion"] = rel(destino / "transcripcion.txt")
        wav.unlink()
    return res


def cmd_analizar_referencias(args) -> None:
    """Analiza videos e imágenes de referencia para que el agente aprenda un estilo."""
    revisar_ffmpeg()
    cliente = resolver_cliente(args.cliente)
    marca = cargar_marca(cliente)
    base = marca["_dir"]
    if args.archivos:
        archivos = [Path(a) if Path(a).is_absolute() else (Path.cwd() / a) for a in args.archivos]
    else:
        archivos = [p for carpeta_ref in ("referencias", "plantillas") for p in sorted((base / carpeta_ref).rglob("*"))
                    if p.is_file() and p.suffix.lower() in EXT_VIDEO | EXT_IMAGEN | EXT_AUDIO
                    and "_analisis" not in p.parts]
    if not archivos:
        print(f"No hay referencias. Pon videos/imágenes en {rel(base / 'referencias')}/anteriores, "
              f"{rel(base / 'referencias')}/inspiracion o {rel(base / 'plantillas')}.")
        return
    salida_base = base / "referencias" / "_analisis"
    indice_p = salida_base / "indice.json"
    indice = leer_json(indice_p) if indice_p.exists() else {}
    for ruta in archivos:
        if not ruta.exists():
            fallar(f"No existe {ruta}")
        clave = rel(ruta)
        if clave in indice and not args.repetir:
            print(f"↺ {clave} (ya analizado; usa --repetir para rehacerlo)")
            continue
        partes = ruta.relative_to(base).parts if ruta.resolve().is_relative_to(base.resolve()) else ("otros",)
        categoria = partes[1] if len(partes) > 2 and partes[0] == "referencias" else partes[0]
        print(f"🔍 Analizando {clave} ...")
        res = analizar_un_archivo(ruta, salida_base / slug(f"{categoria}-{ruta.stem}"), args.transcribir, marca)
        res["categoria"] = {"anteriores": "video anterior de la marca", "inspiracion": "inspiración (otra marca)",
                            "plantillas": "plantilla / gráfica de la marca"}.get(categoria, categoria)
        indice[clave] = res
        escribir_json(indice_p, indice)
    print(f"\n=== REFERENCIAS DE {cliente} ===")
    for clave, r in indice.items():
        print(f"\n• {clave}  [{r['categoria']}]")
        if r["tipo"] == "imagen":
            print(f"  imagen {r['ancho']}x{r['alto']} · transparencia: {'sí (se puede usar como superposición)' if r['transparencia'] else 'no'}")
        if r.get("duracion"):
            print(f"  {r['tipo']} {r.get('resolucion', '')} · {fmt_t(r['duracion'])}"
                  + (f" · {r['cortes_por_minuto']} cortes/min · plano medio {r['duracion_media_plano_s']} s"
                     if "cortes_por_minuto" in r else ""))
        if r.get("palabras_por_minuto"):
            print(f"  voz: {r['palabras_por_minuto']} palabras/min · empieza: «{r['primeras_palabras']}»")
        if r.get("paleta"):
            print("  colores: " + ", ".join(f"{h} ({p:.0%})" for h, p in r["paleta"]))
        print(f"  mirar: {r['carpeta_analisis']}/" + (" (hoja.png, gancho.png, paleta.png)" if r["tipo"] == "video" else ""))
    print(f"\nGuía de estilo del cliente: {rel(base / 'estilo.md')} "
          f"({'existe' if (base / 'estilo.md').exists() else 'NO existe todavía: escríbela'})")


# ----------------------------------------------- búsqueda de imágenes y clips

def leer_config() -> dict:
    cfg = leer_json(CONFIG) if CONFIG.exists() else {}
    for clave, env in (("pexels_api_key", "PEXELS_API_KEY"), ("pixabay_api_key", "PIXABAY_API_KEY")):
        if os.environ.get(env):
            cfg[clave] = os.environ[env]
    return cfg


def http_json(url: str, headers: dict | None = None) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            fallar("La clave de la API de imágenes no es válida. Revisa config.json.")
        fallar(f"El banco de imágenes respondió con error {e.code}.")
    except urllib.error.URLError as e:
        fallar(f"No pude conectarme al banco de imágenes ({e.reason}). ¿Hay internet?")
    return {}


def descargar(url: str, destino: Path, headers: dict | None = None) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **(headers or {})})
    destino.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(req, timeout=120) as r, open(destino, "wb") as f:
        shutil.copyfileobj(r, f)


def orientacion_trabajo(d: Path) -> str:
    for nombre in ("info_cortado.json", "info.json"):
        p = d / nombre
        if p.exists():
            info = leer_json(p)
            if info.get("ancho"):
                r = info["alto"] / info["ancho"]
                return "vertical" if r > 1.2 else ("cuadrada" if r > 0.85 else "horizontal")
    return "vertical"


def buscar_pexels(q: str, tipo: str, orient: str, n: int, clave: str, alto_min: int) -> list[dict]:
    base = os.environ.get("PEXELS_API_BASE", "https://api.pexels.com")
    o = {"vertical": "portrait", "horizontal": "landscape", "cuadrada": "square"}[orient]
    params = urllib.parse.urlencode({"query": q, "per_page": n, "orientation": o, "locale": "es-ES"})
    hdr = {"Authorization": clave}
    out = []
    if tipo == "foto":
        for p in http_json(f"{base}/v1/search?{params}", hdr).get("photos", []):
            original = p["src"]["original"]
            out.append({
                "id": f"pexels-{p['id']}", "tipo": "foto", "ancho": p["width"], "alto": p["height"],
                "vista": p["src"].get("medium") or p["src"].get("small"),
                "url": original + ("&" if "?" in original else "?") + f"auto=compress&cs=tinysrgb&h={alto_min}",
                "ext": ".jpg", "autor": p.get("photographer", ""), "fuente": "Pexels", "pagina": p.get("url", ""),
                "descripcion": p.get("alt", ""),
            })
    else:
        for v in http_json(f"{base}/videos/search?{params}", hdr).get("videos", []):
            archivos = [f for f in v.get("video_files", []) if f.get("file_type") == "video/mp4" and f.get("height")]
            if not archivos:
                continue
            lado = lambda f: min(f["width"], f["height"])  # noqa: E731
            buenos = [f for f in archivos if lado(f) >= 1080]
            elegido = min(buenos, key=lado) if buenos else max(archivos, key=lado)
            out.append({
                "id": f"pexels-v{v['id']}", "tipo": "video", "ancho": elegido["width"], "alto": elegido["height"],
                "duracion": v.get("duration"), "vista": v.get("image"), "url": elegido["link"], "ext": ".mp4",
                "autor": v.get("user", {}).get("name", ""), "fuente": "Pexels", "pagina": v.get("url", ""),
                "descripcion": "",
            })
    return out


def buscar_pixabay(q: str, tipo: str, orient: str, n: int, clave: str) -> list[dict]:
    base = os.environ.get("PIXABAY_API_BASE", "https://pixabay.com")
    params = {"key": clave, "q": q, "per_page": max(3, n), "lang": "es", "safesearch": "true"}
    out = []
    if tipo == "foto":
        params.update({"image_type": "photo",
                       "orientation": {"vertical": "vertical", "horizontal": "horizontal"}.get(orient, "all")})
        for p in http_json(f"{base}/api/?{urllib.parse.urlencode(params)}").get("hits", []):
            out.append({
                "id": f"pixabay-{p['id']}", "tipo": "foto", "ancho": p["imageWidth"], "alto": p["imageHeight"],
                "vista": p.get("webformatURL"), "url": p.get("largeImageURL"), "ext": ".jpg",
                "autor": p.get("user", ""), "fuente": "Pixabay", "pagina": p.get("pageURL", ""),
                "descripcion": p.get("tags", ""),
            })
    else:
        for v in http_json(f"{base}/api/videos/?{urllib.parse.urlencode(params)}").get("hits", []):
            variantes = [x for x in (v.get("videos") or {}).values() if x.get("url")]
            if not variantes:
                continue
            elegido = max(variantes, key=lambda x: x.get("width", 0))
            out.append({
                "id": f"pixabay-v{v['id']}", "tipo": "video", "ancho": elegido.get("width"),
                "alto": elegido.get("height"), "duracion": v.get("duration"),
                "vista": (v.get("videos", {}).get("small", {}) or {}).get("thumbnail"),
                "url": elegido["url"], "ext": ".mp4", "autor": v.get("user", ""), "fuente": "Pixabay",
                "pagina": v.get("pageURL", ""), "descripcion": v.get("tags", ""),
            })
    return out[:n]


def cmd_buscar(args) -> None:
    d = carpeta(args.nombre)
    cfg = leer_config()
    fuente = args.fuente
    if fuente == "auto":
        fuente = "pexels" if cfg.get("pexels_api_key") else ("pixabay" if cfg.get("pixabay_api_key") else None)
    if not fuente or not cfg.get(f"{fuente}_api_key"):
        fallar("FALTA_CLAVE_API: no hay clave de Pexels ni de Pixabay en config.json "
               "(ver config.ejemplo.json y la guía del agente).")
    orient = args.orientacion or orientacion_trabajo(d)
    info = leer_json(d / ("info_cortado.json" if (d / "info_cortado.json").exists() else "info.json"))
    alto_min = max(1920, int(info.get("alto") or 1920))
    if fuente == "pexels":
        res = buscar_pexels(args.consulta, args.tipo, orient, args.n, cfg["pexels_api_key"], alto_min)
    else:
        res = buscar_pixabay(args.consulta, args.tipo, orient, args.n, cfg["pixabay_api_key"])
    if not res:
        print(f"No encontré resultados para «{args.consulta}». Prueba otra búsqueda (en inglés suele haber más).")
        return
    cand_dir = d / "recursos" / "candidatos"
    cand_dir.mkdir(parents=True, exist_ok=True)
    indice_p = d / "recursos" / "candidatos.json"
    indice = leer_json(indice_p) if indice_p.exists() else {}
    vistas = []
    for r in res:
        indice[r["id"]] = {**r, "consulta": args.consulta}
        p = cand_dir / f"{r['id']}.jpg"
        if r.get("vista") and not p.exists():
            try:
                descargar(r["vista"], p)
            except Exception:  # noqa: BLE001
                continue
        if p.exists():
            vistas.append((r, p))
    escribir_json(indice_p, indice)
    hoja = d / "recursos" / f"hoja_{slug(args.consulta)}_{args.tipo}.png"
    if vistas:
        hoja_contactos([p for _, p in vistas], hoja, (240, 320) if orient == "vertical" else (320, 200))
    print(f"🔎 «{args.consulta}» · {args.tipo}s · {orient} · {fuente.capitalize()}")
    print(f"   Hoja de contactos: {rel(hoja)}  (de izquierda a derecha, de arriba abajo)")
    for i, (r, _) in enumerate(vistas, 1):
        extra = f", {r['duracion']}s" if r.get("duracion") else ""
        desc = f" — {r['descripcion'][:60]}" if r.get("descripcion") else ""
        print(f"   {i:>2}. {r['id']}  ({r['ancho']}x{r['alto']}{extra}){desc}")
    print("Para usar uno: ./editor usar-recurso <nombre> <id>")


def cmd_usar_recurso(args) -> None:
    d = carpeta(args.nombre)
    indice_p = d / "recursos" / "candidatos.json"
    indice = leer_json(indice_p) if indice_p.exists() else {}
    for rid in args.ids:
        r = indice.get(rid)
        if not r:
            fallar(f"No encuentro '{rid}' entre los candidatos. Busca primero con ./editor buscar.")
        destino = d / "recursos" / f"{rid}{r['ext']}"
        if not destino.exists():
            print(f"⬇️  Descargando {rid} en alta calidad...")
            descargar(r["url"], destino)
        creditos_p = d / "recursos" / "creditos.json"
        creditos = leer_json(creditos_p) if creditos_p.exists() else {}
        creditos[rid] = {"autor": r.get("autor"), "fuente": r.get("fuente"), "pagina": r.get("pagina")}
        escribir_json(creditos_p, creditos)
        extra = f", dura {r['duracion']}s" if r.get("duracion") else ""
        tipo_plan = "clip" if r["tipo"] == "video" else "imagen"
        print(f"✅ {rid} → usa en el plan: {{\"tipo\": \"{tipo_plan}\", \"archivo\": \"recursos/{destino.name}\", ...}}{extra}")


def cmd_agregar_recurso(args) -> None:
    """Copia imágenes o clips propios del cliente al trabajo."""
    d = carpeta(args.nombre)
    dest_dir = d / "recursos"
    dest_dir.mkdir(parents=True, exist_ok=True)
    for archivo in args.archivos:
        p = Path(archivo)
        if not p.is_absolute():
            p = (Path.cwd() / p)
        if not p.exists():
            fallar(f"No existe {archivo}")
        destino = dest_dir / f"{slug(p.stem)}{p.suffix.lower()}"
        shutil.copy2(p, destino)
        tipo = "clip" if p.suffix.lower() in EXT_VIDEO else "imagen"
        print(f"✅ {rel(destino)} → {{\"tipo\": \"{tipo}\", \"archivo\": \"recursos/{destino.name}\"}}")


# ----------------------------------------------------------------- comandos

def cmd_preparar(args) -> None:
    revisar_ffmpeg()
    video = Path(args.video)
    if not video.is_absolute():
        video = (Path.cwd() / video).resolve()
    if not video.exists():
        fallar(f"No encuentro el archivo: {args.video}")
    if not video.resolve().is_relative_to(RAIZ):
        fallar("Copia el archivo dentro de la carpeta 'entrada/' del agente y vuelve a intentarlo.")
    cliente = resolver_cliente(args.cliente)
    marca = cargar_marca(cliente)
    d = TRABAJO / slug(video.stem)
    d.mkdir(parents=True, exist_ok=True)
    info = info_video(video)

    modo = args.modo
    if modo == "auto":
        modo = "sin-voz" if not info["tiene_audio"] else ("voz-en-off" if not info["tiene_video"] else "hablado")
    if modo != "sin-voz" and not info["tiene_audio"]:
        fallar("Este archivo no tiene audio; usa --modo sin-voz.")
    info.update({"cliente": cliente, "modo": modo})
    escribir_json(d / "info.json", info)

    if info["tiene_video"]:
        orient = "vertical" if info["vertical"] else "horizontal"
        extra = " · HDR (se convertirá a SDR)" if info["hdr"] else ""
        print(f"📹 {video.name}: {info['ancho']}x{info['alto']} ({orient}), {info['fps']:g} fps, "
              f"{fmt_t(info['duracion'])}{extra}")
    else:
        print(f"🎧 {video.name}: solo audio, {fmt_t(info['duracion'])}")
    print(f"👤 Cliente: {cliente} · Modo: {modo}")

    trans = d / "transcripcion.json"
    if info["tiene_audio"]:
        extraer_audio(video, d / "audio16k.wav", 16000, 1)
    if modo == "sin-voz":
        escribir_json(trans, {"palabras": []})
    elif trans.exists() and not args.retranscribir and leer_json(trans).get("palabras"):
        print("📝 Ya existía la transcripción; la reutilizo (usa --retranscribir para repetirla).")
    else:
        escribir_json(trans, transcribir(video, d, marca, args.modelo))
    pal = leer_json(trans)["palabras"]
    if modo != "sin-voz" and len(pal) < 3:
        print("⚠️  Casi no se detectó voz. Si es un video sin voz, repite con --modo sin-voz.")
    cortes = proponer_cortes(d, args.umbral_pausa) if modo != "sin-voz" else []
    escribir_json(d / "cortes_propuestos.json", cortes)
    print(f"\nNombre de trabajo: {d.name}\n")
    if modo == "sin-voz":
        print("Sin voz: no hay transcripción ni cortes automáticos. Mira el material con:")
        print(f"   ./editor escenas {d.name}")
        print("Puedes recortar tramos con ./editor agregar-corte --inicio --fin y luego ./editor cortar.")
        return
    print("=== TRANSCRIPCIÓN ===")
    print(texto_con_tiempos(pal))
    print("\n=== CORTES PROPUESTOS (automáticos) ===")
    print(tabla_cortes(cortes))


def cmd_texto(args) -> None:
    d = carpeta(args.nombre)
    archivo = "transcripcion_cortada.json" if args.cortado else "transcripcion.json"
    print(texto_con_tiempos(leer_json(d / archivo)["palabras"]))


def cmd_cortes(args) -> None:
    d = carpeta(args.nombre)
    print(tabla_cortes(leer_json(d / "cortes_propuestos.json")))


def cmd_agregar_corte(args) -> None:
    d = carpeta(args.nombre)
    cortes = leer_json(d / "cortes_propuestos.json")
    if args.palabras:
        pal = leer_json(d / "transcripcion.json")["palabras"]
        a, b = (int(x) for x in args.palabras.split("-"))
        if not (0 <= a <= b < len(pal)):
            fallar(f"Rango de palabras fuera de límites (0–{len(pal) - 1}).")
        inicio = pal[a]["inicio"] - 0.05
        if a > 0:
            inicio = max(inicio, pal[a - 1]["fin"] + 0.02)
        fin = pal[b + 1]["inicio"] - 0.05 if b + 1 < len(pal) else pal[b]["fin"] + 0.1
        texto = " ".join(p["w"] for p in pal[a: b + 1])
    elif args.inicio is not None and args.fin is not None:
        inicio, fin, texto = args.inicio, args.fin, ""
    else:
        fallar("Indica --palabras A-B o --inicio y --fin (en segundos).")
    cortes.append({"inicio": round(inicio, 3), "fin": round(fin, 3), "motivo": args.motivo, "texto": texto})
    cortes = unir_cortes(cortes)
    escribir_json(d / "cortes_propuestos.json", cortes)
    print(tabla_cortes(cortes))


def cmd_quitar_corte(args) -> None:
    d = carpeta(args.nombre)
    ids = parse_ids(args.ids)
    cortes = unir_cortes([c for c in leer_json(d / "cortes_propuestos.json") if c["id"] not in ids])
    escribir_json(d / "cortes_propuestos.json", cortes)
    print(tabla_cortes(cortes))


def cmd_plantilla_plan(args) -> None:
    d = carpeta(args.nombre)
    p = d / "plan.json"
    if p.exists() and not args.forzar:
        fallar(f"Ya existe {rel(p)} (usa --forzar para reemplazarlo).")
    info = leer_json(d / "info.json")
    marca = cargar_marca(info["cliente"])
    plan = {
        "estilo": marca.get("estilo", "animado"),
        "subtitulos": {"activar": info["modo"] != "sin-voz", "y": 0.70,
                       "estilo": marca.get("subtitulos_estilo", "resaltado")},
        "palabras_clave": [],
        "graficos": [{"tipo": "titulo", "inicio": 0.0, "fin": 2.5, "texto": "Título del video"}],
    }
    escribir_json(p, plan)
    print(f"📝 Plantilla creada: {rel(p)}")


def cmd_clientes(args) -> None:
    clientes = lista_clientes()
    if not clientes:
        print("NO_HAY_CLIENTES: todavía no hay clientes configurados.")
        return
    for c in clientes:
        m = cargar_marca(c)
        logo = "con logo" if ruta_cliente(m, m.get("logo")) else "sin logo"
        print(f"• {c}: {m['nombre']} · estilo {m['estilo']} · subtítulos {m['subtitulos_estilo']} · "
              f"formato {m['formato']} · letra {m['fuente']} · {logo}")


def cmd_nuevo_cliente(args) -> None:
    s = slug(args.nombre)
    dd = dir_cliente(s)
    if (dd / "marca.json").exists():
        fallar(f"El cliente '{s}' ya existe (edita {rel(dd / 'marca.json')}).")
    for sub in ("fuentes", "sonidos", "musica", "plantillas", "referencias/anteriores", "referencias/inspiracion"):
        (dd / sub).mkdir(parents=True, exist_ok=True)
    marca = {k: v for k, v in MARCA_POR_DEFECTO.items()}
    marca["nombre"] = args.nombre
    escribir_json(dd / "marca.json", marca)
    print(f"✅ Cliente creado: {rel(dd)}  (edita {rel(dd / 'marca.json')} con su marca; "
          f"logo, letras y música van en esa carpeta)")


def cmd_marca(args) -> None:
    cliente = resolver_cliente(args.cliente)
    m = cargar_marca(cliente)
    print(json.dumps({k: v for k, v in m.items() if not k.startswith("_")}, ensure_ascii=False, indent=2))
    if m.get("logo") and not ruta_cliente(m, m["logo"]):
        print(f"⚠️  El logo '{m['logo']}' no existe en {rel(m['_dir'])}.")
    guia = m["_dir"] / "estilo.md"
    print(f"Guía de estilo: {rel(guia) if guia.exists() else 'NO EXISTE (analiza referencias y escríbela)'}")
    fuentes = list((m["_dir"] / "fuentes").glob("*.[ot]tf"))
    print(f"Tipografías en la carpeta del cliente: {', '.join(f.name for f in fuentes) or '(ninguna; se usará la del sistema)'}")


def cmd_asignar_cliente(args) -> None:
    d = carpeta(args.nombre)
    cliente = resolver_cliente(args.cliente)
    for nombre in ("info.json", "info_cortado.json"):
        p = d / nombre
        if p.exists():
            info = leer_json(p)
            info["cliente"] = cliente
            escribir_json(p, info)
    print(f"✅ {d.name} ahora es del cliente {cliente}.")


def cmd_sonidos(args) -> None:
    generar_sonidos(forzar=args.forzar)
    print("🔊 Sonidos disponibles:", ", ".join(sorted(p.stem for p in SONIDOS_DIR.glob("*.wav"))))


def cmd_verificar(args) -> None:
    ok = True
    for prog in ("ffmpeg", "ffprobe"):
        estado = "✅" if shutil.which(prog) else "❌"
        ok &= bool(shutil.which(prog))
        print(f"{estado} {prog}")
    if ok:
        print("✅ conversión HDR" if tiene_zscale() else "✅ conversión HDR (básica)")
    try:
        import faster_whisper  # noqa: F401
        print("✅ faster-whisper (transcripción)")
    except ImportError:
        ok = False
        print("❌ faster-whisper (transcripción)")
    clientes = lista_clientes()
    print(f"✅ clientes: {', '.join(clientes)}" if clientes else "⚠️  NO_HAY_CLIENTES: falta configurar el primer cliente")
    cfg = leer_config()
    bancos = [n for n in ("pexels", "pixabay") if cfg.get(f"{n}_api_key")]
    print(f"✅ banco de imágenes: {', '.join(bancos)}" if bancos
          else "ℹ️  sin banco de imágenes (opcional: clave de Pexels o Pixabay en config.json)")
    if ok:
        generar_sonidos()
    print("\nTodo listo." if ok else "\nFalta instalar algo: ejecuta el instalador.")


def main() -> None:
    p = argparse.ArgumentParser(prog="editor", description="Agente editor de video")
    s = p.add_subparsers(dest="cmd", required=True)

    a = s.add_parser("preparar", help="info + transcripción + cortes propuestos")
    a.add_argument("video")
    a.add_argument("--cliente", help="cliente (carpeta en clientes/)")
    a.add_argument("--modo", default="auto", choices=["auto", "hablado", "voz-en-off", "sin-voz"])
    a.add_argument("--modelo", help="modelo de Whisper: tiny, base, small, medium, large-v3")
    a.add_argument("--umbral-pausa", type=float, default=0.45, help="pausas más largas que esto (s) se proponen cortar")
    a.add_argument("--retranscribir", action="store_true")
    a.set_defaults(f=cmd_preparar)

    a = s.add_parser("texto", help="transcripción con tiempos y número de palabra")
    a.add_argument("nombre")
    a.add_argument("--cortado", action="store_true", help="la transcripción ya cortada (tiempos finales)")
    a.set_defaults(f=cmd_texto)

    a = s.add_parser("cortes", help="ver la tabla de cortes propuestos")
    a.add_argument("nombre")
    a.set_defaults(f=cmd_cortes)

    a = s.add_parser("agregar-corte", help="agregar un corte (por palabras o por tiempos)")
    a.add_argument("nombre")
    a.add_argument("--palabras", help="rango de nº de palabra, ej. 40-46")
    a.add_argument("--inicio", type=float)
    a.add_argument("--fin", type=float)
    a.add_argument("--motivo", default="corte manual")
    a.set_defaults(f=cmd_agregar_corte)

    a = s.add_parser("quitar-corte", help="quitar cortes propuestos por id, ej. 3,5-7")
    a.add_argument("nombre")
    a.add_argument("ids")
    a.set_defaults(f=cmd_quitar_corte)

    a = s.add_parser("cortar", help="aplicar los cortes aprobados y el formato de salida")
    a.add_argument("nombre")
    a.add_argument("--aprobar", required=True, help="'todos', 'ninguno' o ids: 1,2,5-9")
    a.add_argument("--excluir", help="ids a no cortar aunque estén en --aprobar")
    a.add_argument("--formato", help="9:16, 1:1, 4:5, 16:9 u original (por defecto el del cliente)")
    a.add_argument("--vertical", action="store_true", help="atajo de --formato 9:16")
    a.add_argument("--centro-x", type=float, default=0.5, help="dónde centrar el recorte horizontal (0 a 1)")
    a.add_argument("--centro-y", type=float, default=0.5, help="dónde centrar el recorte vertical (0 a 1)")
    a.set_defaults(f=cmd_cortar)

    a = s.add_parser("escenas", help="detectar escenas y crear hoja de contactos")
    a.add_argument("nombre")
    a.add_argument("--umbral", type=float, default=0.3, help="sensibilidad del cambio de escena (0.1–0.6)")
    a.add_argument("--cada", type=float, help="tomar una imagen cada N segundos")
    a.add_argument("--original", action="store_true", help="usar el video original aunque ya esté cortado")
    a.set_defaults(f=cmd_escenas)

    a = s.add_parser("analizar-referencias", help="analizar videos e imágenes de referencia de un cliente")
    a.add_argument("archivos", nargs="*", help="archivos concretos (por defecto todo referencias/ y plantillas/)")
    a.add_argument("--cliente")
    a.add_argument("--transcribir", action="store_true", help="transcribir la voz (ritmo y ganchos)")
    a.add_argument("--repetir", action="store_true", help="volver a analizar aunque ya esté hecho")
    a.set_defaults(f=cmd_analizar_referencias)

    a = s.add_parser("buscar", help="buscar imágenes o clips de apoyo (Pexels / Pixabay)")
    a.add_argument("nombre")
    a.add_argument("consulta")
    a.add_argument("--tipo", default="foto", choices=["foto", "video"])
    a.add_argument("--n", type=int, default=8)
    a.add_argument("--fuente", default="auto", choices=["auto", "pexels", "pixabay"])
    a.add_argument("--orientacion", choices=["vertical", "horizontal", "cuadrada"])
    a.set_defaults(f=cmd_buscar)

    a = s.add_parser("usar-recurso", help="descargar en alta calidad uno o varios candidatos")
    a.add_argument("nombre")
    a.add_argument("ids", nargs="+")
    a.set_defaults(f=cmd_usar_recurso)

    a = s.add_parser("agregar-recurso", help="usar imágenes o clips propios")
    a.add_argument("nombre")
    a.add_argument("archivos", nargs="+")
    a.set_defaults(f=cmd_agregar_recurso)

    a = s.add_parser("plantilla-plan", help="crear plan.json de gráficos de ejemplo")
    a.add_argument("nombre")
    a.add_argument("--forzar", action="store_true")
    a.set_defaults(f=cmd_plantilla_plan)

    a = s.add_parser("captura", help="PNG de uno o varios instantes con todo aplicado")
    a.add_argument("nombre")
    a.add_argument("--t", type=float, nargs="+", required=True)
    a.set_defaults(f=cmd_captura)

    a = s.add_parser("render", help="renderizar el video final a entrega/<cliente>/")
    a.add_argument("nombre")
    a.add_argument("--rapido", action="store_true", help="vista previa rápida en baja calidad")
    a.set_defaults(f=cmd_render)

    a = s.add_parser("clientes", help="listar clientes")
    a.set_defaults(f=cmd_clientes)

    a = s.add_parser("nuevo-cliente", help="crear la carpeta de un cliente")
    a.add_argument("nombre")
    a.set_defaults(f=cmd_nuevo_cliente)

    a = s.add_parser("marca", help="ver la configuración de marca de un cliente")
    a.add_argument("--cliente")
    a.set_defaults(f=cmd_marca)

    a = s.add_parser("asignar-cliente", help="cambiar el cliente de un trabajo")
    a.add_argument("nombre")
    a.add_argument("cliente")
    a.set_defaults(f=cmd_asignar_cliente)

    a = s.add_parser("sonidos", help="generar los efectos de sonido")
    a.add_argument("--forzar", action="store_true")
    a.set_defaults(f=cmd_sonidos)

    a = s.add_parser("verificar", help="comprobar que todo está instalado")
    a.set_defaults(f=cmd_verificar)

    args = p.parse_args()
    args.f(args)


if __name__ == "__main__":
    main()
