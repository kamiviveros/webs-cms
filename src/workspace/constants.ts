import type { BlockColor, BlockType, PropertyType } from './types'

export const COVERS: string[] = [
  'linear-gradient(135deg, #f6d365 0%, #fda085 100%)',
  'linear-gradient(135deg, #a1c4fd 0%, #c2e9fb 100%)',
  'linear-gradient(135deg, #84fab0 0%, #8fd3f4 100%)',
  'linear-gradient(135deg, #fbc2eb 0%, #a6c1ee 100%)',
  'linear-gradient(135deg, #ff9a9e 0%, #fecfef 100%)',
  'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
  'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)',
  'linear-gradient(135deg, #fa709a 0%, #fee140 100%)',
  'linear-gradient(135deg, #30cfd0 0%, #330867 100%)',
  'linear-gradient(135deg, #2b5876 0%, #4e4376 100%)',
  'linear-gradient(120deg, #e0c3fc 0%, #8ec5fc 100%)',
  'linear-gradient(to top, #c79081 0%, #dfa579 100%)',
  '#e9e5e3',
  '#d3e5ef',
  '#dbeddb',
  '#fdecc8',
]

export const EMOJI_GROUPS: { name: string; emojis: string[] }[] = [
  {
    name: 'Frecuentes',
    emojis: ['📄', '📝', '📚', '📌', '✅', '🚀', '💡', '🎯', '📅', '🗂️', '📊', '⭐', '🔥', '❤️', '🏠', '👋'],
  },
  {
    name: 'Objetos',
    emojis: ['💼', '📁', '📎', '🔗', '🔒', '🔑', '🧰', '🛠️', '💻', '📱', '🖊️', '✏️', '📒', '📓', '📔', '📕', '📗', '📘', '📙', '🗒️', '🧾', '📦', '🎁', '🏷️'],
  },
  {
    name: 'Naturaleza',
    emojis: ['🌱', '🌿', '🍀', '🌳', '🌵', '🌸', '🌻', '🌙', '☀️', '⛅', '🌈', '❄️', '🌊', '🍎', '🍋', '🍓', '☕', '🍕', '🐶', '🐱', '🦊', '🐼', '🦄', '🐝'],
  },
  {
    name: 'Actividades',
    emojis: ['🎨', '🎵', '🎮', '⚽', '🏀', '🎬', '📷', '✈️', '🚲', '🏃', '🧘', '🎓', '🏆', '🎉', '🎈', '🧩', '♟️', '🎲', '🗺️', '🧭', '⛺', '🏖️', '🏔️', '🛒'],
  },
  {
    name: 'Símbolos',
    emojis: ['✨', '⚡', '💬', '💭', '❓', '❗', '⚠️', '🚧', '🔔', '🧠', '👀', '👍', '👏', '🙌', '💪', '🤝', '📈', '📉', '💰', '🧪', '🔬', '🌍', '🕒', '♻️'],
  },
]

export const ALL_EMOJIS = EMOJI_GROUPS.flatMap((g) => g.emojis)

export const COLORS: { id: BlockColor; name: string }[] = [
  { id: 'default', name: 'Predeterminado' },
  { id: 'gray', name: 'Gris' },
  { id: 'brown', name: 'Marrón' },
  { id: 'orange', name: 'Naranja' },
  { id: 'yellow', name: 'Amarillo' },
  { id: 'green', name: 'Verde' },
  { id: 'blue', name: 'Azul' },
  { id: 'purple', name: 'Morado' },
  { id: 'pink', name: 'Rosa' },
  { id: 'red', name: 'Rojo' },
]

export interface BlockTypeInfo {
  type: BlockType | 'database'
  label: string
  description: string
  icon: string
  keywords: string[]
  shortcut?: string
}

export const BLOCK_TYPES: BlockTypeInfo[] = [
  { type: 'text', label: 'Texto', description: 'Empieza a escribir con texto simple.', icon: 'Aa', keywords: ['text', 'texto', 'parrafo', 'plain'] },
  { type: 'meeting', label: 'Notas de reunión IA', description: 'Transcribe una llamada y resúmela con IA.', icon: '🎙️', keywords: ['meeting', 'reunion', 'transcripcion', 'llamada', 'ia', 'ai', 'grabar', 'resumen', 'acta'] },
  { type: 'page', label: 'Página', description: 'Inserta una subpágina dentro de esta.', icon: '📄', keywords: ['page', 'pagina', 'subpagina'] },
  { type: 'todo', label: 'Lista de tareas', description: 'Haz seguimiento de tareas con casillas.', icon: '☑', keywords: ['todo', 'tarea', 'check', 'checkbox'], shortcut: '[]' },
  { type: 'h1', label: 'Encabezado 1', description: 'Título de sección grande.', icon: 'H1', keywords: ['h1', 'heading', 'titulo', 'encabezado'], shortcut: '#' },
  { type: 'h2', label: 'Encabezado 2', description: 'Título de sección mediano.', icon: 'H2', keywords: ['h2', 'heading', 'subtitulo', 'encabezado'], shortcut: '##' },
  { type: 'h3', label: 'Encabezado 3', description: 'Título de sección pequeño.', icon: 'H3', keywords: ['h3', 'heading', 'encabezado'], shortcut: '###' },
  { type: 'bullet', label: 'Lista con viñetas', description: 'Crea una lista simple con viñetas.', icon: '•', keywords: ['bullet', 'lista', 'vinetas', 'ul'], shortcut: '-' },
  { type: 'numbered', label: 'Lista numerada', description: 'Crea una lista con numeración.', icon: '1.', keywords: ['numbered', 'numerada', 'ol', 'lista'], shortcut: '1.' },
  { type: 'toggle', label: 'Lista desplegable', description: 'Oculta y muestra contenido anidado.', icon: '▸', keywords: ['toggle', 'desplegable', 'colapsar'], shortcut: '>' },
  { type: 'quote', label: 'Cita', description: 'Captura una cita.', icon: '❝', keywords: ['quote', 'cita', 'blockquote'], shortcut: '"' },
  { type: 'callout', label: 'Destacado', description: 'Haz que el texto resalte.', icon: '💡', keywords: ['callout', 'destacado', 'nota', 'aviso'] },
  { type: 'divider', label: 'Divisor', description: 'Separa bloques visualmente.', icon: '—', keywords: ['divider', 'divisor', 'hr', 'linea'], shortcut: '---' },
  { type: 'code', label: 'Código', description: 'Captura un fragmento de código.', icon: '</>', keywords: ['code', 'codigo', 'snippet'], shortcut: '```' },
  { type: 'database', label: 'Base de datos', description: 'Tabla y tablero en una subpágina.', icon: '▦', keywords: ['database', 'base', 'datos', 'tabla', 'tablero', 'kanban', 'board', 'table'] },
]

export const PROPERTY_TYPES: { type: PropertyType; label: string; icon: string }[] = [
  { type: 'text', label: 'Texto', icon: '≡' },
  { type: 'number', label: 'Número', icon: '#' },
  { type: 'select', label: 'Selección', icon: '◉' },
  { type: 'person', label: 'Persona', icon: '👤' },
  { type: 'checkbox', label: 'Casilla', icon: '☑' },
  { type: 'date', label: 'Fecha', icon: '📅' },
]

export const TEXT_TYPES = new Set<BlockType>([
  'text',
  'h1',
  'h2',
  'h3',
  'bullet',
  'numbered',
  'todo',
  'toggle',
  'quote',
  'callout',
  'code',
])

export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
