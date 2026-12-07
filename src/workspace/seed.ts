import { COVERS } from './constants'
import { HOME } from './store'
import type { Block, Page, Property, TranscriptLine, WorkspaceState } from './types'

let n = 0
const id = (p: string) => `${p}-${(++n).toString(36)}`

const b = (type: Block['type'], html = '', extra: Partial<Block> = {}): Block => ({
  id: id('b'),
  type,
  html,
  indent: 0,
  ...extra,
})

const page = (partial: Partial<Page> & { id: string }): Page => ({
  title: '',
  icon: null,
  cover: null,
  parentId: null,
  children: [],
  blocks: [b('text')],
  kind: 'page',
  favorite: false,
  trashed: false,
  fullWidth: false,
  smallText: false,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  ...partial,
})

export function createSeed(): WorkspaceState {
  n = 0
  const welcome = 'welcome'
  const guide = 'guide'
  const tasks = 'tasks'
  const notes = 'notes'
  const meeting = 'meeting-demo'
  const transcript: TranscriptLine[] = [
    ['Ana', 'Bueno, empecemos. El objetivo de hoy es cerrar el plan para el lanzamiento de la nueva web.'],
    ['Luis', 'El dominio ya está configurado y el servidor de producción está listo desde el lunes.'],
    ['Marta', 'El diseño de la página de inicio está al ochenta por ciento, me faltan las versiones para móvil.'],
    ['Ana', 'Perfecto. ¿Llegamos a lanzar el día quince o lo movemos?'],
    ['Luis', 'Si Marta termina el móvil esta semana, el quince es viable.'],
    ['Marta', 'Sí, me encargo de terminar el diseño móvil antes del viernes.'],
    ['Ana', 'Entonces decidimos mantener el lanzamiento el día quince.'],
    ['Ana', 'Luis, ¿puedes preparar el plan de pruebas y enviarlo al equipo?'],
    ['Luis', 'Claro, lo envío el miércoles.'],
    ['Ana', 'Yo escribo el artículo del blog del lanzamiento y se lo paso a Marta para las imágenes.'],
  ].map(([speaker, text], i) => ({ id: id('t'), at: i * 22000 + 4000, speaker, text }))
  const journal = 'journal'

  const schema: Property[] = [
    {
      id: 'status',
      name: 'Estado',
      type: 'select',
      options: [
        { id: 'todo', name: 'Sin empezar', color: 'gray' },
        { id: 'doing', name: 'En curso', color: 'blue' },
        { id: 'done', name: 'Hecho', color: 'green' },
      ],
    },
    {
      id: 'priority',
      name: 'Prioridad',
      type: 'select',
      options: [
        { id: 'low', name: 'Baja', color: 'gray' },
        { id: 'mid', name: 'Media', color: 'yellow' },
        { id: 'high', name: 'Alta', color: 'red' },
      ],
    },
    {
      id: 'owner',
      name: 'Responsable',
      type: 'person',
      options: [
        { id: 'ana', name: 'Ana', color: 'purple' },
        { id: 'luis', name: 'Luis', color: 'blue' },
        { id: 'marta', name: 'Marta', color: 'orange' },
      ],
    },
    { id: 'due', name: 'Fecha límite', type: 'date' },
  ]

  const today = new Date()
  const iso = (d: number) => new Date(today.getTime() + d * 86400000).toISOString().slice(0, 10)

  const rows: Page[] = [
    { t: 'Diseñar la página de inicio', i: '🎨', s: 'doing', p: 'high', d: 2, o: 'marta' },
    { t: 'Escribir el artículo del blog', i: '✍️', s: 'todo', p: 'mid', d: 5, o: 'ana' },
    { t: 'Revisar comentarios del cliente', i: '💬', s: 'todo', p: 'high', d: -1, o: 'luis' },
    { t: 'Configurar el dominio', i: '🌍', s: 'done', p: 'low', d: -3, o: 'luis' },
    { t: 'Preparar la presentación', i: '📊', s: 'doing', p: 'mid', d: 0, o: 'ana' },
  ].map((r, i) =>
    page({
      id: `row-${i}`,
      title: r.t,
      icon: r.i,
      parentId: tasks,
      props: { status: r.s, priority: r.p, due: iso(r.d), owner: r.o },
      blocks: [b('text', 'Añade aquí los detalles de la tarea.')],
    }),
  )

  const pages: Page[] = [
    page({
      id: welcome,
      title: 'Bienvenido a tu espacio',
      icon: '👋',
      cover: COVERS[0],
      favorite: true,
      children: [guide, tasks],
      blocks: [
        b('callout', 'Este es tu espacio de trabajo. Todo lo que escribas se guarda automáticamente en este navegador.', { icon: '💡', color: 'yellow' }),
        b('callout', 'Novedades para gestionar proyectos: el panel <b>🏠 Inicio</b> reúne tus tareas vencidas y pendientes, las bases de datos tienen <b>calendario, filtros y progreso</b>, y las <b>🎙️ notas de reunión</b> transcriben la llamada y la resumen con IA.', { icon: '✨', color: 'purple' }),
        b('h2', 'Primeros pasos'),
        b('todo', 'Haz clic en cualquier parte y empieza a escribir', { checked: true }),
        b('todo', 'Escribe <code>/</code> para ver todos los tipos de bloque'),
        b('todo', 'Selecciona texto para darle <b>negrita</b>, <i>cursiva</i> o <s>tachado</s>'),
        b('todo', 'Arrastra el asa <b>⋮⋮</b> a la izquierda de un bloque para moverlo'),
        b('todo', 'Pulsa <b>Ctrl/⌘ + K</b> para buscar entre tus páginas'),
        b('h2', 'Atajos de Markdown'),
        b('bullet', '<code>#</code>, <code>##</code>, <code>###</code> + espacio para encabezados'),
        b('bullet', '<code>-</code> o <code>*</code> + espacio para viñetas'),
        b('bullet', '<code>1.</code> + espacio para listas numeradas'),
        b('bullet', '<code>[]</code> para tareas, <code>&gt;</code> para desplegables y <code>"</code> para citas'),
        b('bullet', '<code>Tab</code> y <code>Shift+Tab</code> para anidar bloques'),
        b('toggle', 'Haz clic en el triángulo para ver más', { open: false }),
        b('text', '¡Sorpresa! Los bloques anidados bajo un desplegable se ocultan cuando está cerrado. 🎉', { indent: 1 }),
        b('h2', 'Explora'),
        b('page', '', { pageId: guide }),
        b('page', '', { pageId: tasks }),
        b('quote', 'La simplicidad es la máxima sofisticación.'),
        b('divider'),
        b('text', ''),
      ],
    }),
    page({
      id: guide,
      title: 'Guía de bloques',
      icon: '📚',
      parentId: welcome,
      blocks: [
        b('h1', 'Encabezado 1'),
        b('h2', 'Encabezado 2'),
        b('h3', 'Encabezado 3'),
        b('text', 'Un párrafo normal con <b>negrita</b>, <i>cursiva</i>, <u>subrayado</u>, <s>tachado</s>, <code>código</code> y un <a href="https://example.com">enlace</a>.'),
        b('numbered', 'Primer elemento'),
        b('numbered', 'Segundo elemento'),
        b('numbered', 'Elemento anidado', { indent: 1 }),
        b('numbered', 'Tercer elemento'),
        b('callout', 'Un bloque destacado con un color de fondo.', { icon: '🚀', color: 'blue' }),
        b('code', 'function hola(nombre) {\n  return `¡Hola, ${nombre}!`\n}'),
        b('text', ''),
      ],
    }),
    page({
      id: tasks,
      title: 'Tareas del proyecto',
      icon: '✅',
      parentId: welcome,
      kind: 'database',
      view: 'board',
      schema,
      favorite: true,
      children: rows.map((r) => r.id),
      blocks: [],
    }),
    ...rows,
    page({
      id: notes,
      title: 'Notas de reunión',
      icon: '🗒️',
      blocks: [
        b('h2', 'Reunión semanal'),
        b('text', '<b>Asistentes:</b> equipo de producto'),
        b('bullet', 'Revisar el progreso del sprint'),
        b('bullet', 'Definir prioridades para la próxima semana'),
        b('h3', 'Acciones'),
        b('todo', 'Enviar el resumen al equipo'),
        b('todo', 'Actualizar el tablero de tareas'),
        b('text', ''),
      ],
    }),
    page({
      id: meeting,
      title: 'Reunión de lanzamiento (ejemplo)',
      icon: '🎙️',
      blocks: [
        b('h3', 'Agenda'),
        b('bullet', 'Estado del diseño y la infraestructura'),
        b('bullet', 'Fecha de lanzamiento'),
        b('meeting', '', {
          meeting: {
            title: 'Reunión de lanzamiento',
            date: Date.now() - 86400000,
            durationMs: 230000,
            lang: 'es-ES',
            transcript,
            summary: {
              source: 'example',
              createdAt: Date.now() - 86400000,
              overview:
                'El equipo revisó el estado del lanzamiento de la nueva web. La infraestructura está lista y el diseño avanza; se mantiene la fecha de lanzamiento del día 15 si el diseño móvil se termina esta semana.',
              keyPoints: [
                'Dominio y servidor de producción listos desde el lunes.',
                'Diseño de la página de inicio al 80 %; faltan las versiones móviles.',
                'El lanzamiento del día 15 depende de terminar el diseño móvil esta semana.',
              ],
              decisions: ['Mantener el lanzamiento el día 15.'],
              actionItems: [
                { task: 'Terminar el diseño móvil de la página de inicio', owner: 'Marta', due: iso(3) },
                { task: 'Preparar el plan de pruebas y enviarlo al equipo', owner: 'Luis', due: iso(1) },
                { task: 'Escribir el artículo del blog del lanzamiento', owner: 'Ana' },
              ],
            },
          },
        }),
        b('h3', 'Notas'),
        b('text', ''),
      ],
    }),
    page({
      id: journal,
      title: 'Diario personal',
      icon: '🌱',
      cover: COVERS[2],
      blocks: [b('text', 'Hoy aprendí…'), b('text', '')],
    }),
  ]

  return {
    version: 1,
    name: 'Mi espacio de trabajo',
    pages: Object.fromEntries(pages.map((p) => [p.id, p])),
    rootIds: [welcome, meeting, notes, journal],
    theme: 'light',
    sidebarWidth: 248,
    sidebarOpen: true,
    expanded: { [welcome]: true },
    currentId: HOME,
  }
}
