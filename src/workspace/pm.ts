import { newBlock, type Store } from './store'
import type { ActionItem, Page, Property, PropValue, SelectOption, WorkspaceState } from './types'

const DONE_RE = /^(hecho|hecha|terminad[oa]|completad[oa]|listo|cerrad[oa]|done|complete[d]?|closed)$/i

export const todayIso = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const addDaysIso = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** The select property that tracks progress (has a "done"-like option). */
export const statusProp = (db: Page): Property | undefined =>
  db.schema?.find((p) => p.type === 'select' && p.options?.some((o) => DONE_RE.test(o.name.trim())))

export const dateProp = (db: Page): Property | undefined => db.schema?.find((p) => p.type === 'date')

export const personProp = (db: Page): Property | undefined => db.schema?.find((p) => p.type === 'person')

export const isRowDone = (db: Page, row: Page): boolean => {
  const sp = statusProp(db)
  if (sp) {
    const opt = sp.options?.find((o) => o.id === row.props?.[sp.id])
    return !!opt && DONE_RE.test(opt.name.trim())
  }
  return false
}

export type Urgency = 'overdue' | 'today' | 'soon' | 'later' | null

export const urgencyOf = (iso: string | null | undefined, done = false): Urgency => {
  if (!iso || done) return null
  const today = todayIso()
  if (iso < today) return 'overdue'
  if (iso === today) return 'today'
  if (iso <= addDaysIso(today, 7)) return 'soon'
  return 'later'
}

export const databases = (state: WorkspaceState, isVisible: (id: string) => boolean): Page[] =>
  Object.values(state.pages).filter((p) => p.kind === 'database' && isVisible(p.id))

const OPTION_COLORS: SelectOption['color'][] = ['blue', 'green', 'orange', 'purple', 'pink', 'red', 'yellow', 'brown']

/** Finds an option by name (case-insensitive) or creates it. Returns the schema patch too. */
export function ensureOption(prop: Property, name: string): { option: SelectOption; options: SelectOption[] } {
  const options = prop.options ?? []
  const found = options.find((o) => o.name.toLowerCase() === name.trim().toLowerCase())
  if (found) return { option: found, options }
  const option: SelectOption = {
    id: Math.random().toString(36).slice(2, 10),
    name: name.trim(),
    color: OPTION_COLORS[options.length % OPTION_COLORS.length],
  }
  return { option, options: [...options, option] }
}

/** Creates one row per action item in a task database. Returns the number created. */
export function sendActionItems(
  store: Store,
  dbId: string,
  items: ActionItem[],
  source: { pageId: string; title: string },
): number {
  const db = store.getState().pages[dbId]
  if (!db || db.kind !== 'database') return 0
  let schema = db.schema ?? []
  const sp = statusProp(db)
  const dp = dateProp(db)
  const pp = personProp(db)
  const firstStatus = sp?.options?.find((o) => !DONE_RE.test(o.name.trim()))
  let created = 0
  for (const item of items) {
    if (!item.task.trim()) continue
    const props: Record<string, PropValue> = {}
    if (sp && firstStatus) props[sp.id] = item.done ? sp.options!.find((o) => DONE_RE.test(o.name))!.id : firstStatus.id
    if (dp && item.due) props[dp.id] = item.due
    if (pp && item.owner) {
      const current = schema.find((s) => s.id === pp.id)!
      const { option, options } = ensureOption(current, item.owner)
      schema = schema.map((s) => (s.id === pp.id ? { ...s, options } : s))
      props[pp.id] = option.id
    }
    store.createPage(dbId, {
      title: item.task,
      props,
      blocks: [
        newBlock({ type: 'callout', icon: '🎙️', color: 'blue', html: 'Creada desde las notas de reunión:' }),
        newBlock({ type: 'page', pageId: source.pageId }),
        newBlock(),
      ],
    })
    created++
  }
  if (schema !== db.schema) store.updatePage(dbId, { schema })
  return created
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
