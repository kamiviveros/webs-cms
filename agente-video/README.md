# 🎬 Agente Editor de Video con IA

Un editor de video que vive en tu computadora. Grabas hablando a cámara, le das
el video y él **corta**, **subtitula**, **anima** y te entrega el video listo
para **TikTok, Reels y YouTube Shorts**, con tu marca, tus colores y tu letra,
sin abrir ningún programa de edición.

Funciona con **Claude Code** (necesitas tu propia suscripción de Claude). Todo
se procesa en tu computadora y **no publica nada por ti**.

## Qué hace por ti

- ✂️ **Cortes**: quita silencios, muletillas ("eh", "mmm"), palabras repetidas y
  tomas en las que te equivocaste. **Tú apruebas cada corte** antes de que se haga.
- 💬 **Subtítulos con tu marca**: palabra por palabra, con tus colores, tu letra y
  la palabra que dices resaltada.
- ✨ **Gráficos y animaciones**: títulos, cajas de texto, notificaciones tipo
  celular, flechas, círculos y subrayados.
- 🔊 **Sonidos sutiles** en cada animación (pop, whoosh, ding…).
- 🎯 **Pensado para redes verticales**: respeta las zonas que tapan TikTok/Reels
  (arriba, abajo y botones de la derecha) y aparta los textos de tu cara.
- 🎞️ Te entrega el video **en la misma calidad** con la que grabaste. Si es
  horizontal, puede recortarlo a vertical 9:16.

## Instalación (una sola vez)

1. Descarga esta carpeta (`agente-video`) a tu computadora, por ejemplo en
   Documentos.
2. **Mac**: doble clic en `instalar-mac.command`.
   (Si macOS no lo deja abrir: clic derecho → Abrir → Abrir.)
   **Windows**: doble clic en `instalar-windows.bat`.
3. El instalador pone todo lo necesario: ffmpeg (motor de video), Python, el
   modelo de transcripción y Claude Code. Tarda unos minutos.

## Cómo se usa

1. Abre la Terminal en la carpeta del agente y escribe `claude`
   (o abre la carpeta desde la app de Claude Code).
2. La primera vez inicia sesión con tu cuenta de Claude.
3. Escribe **Hola**. La primera vez te hará unas preguntas sobre tu marca:
   nombre, logo, colores, letra y si prefieres un estilo **sobrio** o
   **animado**. Lo guarda y no te lo vuelve a preguntar.
4. Arrastra tu video a la carpeta **`entrada`** y dile "listo" (o "Hola").
5. Te mostrará qué propone cortar, con los tiempos exactos. Dile qué apruebas.
6. Recibes el video final en la carpeta **`entrega`**.

Después puedes pedirle cambios con tus palabras: *"sube los subtítulos"*,
*"quita la flecha"*, *"sin sonidos"*, *"cortes más agresivos"*, *"pon un título
que diga…"*.

## Carpetas

| Carpeta | Para qué |
|---------|----------|
| `entrada/` | Aquí pones tus videos originales (no se modifican). |
| `entrega/` | Aquí aparecen los videos terminados. |
| `marca/` | Tu logo, tu configuración (`marca.json`), tus tipografías y sonidos propios. |
| `trabajo/` | Archivos temporales de cada edición (se pueden borrar). |
| `herramientas/` | El motor del agente. |

## Lo que necesitas saber

- Necesitas una suscripción de Claude para usar Claude Code.
- Pensado para videos hablados a cámara, en español (configurable en `marca.json`).
- La primera transcripción descarga un modelo (~500 MB). Después funciona sin
  internet, salvo Claude.
- Un video de 1 minuto tarda aprox. 1–3 minutos en total, según tu computadora.

## Para usuarios técnicos

Todo el trabajo lo hace `./editor` (Python + ffmpeg + faster-whisper);
`CLAUDE.md` contiene las instrucciones que sigue el agente. Comandos:

```
./editor verificar
./editor preparar entrada/video.mp4 [--modelo medium] [--umbral-pausa 0.45]
./editor texto <nombre> [--cortado]
./editor agregar-corte <nombre> --palabras 40-46 --motivo "toma repetida"
./editor quitar-corte <nombre> 3,5
./editor cortar <nombre> --aprobar todos|1,2,5-9 [--excluir 3] [--vertical --centro-x 0.5]
./editor plantilla-plan <nombre>
./editor captura <nombre> --t 1.5 4 8
./editor render <nombre> [--rapido]
```
