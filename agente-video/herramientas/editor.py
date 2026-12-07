#!/usr/bin/env python3
"""
Motor del Agente Editor de Video.

Claude Code usa estos comandos (a través del lanzador ./editor) para editar
videos hablados a cámara: transcribir, proponer cortes, cortar, agregar
subtítulos con la marca, gráficos animados y sonidos, y renderizar.

Uso rápido:
  ./editor preparar entrada/mi-video.mp4      # info + transcripción + cortes propuestos
  ./editor texto mi-video                     # transcripción con tiempos y nº de palabra
  ./editor agregar-corte mi-video --palabras 40-46 --motivo "repetición"
  ./editor cortes mi-video                    # ver la tabla de cortes propuestos
  ./editor cortar mi-video --aprobar todos    # aplica los cortes aprobados
  ./editor plantilla-plan mi-video            # crea trabajo/mi-video/plan.json de ejemplo
  ./editor captura mi-video --t 3.2           # PNG de ese instante con gráficos (para revisar)
  ./editor render mi-video                    # video final en entrega/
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
import wave
from pathlib import Path

import numpy as np

RAIZ = Path(__file__).resolve().parent.parent
TRABAJO = RAIZ / "trabajo"
ENTREGA = RAIZ / "entrega"
MARCA_DIR = RAIZ / "marca"
SONIDOS_DIR = RAIZ / "herramientas" / "sonidos"

MULETILLAS = {
    "eh", "ehh", "eeh", "ehm", "em", "emm", "mm", "mmm", "hmm", "hm", "mhm",
    "ah", "aah", "ahh", "uh", "uhm", "um", "umm", "eeeh",
}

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
    "palabras_por_linea": 3,
    "sonidos": True,
    "volumen_sonidos": 0.35,
    "idioma": "es",
    "modelo_transcripcion": "small",
}


# ----------------------------------------------------------------- utilidades

def fallar(msg: str) -> None:
    print(f"\n❌ {msg}", file=sys.stderr)
    sys.exit(1)


def ejecutar(cmd: list[str], silencioso: bool = True) -> subprocess.CompletedProcess:
    r = subprocess.run(cmd, cwd=RAIZ, capture_output=silencioso, text=True)
    if r.returncode != 0:
        detalle = (r.stderr or "")[-2500:] if silencioso else ""
        fallar(f"Falló el comando: {' '.join(cmd[:3])} ...\n{detalle}")
    return r


def revisar_ffmpeg() -> None:
    for prog in ("ffmpeg", "ffprobe"):
        if shutil.which(prog) is None:
            fallar(f"No encuentro '{prog}'. Ejecuta el instalador o instala ffmpeg.")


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
    return p.resolve().relative_to(RAIZ).as_posix()


def carpeta(nombre: str) -> Path:
    d = TRABAJO / slug(Path(nombre).stem if "." in nombre else nombre)
    if not d.exists():
        fallar(f"No existe trabajo/{d.name}. Primero ejecuta: ./editor preparar entrada/<video>")
    return d


def cargar_marca() -> dict:
    p = MARCA_DIR / "marca.json"
    marca = json.loads(json.dumps(MARCA_POR_DEFECTO))
    if p.exists():
        datos = leer_json(p)
        colores = datos.pop("colores", {})
        marca.update(datos)
        marca["colores"].update(colores)
    return marca


def fmt_t(s: float) -> str:
    m, s = divmod(max(0.0, s), 60)
    return f"{int(m):02d}:{s:05.2f}"


# --------------------------------------------------------------- info de video

def info_video(ruta: Path) -> dict:
    r = ejecutar([
        "ffprobe", "-v", "error", "-print_format", "json",
        "-show_streams", "-show_format", str(ruta),
    ])
    d = json.loads(r.stdout)
    v = next((s for s in d["streams"] if s["codec_type"] == "video"), None)
    a = next((s for s in d["streams"] if s["codec_type"] == "audio"), None)
    if v is None:
        fallar("El archivo no tiene video.")
    if a is None:
        fallar("El video no tiene audio; este agente está pensado para videos hablados.")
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
    # fps "bonitos" para evitar derivas (29.97, 30, 59.94, 60, 25, 24...)
    comun = min((23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120), key=lambda c: abs(fps - c))
    if abs(fps - comun) < 0.02:
        fps = comun
    return {
        "archivo": rel(ruta) if ruta.resolve().is_relative_to(RAIZ) else str(ruta),
        "ancho": w,
        "alto": h,
        "fps": fps,
        "duracion": float(d["format"]["duration"]),
        "vertical": h > w,
        "canales_audio": int(a.get("channels", 2)),
    }


def extraer_audio(video: Path, destino: Path, sr: int, canales: int) -> None:
    ejecutar([
        "ffmpeg", "-y", "-v", "error", "-i", str(video), "-vn",
        "-ac", str(canales), "-ar", str(sr), "-c:a", "pcm_s16le", str(destino),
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
    extraer_audio(video, wav16, 16000, 1)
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
            print(f"   {fmt_t(w.start)}  {texto}", end="\r")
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

    if not pal:
        return []
    # inicio y final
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


def cmd_cortar(args) -> None:
    revisar_ffmpeg()
    d = carpeta(args.nombre)
    info = leer_json(d / "info.json")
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
    print(f"✂️  Aplicando {len(aprobados)} cortes → {len(segs)} tramos...")

    # Audio: cortar en numpy con micro-fundidos de 8 ms para evitar clics
    sr = 48000
    canales = 2 if info["canales_audio"] >= 2 else 1
    wav = d / "audio48k.wav"
    extraer_audio(RAIZ / info["archivo"], wav, sr, canales)
    audio, _ = leer_wav(wav)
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
        partes.append(p)
    escribir_wav(d / "audio_cortado.wav", np.concatenate(partes), sr)

    # Video: seleccionar fotogramas de los tramos que se mantienen
    medio = 0.5 / fps
    expr = "+".join(f"between(t,{a - medio:.5f},{b - medio:.5f})" for a, b in segs)
    filtros = [f"select='{expr}'", f"setpts=N/({fps}*TB)"]
    ancho, alto = info["ancho"], info["alto"]
    if args.vertical and not info["vertical"]:
        nuevo_ancho = int(alto * 9 / 16) // 2 * 2
        x = int((ancho - nuevo_ancho) * args.centro_x)
        x = min(max(0, x), ancho - nuevo_ancho)
        filtros.append(f"crop={nuevo_ancho}:{alto}:{x}:0")
        ancho = nuevo_ancho
    (d / "filtro_cortes.txt").write_text(f"[0:v]{','.join(filtros)},format=yuv420p[v]", encoding="utf-8")
    salida = d / "cortado.mp4"
    ejecutar([
        "ffmpeg", "-y", "-v", "error", "-i", info["archivo"], "-i", rel(d / "audio_cortado.wav"),
        "-filter_complex_script", rel(d / "filtro_cortes.txt"),
        "-map", "[v]", "-map", "1:a", "-r", str(fps), "-fps_mode", "cfr",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "14",
        "-c:a", "aac", "-b:a", "256k", rel(salida),
    ])
    pal = leer_json(d / "transcripcion.json")["palabras"]
    nueva_dur = sum(b - a for a, b in segs)
    escribir_json(d / "transcripcion_cortada.json", {"palabras": remapear(pal, segs)})
    escribir_json(d / "info_cortado.json", {
        **info, "archivo": rel(salida), "ancho": ancho, "alto": alto,
        "duracion": nueva_dur, "vertical": alto > ancho,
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
    return f"&H{alfa:02X}{b}{g}{r}".upper().replace("&H", "&H", 1)


def t_ass(s: float) -> str:
    s = max(0.0, s)
    h = int(s // 3600)
    m = int((s % 3600) // 60)
    sec = s % 60
    cs = int(round((sec - int(sec)) * 100))
    if cs == 100:
        sec, cs = int(sec) + 1, 0
    return f"{h}:{m:02d}:{int(sec):02d}.{cs:02d}"


def limpiar_ass(t: str) -> str:
    return t.replace("\\", "/").replace("{", "(").replace("}", ")").replace("\n", " ")


def envolver(texto: str, max_chars: int) -> list[str]:
    lineas, actual = [], ""
    for p in texto.split():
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
        self.vertical = alto > ancho
        self.base = min(ancho, alto)
        if self.vertical:
            # Zonas que tapan TikTok / Reels / Shorts: arriba (pestañas),
            # abajo (descripción y audio) y a la derecha (botones).
            self.x_min, self.x_max = 0.06, 0.82
            self.y_min, self.y_max = 0.12, 0.76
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
    "circulo": "pop", "subrayado": "click",
}


def construir_ass(info: dict, pal: list[dict], plan: dict, marca: dict) -> tuple[str, list[tuple[float, str]]]:
    L = Lienzo(info["ancho"], info["alto"])
    col = marca["colores"]
    estilo = plan.get("estilo") or marca.get("estilo", "animado")
    animado = estilo != "sobrio"
    fuente = marca.get("fuente", "Montserrat")
    t_sub = int(L.base * (0.068 if L.vertical else 0.06))
    borde = max(3, int(t_sub * 0.09))

    cfg_sub = plan.get("subtitulos", {})
    y_sub = float(cfg_sub.get("y", 0.70 if L.vertical else 0.86))
    y_sub = min(max(y_sub, L.y_min + 0.05), L.y_max)
    margen_v = int(L.H * (1 - y_sub))
    margen_l = int(L.W * L.x_min)
    margen_r = int(L.W * (1 - L.x_max))

    cab = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {L.W}
PlayResY: {L.H}
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,{fuente},{t_sub},{color_ass(col['texto'])},{color_ass(col['resaltado'])},{color_ass(col['borde'])},{color_ass('#000000', 0x80)},-1,0,0,0,100,100,0,0,1,{borde},{0 if not animado else max(1, borde // 2)},2,{margen_l},{margen_r},{margen_v},1
Style: Titulo,{fuente},{int(t_sub * 1.1)},{color_ass(col['texto'])},{color_ass(col['texto'])},{color_ass(col['acento'])},{color_ass(col['acento'])},-1,0,0,0,100,100,0,0,3,{int(t_sub * 0.32)},0,5,0,0,0,1
Style: Caja,{fuente},{int(t_sub * 0.78)},{color_ass(col['texto'])},{color_ass(col['texto'])},{color_ass(col['caja'], 0x20)},{color_ass(col['caja'], 0x20)},-1,0,0,0,100,100,0,0,3,{int(t_sub * 0.3)},0,5,0,0,0,1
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
    if cfg_sub.get("activar", True):
        claves = {normalizar_palabra(p) for p in plan.get("palabras_clave", [])}
        max_pal = int(cfg_sub.get("palabras_por_linea", marca.get("palabras_por_linea", 3)))
        max_chars = 18 if L.vertical else 32
        mayus = marca.get("mayusculas", True)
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
                a = w["inicio"] if k > 0 else min(w["inicio"], w["inicio"])
                b = g[k + 1]["inicio"] if k + 1 < len(g) else fin_grupo
                if b - a < 0.02:
                    continue
                partes = []
                for j, x in enumerate(g):
                    t = x["w"].strip()
                    t = re.sub(r"[.,;:]+$", "", t)
                    t = t.upper() if mayus else t
                    t = limpiar_ass(t)
                    es_clave = normalizar_palabra(x["w"]) in claves
                    if j == k:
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
                evento(1, a, b, "Sub", entrada + " ".join(partes))

    # ---- gráficos
    for gfx in plan.get("graficos", []):
        tipo = gfx.get("tipo")
        a = float(gfx["inicio"])
        b = float(gfx.get("fin", a + 2.0))
        if b <= a:
            continue
        sonido = gfx.get("sonido", SONIDO_POR_GRAFICO.get(tipo))
        fad = "\\fad(120,150)" if animado else "\\fad(220,220)"

        if tipo == "titulo":
            x, y = L.px(gfx.get("x", L.centro_x), gfx.get("y", 0.2))
            lineas = envolver(limpiar_ass(gfx["texto"]).upper(), 16 if L.vertical else 28)
            mov = f"\\move({x},{y - int(L.H * 0.03)},{x},{y},0,220)" if animado else f"\\pos({x},{y})"
            evento(5, a, b, "Titulo", f"{{{mov}{fad}}}" + "\\N".join(lineas))

        elif tipo == "caja":
            x, y = L.px(gfx.get("x", L.centro_x), gfx.get("y", 0.3))
            lineas = envolver(limpiar_ass(gfx["texto"]), 22 if L.vertical else 36)
            entrada = "\\fscx70\\fscy70\\t(0,160,\\fscx100\\fscy100)" if animado else ""
            evento(5, a, b, "Caja", f"{{\\pos({x},{y}){fad}{entrada}}}" + "\\N".join(lineas))

        elif tipo == "notificacion":
            ancho = int(L.W * (0.74 if L.vertical else 0.4))
            lineas = envolver(limpiar_ass(gfx["texto"]), 34 if L.vertical else 40)[:3]
            tam = int(t_sub * 0.5)
            alto = int(tam * (2.6 + 1.25 * len(lineas)))
            x0 = int(L.W * L.centro_x - ancho / 2) if L.vertical else int(L.W * 0.95) - ancho
            y1 = int(L.H * gfx.get("y", 0.13))
            y0 = -alto - 10 if animado else y1
            dur_ms = int((b - a) * 1000)
            mv = lambda dx, dy: f"\\move({x0 + dx},{y0 + dy},{x0 + dx},{y1 + dy},0,280)"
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
            base_tags = f"\\an7\\org({tx},{ty})\\frz{ang}\\1c{color_ass(col['acento'])}\\bord{max(2, grosor // 4)}\\3c{color_ass('#FFFFFF')}\\shad0{fad}"
            if animado:
                pos = f"\\move({px_ + ex},{py_ + ey},{px_},{py_},0,250)"
            else:
                pos = f"\\pos({px_},{py_})"
            evento(5, a, b, "Grafico", f"{{{pos}{base_tags}\\p1}}{forma}")

        elif tipo == "circulo":
            cx, cy = L.px(gfx.get("x", 0.5), gfx.get("y", 0.45))
            r = int(L.base * float(gfx.get("tam", 0.12)))
            grosor = max(6, int(r * 0.09))
            entrada = "\\fscx0\\fscy0\\t(0,220,\\fscx100\\fscy100)" if animado else ""
            evento(5, a, b, "Grafico",
                   f"{{\\an5\\pos({cx},{cy})\\1a&HFF&\\3c{color_ass(col['acento'])}\\bord{grosor}\\shad0{fad}{entrada}\\p1}}{dibujo_circulo(r)}")

        elif tipo == "subrayado":
            x, y = L.px(gfx.get("x", 0.2), gfx.get("y", 0.5))
            ancho = int(L.W * float(gfx.get("ancho", 0.5)))
            ancho = min(ancho, int(L.W * L.x_max) - x)
            grosor = max(8, int(L.base * 0.014))
            evento(5, a, b, "Grafico",
                   f"{{\\an4\\pos({x},{y})\\1c{color_ass(col['resaltado'])}\\bord0\\shad0{fad}\\clip({x},{y - grosor * 2},{x + 1},{y + grosor * 2})\\t(0,300,\\clip({x},{y - grosor * 2},{x + ancho},{y + grosor * 2}))\\p1}}"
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

    # pop: burbuja corta con caída de tono
    n = int(0.12 * sr)
    t = np.arange(n) / sr
    f = 900 * np.exp(-t * 25) + 300
    guardar("pop", np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-t * 40) * _env(n, 0.002, sr))

    # click: golpecito seco
    n = int(0.05 * sr)
    t = np.arange(n) / sr
    guardar("click", (np.sin(2 * np.pi * 2200 * t) * 0.6 + rng.normal(0, 0.4, n)) * np.exp(-t * 140))

    # ding: campanita de notificación
    n = int(0.9 * sr)
    t = np.arange(n) / sr
    x = (np.sin(2 * np.pi * 1318.5 * t) + 0.5 * np.sin(2 * np.pi * 1975.5 * t) * np.exp(-t * 3)) * np.exp(-t * 5)
    guardar("ding", x * _env(n, 0.003, sr))

    def barrido(dur, f0, f1, ancho_banda):
        n = int(dur * sr)
        ruido = rng.normal(0, 1, n)
        espectro = np.fft.rfft(ruido)
        frec = np.fft.rfftfreq(n, 1 / sr)
        salida = np.zeros(n)
        bloques = 24
        for k in range(bloques):
            fc = f0 * (f1 / f0) ** (k / (bloques - 1))
            filtro = np.exp(-0.5 * ((frec - fc) / ancho_banda) ** 2)
            parte = np.fft.irfft(espectro * filtro, n)
            ventana = np.zeros(n)
            i0, i1 = int(n * k / bloques), int(n * (k + 1) / bloques)
            ventana[i0:i1] = 1
            salida += parte * ventana
        t = np.arange(n) / sr
        env = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 1.5
        return salida * env

    guardar("whoosh", barrido(0.45, 400, 3500, 600))
    guardar("swoosh", barrido(0.28, 2500, 700, 500))


def mezclar_audio(eventos: list[tuple[float, str]], volumen: float, d: Path) -> Path:
    """Suma los efectos de sonido a la voz ya cortada (en Python, sin perder el final del audio)."""
    voz, sr = leer_wav(d / "audio_cortado.wav")
    if not eventos:
        return d / "audio_cortado.wav"
    generar_sonidos()
    mezcla = voz.astype(np.float32) / 32768.0
    cache: dict[str, np.ndarray] = {}
    for t, nombre in eventos:
        if nombre not in cache:
            p = MARCA_DIR / "sonidos" / f"{nombre}.wav"
            if not p.exists():
                p = SONIDOS_DIR / f"{nombre}.wav"
            if not p.exists():
                print(f"⚠️  No encuentro el sonido '{nombre}', se omite.")
                cache[nombre] = np.zeros(1, np.float32)
                continue
            tmp = d / f"_sfx_{nombre}.wav"
            ejecutar(["ffmpeg", "-y", "-v", "error", "-i", rel(p), "-ac", "1", "-ar", str(sr), "-c:a", "pcm_s16le", rel(tmp)])
            x, _ = leer_wav(tmp)
            cache[nombre] = x[:, 0].astype(np.float32) / 32768.0
        x = cache[nombre]
        i = int(t * sr)
        j = min(len(mezcla), i + len(x))
        if i < len(mezcla):
            mezcla[i:j] += x[: j - i, None] * volumen
    # limitador suave para que nunca sature
    mezcla = np.tanh(mezcla * 1.1) / np.tanh(1.1)
    salida = d / "audio_mezcla.wav"
    escribir_wav(salida, (np.clip(mezcla, -1, 1) * 32767).astype(np.int16), sr)
    return salida


# ------------------------------------------------------------------- render

def preparar_ass(d: Path, marca: dict) -> tuple[dict, Path, list]:
    base = d / "info_cortado.json"
    if not base.exists():
        fallar("Aún no hay video cortado. Ejecuta primero: ./editor cortar <nombre> --aprobar ...")
    info = leer_json(base)
    pal = leer_json(d / "transcripcion_cortada.json")["palabras"]
    plan_p = d / "plan.json"
    plan = leer_json(plan_p) if plan_p.exists() else {}
    ass, sonidos = construir_ass(info, pal, plan, marca)
    ruta = d / "subtitulos.ass"
    ruta.write_text(ass, encoding="utf-8")
    return info, ruta, sonidos


def filtro_video(info: dict, ass: Path, marca: dict, con_logo: bool) -> tuple[str, list[str]]:
    fuentes = MARCA_DIR / "fuentes"
    fuentes.mkdir(parents=True, exist_ok=True)
    f = f"[0:v]ass=filename='{rel(ass)}':fontsdir='{rel(fuentes)}'"
    entradas: list[str] = []
    logo = marca.get("logo")
    if con_logo and logo and (RAIZ / logo).exists():
        L = Lienzo(info["ancho"], info["alto"])
        ancho_logo = int(L.W * (0.16 if L.vertical else 0.09)) // 2 * 2
        pos = marca.get("logo_posicion", "arriba-izquierda")
        mx = int(L.W * L.x_min)
        my = int(L.H * (L.y_min - 0.02 if L.vertical else 0.05))
        x = f"{mx}" if "izquierda" in pos else f"main_w-overlay_w-{int(L.W * (1 - L.x_max))}"
        y = f"{my}" if "arriba" in pos else f"main_h-overlay_h-{int(L.H * (1 - L.y_max))}"
        entradas = ["-i", logo]
        f += f"[base];[1:v]scale={ancho_logo}:-1,format=rgba,colorchannelmixer=aa=0.9[lg];[base][lg]overlay={x}:{y}"
    return f + "[v]", entradas


def cmd_render(args) -> None:
    revisar_ffmpeg()
    d = carpeta(args.nombre)
    marca = cargar_marca()
    info, ass, sonidos = preparar_ass(d, marca)
    filtro, entradas_logo = filtro_video(info, ass, marca, con_logo=True)
    audio = mezclar_audio(sonidos if marca.get("sonidos", True) else [],
                          float(marca.get("volumen_sonidos", 0.35)), d)

    cmd = ["ffmpeg", "-y", "-v", "error", "-stats", "-i", info["archivo"], *entradas_logo, "-i", rel(audio)]
    mapa_a = f"{1 + (1 if entradas_logo else 0)}:a"
    (d / "filtro_render.txt").write_text(filtro, encoding="utf-8")

    ENTREGA.mkdir(exist_ok=True)
    if args.rapido:
        cmd += ["-filter_complex_script", rel(d / "filtro_render.txt"), "-map", "[v]", "-map", mapa_a,
                "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28", "-c:a", "aac", "-b:a", "128k",
                rel(d / "vista_previa.mp4")]
        destino = d / "vista_previa.mp4"
    else:
        destino = ENTREGA / f"{d.name}_final.mp4"
        cmd += ["-filter_complex_script", rel(d / "filtro_render.txt"), "-map", "[v]", "-map", mapa_a,
                "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p",
                "-profile:v", "high", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", rel(destino)]
    print("🎬 Renderizando...")
    ejecutar(cmd, silencioso=False)
    print(f"✅ Listo: {rel(destino)}  ({fmt_t(info['duracion'])}, {info['ancho']}x{info['alto']})")


def cmd_captura(args) -> None:
    revisar_ffmpeg()
    d = carpeta(args.nombre)
    marca = cargar_marca()
    info, ass, _ = preparar_ass(d, marca)
    filtro, entradas_logo = filtro_video(info, ass, marca, con_logo=True)
    capturas = d / "capturas"
    capturas.mkdir(exist_ok=True)
    salidas = []
    for t in args.t:
        out = capturas / f"t{t:07.2f}.png"
        f = filtro + ";[v]scale=iw/2:-2[s]"
        ejecutar([
            "ffmpeg", "-y", "-v", "error", "-ss", f"{t}", "-copyts", "-i", info["archivo"], *entradas_logo,
            "-filter_complex", f, "-map", "[s]", "-frames:v", "1", rel(out),
        ])
        salidas.append(rel(out))
    print("🖼️  Capturas (ábrelas con la herramienta de lectura de imágenes para revisarlas):")
    for s in salidas:
        print("   " + s)


# ----------------------------------------------------------------- comandos

def cmd_preparar(args) -> None:
    revisar_ffmpeg()
    video = Path(args.video)
    if not video.is_absolute():
        video = (Path.cwd() / video).resolve()
    if not video.exists():
        fallar(f"No encuentro el video: {args.video}")
    d = TRABAJO / slug(video.stem)
    d.mkdir(parents=True, exist_ok=True)
    marca = cargar_marca()
    info = info_video(video)
    if not video.resolve().is_relative_to(RAIZ):
        fallar("Copia el video dentro de la carpeta 'entrada/' del agente y vuelve a intentarlo.")
    escribir_json(d / "info.json", info)
    orient = "vertical" if info["vertical"] else "horizontal"
    print(f"📹 {video.name}: {info['ancho']}x{info['alto']} ({orient}), {info['fps']:.2f} fps, {fmt_t(info['duracion'])}")
    trans = d / "transcripcion.json"
    if trans.exists() and not args.retranscribir:
        print("📝 Ya existía la transcripción; la reutilizo (usa --retranscribir para repetirla).")
    else:
        escribir_json(trans, transcribir(video, d, marca, args.modelo))
    if not (d / "audio16k.wav").exists():
        extraer_audio(video, d / "audio16k.wav", 16000, 1)
    cortes = proponer_cortes(d, args.umbral_pausa)
    escribir_json(d / "cortes_propuestos.json", cortes)
    pal = leer_json(trans)["palabras"]
    print(f"\nNombre de trabajo: {d.name}\n")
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
    cortes = [c for c in leer_json(d / "cortes_propuestos.json") if c["id"] not in ids]
    cortes = unir_cortes(cortes)
    escribir_json(d / "cortes_propuestos.json", cortes)
    print(tabla_cortes(cortes))


def cmd_plantilla_plan(args) -> None:
    d = carpeta(args.nombre)
    p = d / "plan.json"
    if p.exists() and not args.forzar:
        fallar(f"Ya existe {rel(p)} (usa --forzar para reemplazarlo).")
    marca = cargar_marca()
    escribir_json(p, {
        "estilo": marca.get("estilo", "animado"),
        "subtitulos": {"activar": True, "y": 0.70, "palabras_por_linea": marca.get("palabras_por_linea", 3)},
        "palabras_clave": [],
        "graficos": [
            {"tipo": "titulo", "inicio": 0.0, "fin": 2.5, "texto": "Título del video"},
        ],
    })
    print(f"📝 Plantilla creada: {rel(p)}")


def cmd_marca(args) -> None:
    p = MARCA_DIR / "marca.json"
    if not p.exists():
        print("NO_CONFIGURADA: no existe marca/marca.json. Hay que hacer la configuración de marca.")
        return
    m = cargar_marca()
    print(json.dumps(m, ensure_ascii=False, indent=2))
    if m.get("logo") and not (RAIZ / m["logo"]).exists():
        print(f"⚠️  El logo '{m['logo']}' no existe.")


def cmd_sonidos(args) -> None:
    generar_sonidos(forzar=args.forzar)
    print("🔊 Sonidos disponibles:", ", ".join(sorted(p.stem for p in SONIDOS_DIR.glob("*.wav"))))


def cmd_verificar(args) -> None:
    ok = True
    for prog in ("ffmpeg", "ffprobe"):
        estado = "✅" if shutil.which(prog) else "❌"
        ok &= bool(shutil.which(prog))
        print(f"{estado} {prog}")
    try:
        import faster_whisper  # noqa: F401
        print("✅ faster-whisper (transcripción)")
    except ImportError:
        ok = False
        print("❌ faster-whisper (transcripción)")
    print("✅ marca configurada" if (MARCA_DIR / "marca.json").exists() else "⚠️  marca sin configurar")
    if ok:
        generar_sonidos()
    print("\nTodo listo." if ok else "\nFalta instalar algo: ejecuta el instalador.")


def main() -> None:
    p = argparse.ArgumentParser(prog="editor", description="Agente editor de video")
    s = p.add_subparsers(dest="cmd", required=True)

    a = s.add_parser("preparar", help="info + transcripción + cortes propuestos")
    a.add_argument("video")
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

    a = s.add_parser("cortar", help="aplicar los cortes aprobados")
    a.add_argument("nombre")
    a.add_argument("--aprobar", required=True, help="'todos', 'ninguno' o ids: 1,2,5-9")
    a.add_argument("--excluir", help="ids a no cortar aunque estén en --aprobar")
    a.add_argument("--vertical", action="store_true", help="recortar un video horizontal a 9:16")
    a.add_argument("--centro-x", type=float, default=0.5, help="dónde centrar el recorte vertical (0 a 1)")
    a.set_defaults(f=cmd_cortar)

    a = s.add_parser("plantilla-plan", help="crear plan.json de gráficos de ejemplo")
    a.add_argument("nombre")
    a.add_argument("--forzar", action="store_true")
    a.set_defaults(f=cmd_plantilla_plan)

    a = s.add_parser("captura", help="PNG de uno o varios instantes con subtítulos y gráficos")
    a.add_argument("nombre")
    a.add_argument("--t", type=float, nargs="+", required=True)
    a.set_defaults(f=cmd_captura)

    a = s.add_parser("render", help="renderizar el video final a entrega/")
    a.add_argument("nombre")
    a.add_argument("--rapido", action="store_true", help="vista previa rápida en baja calidad")
    a.set_defaults(f=cmd_render)

    a = s.add_parser("marca", help="ver la configuración de marca")
    a.set_defaults(f=cmd_marca)

    a = s.add_parser("sonidos", help="generar los efectos de sonido")
    a.add_argument("--forzar", action="store_true")
    a.set_defaults(f=cmd_sonidos)

    a = s.add_parser("verificar", help="comprobar que todo está instalado")
    a.set_defaults(f=cmd_verificar)

    args = p.parse_args()
    args.f(args)


if __name__ == "__main__":
    main()
