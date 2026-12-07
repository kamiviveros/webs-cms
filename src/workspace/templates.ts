import { emptyMeeting } from './meeting'
import { newBlock, type Store } from './store'
import type { Block, Property } from './types'

export const TASK_SCHEMA = (): Property[] => [
  {
    id: 'status',
    name: 'Estado',
    type: 'select',
    options: [
      { id: 'todo', name: 'Sin empezar', color: 'gray' },
      { id: 'doing', name: 'En curso', color: 'blue' },
      { id: 'blocked', name: 'Bloqueada', color: 'red' },
      { id: 'done', name: 'Hecho', color: 'green' },
    ],
  },
  { id: 'owner', name: 'Responsable', type: 'person', options: [] },
  { id: 'due', name: 'Fecha límite', type: 'date' },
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
]

export interface Template {
  id: string
  icon: string
  name: string
  description: string
  /** Fills the (empty) page `pageId`. */
  apply: (store: Store, pageId: string) => void
}

const set = (store: Store, pageId: string, icon: string, blocks: Block[], title?: string) =>
  store.updatePage(pageId, (p) => ({ icon, blocks, title: p.title || title || p.title }))

const today = () => new Date().toLocaleDateString('es', { day: 'numeric', month: 'long' })

export const TEMPLATES: Template[] = [
  {
    id: 'meeting',
    icon: '🎙️',
    name: 'Reunión con IA',
    description: 'Agenda, transcripción en vivo, resumen y acciones.',
    apply: (store, pageId) =>
      set(
        store,
        pageId,
        '🎙️',
        [
          newBlock({ type: 'h3', html: 'Agenda' }),
          newBlock({ type: 'bullet' }),
          newBlock({ type: 'meeting', meeting: emptyMeeting(`Reunión ${today()}`) }),
          newBlock({ type: 'h3', html: 'Notas' }),
          newBlock(),
        ],
        `Reunión ${today()}`,
      ),
  },
  {
    id: 'project',
    icon: '🚀',
    name: 'Proyecto',
    description: 'Objetivo, hitos, riesgos y su propia base de tareas.',
    apply: (store, pageId) => {
      const dbId = store.createPage(pageId, {
        kind: 'database',
        title: 'Tareas',
        icon: '✅',
        view: 'board',
        blocks: [],
        schema: TASK_SCHEMA(),
      })
      set(store, pageId, '🚀', [
        newBlock({
          type: 'callout',
          icon: '🎯',
          color: 'blue',
          html: '<b>Objetivo:</b> describe en una frase qué cambia cuando el proyecto termine.',
        }),
        newBlock({ type: 'h2', html: 'Contexto' }),
        newBlock({ html: '¿Por qué ahora? ¿Qué problema resolvemos y para quién?' }),
        newBlock({ type: 'h2', html: 'Métricas de éxito' }),
        newBlock({ type: 'bullet' }),
        newBlock({ type: 'h2', html: 'Hitos' }),
        newBlock({ type: 'todo', html: 'Kick-off' }),
        newBlock({ type: 'todo', html: 'Primera entrega' }),
        newBlock({ type: 'todo', html: 'Lanzamiento' }),
        newBlock({ type: 'h2', html: 'Riesgos y dependencias' }),
        newBlock({ type: 'bullet' }),
        newBlock({ type: 'h2', html: 'Tareas' }),
        newBlock({ type: 'page', pageId: dbId }),
        newBlock(),
      ])
    },
  },
  {
    id: 'retro',
    icon: '🔁',
    name: 'Retrospectiva',
    description: 'Qué salió bien, qué mejorar y acciones.',
    apply: (store, pageId) =>
      set(
        store,
        pageId,
        '🔁',
        [
          newBlock({ type: 'h2', html: '😀 ¿Qué salió bien?' }),
          newBlock({ type: 'bullet' }),
          newBlock({ type: 'h2', html: '🤔 ¿Qué podemos mejorar?' }),
          newBlock({ type: 'bullet' }),
          newBlock({ type: 'h2', html: '💡 Ideas' }),
          newBlock({ type: 'bullet' }),
          newBlock({ type: 'h2', html: '✅ Acciones' }),
          newBlock({ type: 'todo' }),
        ],
        `Retrospectiva ${today()}`,
      ),
  },
  {
    id: 'week',
    icon: '🗓️',
    name: 'Plan semanal',
    description: 'Tres prioridades y tareas por día.',
    apply: (store, pageId) =>
      set(
        store,
        pageId,
        '🗓️',
        [
          newBlock({ type: 'callout', icon: '⭐', color: 'yellow', html: 'Si solo pudieras terminar tres cosas esta semana, ¿cuáles serían?' }),
          newBlock({ type: 'todo' }),
          newBlock({ type: 'todo' }),
          newBlock({ type: 'todo' }),
          ...['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'].flatMap((d) => [
            newBlock({ type: 'h3', html: d }),
            newBlock({ type: 'todo' }),
          ]),
        ],
        `Semana del ${today()}`,
      ),
  },
]

export const isBlankPage = (blocks: Block[]) =>
  blocks.length === 0 || (blocks.length === 1 && blocks[0].type === 'text' && !blocks[0].html)
