# Payload Blank Template

This template comes configured with the bare minimum to get started on anything you need.

## Quick start

This template can be deployed directly from our Cloud hosting and it will setup MongoDB and cloud S3 object storage for media.

## Quick Start - local setup

To spin up this template locally, follow these steps:

### Clone

After you click the `Deploy` button above, you'll want to have standalone copy of this repo on your machine. If you've already cloned this repo, skip to [Development](#development).

### Development

1. First [clone the repo](#clone) if you have not done so already
2. `cd my-project && cp .env.example .env` to copy the example environment variables. You'll need to add the `MONGODB_URL` from your Cloud project to your `.env` if you want to use S3 storage and the MongoDB database that was created for you.

3. `pnpm install && pnpm dev` to install dependencies and start the dev server
4. open `http://localhost:3000` to open the app in your browser

That's it! Changes made in `./src` will be reflected in your app. Follow the on-screen instructions to login and create your first admin user. Then check out [Production](#production) once you're ready to build and serve your app, and [Deployment](#deployment) when you're ready to go live.

#### Docker (Optional)

If you prefer to use Docker for local development instead of a local MongoDB instance, the provided docker-compose.yml file can be used.

To do so, follow these steps:

- Modify the `MONGODB_URL` in your `.env` file to `mongodb://127.0.0.1/<dbname>`
- Modify the `docker-compose.yml` file's `MONGODB_URL` to match the above `<dbname>`
- Run `docker-compose up` to start the database, optionally pass `-d` to run in the background.

## How it works

The Payload config is tailored specifically to the needs of most websites. It is pre-configured in the following ways:

### Collections

See the [Collections](https://payloadcms.com/docs/configuration/collections) docs for details on how to extend this functionality.

- #### Users (Authentication)

  Users are auth-enabled collections that have access to the admin panel.

  For additional help, see the official [Auth Example](https://github.com/payloadcms/payload/tree/3.x/examples/auth) or the [Authentication](https://payloadcms.com/docs/authentication/overview#authentication-overview) docs.

- #### Media

  This is the uploads enabled collection. It features pre-configured sizes, focal point and manual resizing to help you manage your pictures.

### Docker

Alternatively, you can use [Docker](https://www.docker.com) to spin up this template locally. To do so, follow these steps:

1. Follow [steps 1 and 2 from above](#development), the docker-compose file will automatically use the `.env` file in your project root
1. Next run `docker-compose up`
1. Follow [steps 4 and 5 from above](#development) to login and create your first admin user

That's it! The Docker instance will help you get up and running quickly while also standardizing the development environment across your teams.

## Questions

If you have any issues or questions, reach out to us on [Discord](https://discord.com/invite/payload) or start a [GitHub discussion](https://github.com/payloadcms/payload/discussions).

## Espacio de trabajo (`/workspace`)

Un editor de notas estilo Notion que vive en `src/workspace/` y se sirve en `/workspace`. Funciona por completo en el navegador (los datos se guardan en `localStorage`), así que no necesita la base de datos.

- Páginas anidadas en la barra lateral (arrastrar para reordenar o anidar), favoritos, papelera con restauración, búsqueda (`Ctrl/⌘ + K`) y modo oscuro.
- Editor por bloques: texto, encabezados, listas, tareas, desplegables, citas, destacados, divisores, código y subpáginas.
- Menú `/`, atajos de Markdown (`#`, `-`, `1.`, `[]`, `>`, `"`, `---`, ` ``` `), `Tab`/`Shift+Tab` para anidar, barra de formato al seleccionar texto, arrastrar bloques con el asa `⋮⋮`.
- Bases de datos con vistas de tabla, tablero (kanban) y calendario (arrastrar para reprogramar); propiedades de texto, número, selección, persona, casilla y fecha; filtros, orden, búsqueda, barra de progreso y aviso de tareas vencidas.
- **Inicio**: panel con tareas vencidas, de hoy y de los próximos 7 días de todas las bases, reuniones recientes y casillas pendientes en cualquier página.
- **Plantillas** (reunión, proyecto con su base de tareas, retrospectiva y plan semanal) al crear una página en blanco.
- Iconos, portadas, exportación a Markdown y copia de seguridad en JSON.

### Notas de reunión con transcripción

El bloque **Notas de reunión IA** (menú `/` o "Nueva reunión" en la barra lateral) transcribe la llamada en directo, guarda la transcripción y genera un resumen con puntos clave, decisiones y acciones.

- **Fuente de audio**: con *🎤 Micrófono* se transcribe lo que capta tu micrófono y eliges quién habla con los botones "Habla:". Con *🔊 Llamada + micrófono* (Chrome o Edge recientes) compartes la pestaña de Meet, Zoom o Teams con su audio y se transcriben las dos partes: tu voz como «Yo» y la de los demás como «Participantes». Conviene usar auriculares.
- Para llamadas ya terminadas o hechas en la app de escritorio, **⋯ → Importar transcripción** acepta el `.vtt`, `.srt` o `.txt` que exportan Zoom, Google Meet o Teams (con nombres y marcas de tiempo).
- El resumen lo genera Claude en el servidor (`src/app/(workspace)/workspace/api/summarize/route.ts`). Se activa de dos formas: definiendo `ANTHROPIC_API_KEY` (o con `ant auth login`) en el servidor, que sirve para todos, o pegando una clave en **✨ Configurar IA** dentro de la app, que la prueba y la guarda solo en ese navegador. Sin credenciales se genera un resumen básico sin IA (frases clave, decisiones y acciones con fechas como "mañana" o "el viernes").
- Las acciones del resumen se pueden enviar a cualquier base de tareas (con responsable, fecha y enlace a la reunión) o insertar como casillas en la página.
