import { COVERS } from './constants'
import type { Block, Page, Property, WorkspaceState } from './types'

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
    { id: 'due', name: 'Fecha límite', type: 'date' },
    { id: 'done', name: 'Revisado', type: 'checkbox' },
  ]

  const today = new Date()
  const iso = (d: number) => new Date(today.getTime() + d * 86400000).toISOString().slice(0, 10)

  const rows: Page[] = [
    { t: 'Diseñar la página de inicio', i: '🎨', s: 'doing', p: 'high', d: 2 },
    { t: 'Escribir el artículo del blog', i: '✍️', s: 'todo', p: 'mid', d: 5 },
    { t: 'Revisar comentarios del cliente', i: '💬', s: 'todo', p: 'high', d: 1 },
    { t: 'Configurar el dominio', i: '🌍', s: 'done', p: 'low', d: -3 },
    { t: 'Preparar la presentación', i: '📊', s: 'doing', p: 'mid', d: 7 },
  ].map((r, i) =>
    page({
      id: `row-${i}`,
      title: r.t,
      icon: r.i,
      parentId: tasks,
      props: { status: r.s, priority: r.p, due: iso(r.d), done: r.s === 'done' },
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
    rootIds: [welcome, notes, journal],
    theme: 'light',
    sidebarWidth: 248,
    sidebarOpen: true,
    expanded: { [welcome]: true },
    currentId: welcome,
  }
}
