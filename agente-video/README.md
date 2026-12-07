# 🎬 Agente Editor de Video con IA

Un editor de video que vive en tu computadora y trabaja para **todos tus
clientes**, cada uno con su marca. Le das el material y él **corta**,
**subtitula**, **anima**, agrega **imágenes de apoyo**, **textos** y
**música**, y te entrega el video listo para **Reels, TikTok, Shorts, feed de
Instagram o YouTube**.

Funciona con **Claude Code** (necesitas tu propia suscripción de Claude). Todo
se procesa en tu computadora y **no publica nada por ti**.

## Qué tipos de video edita

| Tipo | Qué le das | Qué hace |
|------|-----------|----------|
| 🗣️ **Hablado a cámara** | Video de alguien hablando | Quita silencios, muletillas y tomas malas (tú apruebas), subtítulos palabra por palabra, gráficos, imágenes de apoyo |
| 🎙️ **Voz en off** | Locución (audio solo o con video) | Transcribe, corta, busca imágenes y clips de apoyo que acompañen lo que se dice, subtítulos, música |
| 🎞️ **Tomas sin voz** | Video sin nadie hablando | Mira las escenas y escribe textos sobreimpresos que acompañan las imágenes, con animaciones y música |

## Qué hace por ti

- ✂️ **Cortes**: silencios, muletillas ("eh", "mmm"), palabras repetidas y
  tomas con errores. **Tú apruebas cada corte.**
- 💬 **Subtítulos con la marca de cada cliente**: tres estilos (palabra
  resaltada, en caja o simple), sus colores y su letra.
- ✨ **Gráficos**: títulos, textos sobreimpresos (aparecen palabra por palabra,
  se deslizan o hacen zoom), cajas, notificaciones tipo celular, flechas,
  círculos y subrayados.
- 🖼️ **Imágenes y clips de apoyo**: los busca en **Pexels y Pixabay** (gratis
  y libres para uso comercial) o usa las fotos y videos que te mande el
  cliente. A pantalla completa con zoom suave, o en tarjeta.
- 🎵 **Música de fondo** que baja sola cuando alguien habla, y **efectos de
  sonido** sutiles en cada animación.
- 📚 **Aprende el estilo de cada cliente**: le das videos anteriores de la
  marca, videos de otras marcas que te gustan y sus plantillas o gráficas;
  los analiza (ritmo de cortes, cómo arrancan, paleta de colores, subtítulos,
  gráficos) y escribe una guía de estilo que sigue en cada edición.
- 🧩 **Usa tus plantillas**: PNG o videos con transparencia (rótulos, marcos,
  stickers) encima del video, y una intro y un cierre fijos por cliente.
- 👥 **Varios clientes**: cada uno con su logo, colores, letra, estilo
  (sobrio o animado), formato y música. Las entregas quedan separadas por
  cliente.
- 🎯 **Zonas seguras**: los textos no quedan bajo los botones de TikTok/Reels
  ni sobre las caras.

## Calidad de entrega

- Misma fluidez del original (fps) y **1080×1920** para 9:16, **1080×1350**
  para 4:5, **1080×1080** para 1:1 y **1920×1080** para 16:9. Si grabaste en
  4K vertical, entrega en 4K.
- Video horizontal → vertical: recorta y **escala a 1080×1920** (no queda
  pequeño).
- Videos **HDR del iPhone/Android** se convierten a color estándar para que no
  se vean apagados en redes.
- H.264 de alta calidad (casi sin pérdida visible) + audio AAC 256 kbps.
  Calidad `maxima` opcional por cliente.
- Imágenes y clips de apoyo se descargan en la mayor resolución disponible.

## Instalación (una sola vez)

1. Descarga esta carpeta (`agente-video`) a tu computadora, por ejemplo en
   Documentos.
2. **Mac**: doble clic en `instalar-mac.command`
   (si macOS no lo deja abrir: clic derecho → Abrir → Abrir).
   **Windows**: doble clic en `instalar-windows.bat`.
3. El instalador pone todo lo necesario: ffmpeg (motor de video), Python, el
   modelo de transcripción y Claude Code. Tarda unos minutos.
4. *(Opcional, para buscar imágenes)* Crea una clave gratuita en
   [pexels.com/api](https://www.pexels.com/api/), copia `config.ejemplo.json`
   como `config.json` y pega la clave. (También sirve una de
   [pixabay.com/api/docs](https://pixabay.com/api/docs/).)

## Cómo se usa

1. Abre la Terminal en la carpeta del agente y escribe `claude`
   (o abre la carpeta desde la app de Claude Code). La primera vez inicia
   sesión con tu cuenta de Claude.
2. Escribe **Hola**. Si es tu primer cliente, te hará unas preguntas sobre su
   marca y lo guarda. Para agregar más: *"nuevo cliente: Clínica Sonrisa"*.
3. Arrastra el material a **`entrada`** y dile, por ejemplo:
   *"Edita el video de Ana, es hablado a cámara"* o *"esta locución es para la
   clínica, búscale imágenes de consultorio dental"*.
4. Aprueba los cortes que te propone.
5. Recibes el video en **`entrega/<cliente>/`**.

**Para que aprenda el estilo de un cliente**, pon sus videos y gráficas en
las carpetas `referencias` y `plantillas` del cliente y dile: *"analiza las
referencias de Café Aroma"*. Te mostrará un resumen de su estilo para que lo
apruebes.

> Si tus plantillas son de Premiere, After Effects, CapCut o Canva, expórtalas
> como PNG con fondo transparente (rótulos, marcos) o como video (intro,
> cierre); el agente no abre esos proyectos directamente.

Después puedes pedirle cambios con tus palabras: *"pon otra imagen en el
segundo 5"*, *"sube los subtítulos"*, *"sin música"*, *"hazlo también en 4:5
para el feed"*.

## Carpetas

| Carpeta | Para qué |
|---------|----------|
| `entrada/` | Tu material original (no se modifica). |
| `entrega/<cliente>/` | Los videos terminados de cada cliente. |
| `clientes/<cliente>/` | Marca de cada cliente: `marca.json`, `estilo.md` (guía de estilo), logo, `fuentes/`, `musica/`, `sonidos/`. |
| `clientes/<cliente>/referencias/anteriores/` | Videos ya publicados de esa marca. |
| `clientes/<cliente>/referencias/inspiracion/` | Videos de otras marcas que te gustan (solo como idea, no se copian). |
| `clientes/<cliente>/plantillas/` | Gráficas, PNG con transparencia, intro, cierre. |
| `trabajo/` | Archivos de cada edición (imágenes descargadas, capturas...). Se puede borrar. |
| `herramientas/` | El motor del agente. |

## Lo que necesitas saber

- Necesitas una suscripción de Claude para usar Claude Code.
- La primera transcripción descarga un modelo (~500 MB). Después la
  transcripción funciona sin internet.
- Pexels y Pixabay permiten uso comercial sin atribución; igual se guardan
  los créditos en `trabajo/<video>/recursos/creditos.json`.
- Un video de 1 minuto tarda aprox. 2–5 minutos en total, según tu computadora.

## Para usuarios técnicos

Todo el trabajo lo hace `./editor` (Python + ffmpeg + faster-whisper);
`CLAUDE.md` contiene las instrucciones que sigue el agente.

```
./editor verificar | clientes | nuevo-cliente "Nombre" | marca --cliente x
./editor preparar entrada/video.mp4 --cliente x [--modo hablado|voz-en-off|sin-voz] [--modelo medium] [--umbral-pausa 0.45]
./editor texto <n> [--cortado]
./editor agregar-corte <n> --palabras 40-46 | --inicio 0 --fin 1.5 [--motivo "..."]
./editor quitar-corte <n> 3,5
./editor cortar <n> --aprobar todos|ninguno|1,2,5-9 [--excluir 3] [--formato 9:16|4:5|1:1|16:9|original] [--centro-x 0.5]
./editor escenas <n> [--umbral 0.3] [--cada 2]
./editor analizar-referencias [archivos...] --cliente x [--transcribir] [--repetir]
./editor buscar <n> "consulta" [--tipo foto|video] [--n 8] [--fuente pexels|pixabay]
./editor usar-recurso <n> <id>...   |   ./editor agregar-recurso <n> archivo...
./editor plantilla-plan <n>
./editor captura <n> --t 1.5 4 8
./editor render <n> [--rapido]
./editor asignar-cliente <n> <cliente>
```
