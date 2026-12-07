'use client'

import React, { useState } from 'react'

import { htmlToText } from '../caret'
import { dateProp, isRowDone, personProp, statusProp, todayIso, urgencyOf, type Urgency } from '../pm'
import { useStore } from '../store'
import { TEMPLATES } from '../templates'
import type { Block, Page } from '../types'
import { formatDate, Person } from './Database'

interface DueItem {
  row: Page
  db: Page
  due: string | null
  urgency: Urgency
}

interface TodoItem {
  page: Page
  block: Block
}

const GROUPS: { id: Exclude<Urgency, null> | 'none'; label: string }[] = [
  { id: 'overdue', label: 'Vencidas' },
  { id: 'today', label: 'Hoy' },
  { id: 'soon', label: 'Próximos 7 días' },
  { id: 'later', label: 'Más adelante' },
]

export function Home() {
  const store = useStore()
  const { state } = store
  const [showAllTodos, setShowAllTodos] = useState(false)

  const visible = Object.values(state.pages).filter((p) => store.isVisible(p.id))

  // Database rows that aren't done.
  const due: DueItem[] = []
  for (const db of visible.filter((p) => p.kind === 'database')) {
    const dp = dateProp(db)
    for (const id of db.children) {
      const row = state.pages[id]
      if (!row || row.trashed || isRowDone(db, row)) continue
      const v = dp ? row.props?.[dp.id] : null
      const iso = typeof v === 'string' && v ? v : null
      due.push({ row, db, due: iso, urgency: urgencyOf(iso) })
    }
  }
  due.sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'))

  // Unchecked to-dos written inside pages.
  const todos: TodoItem[] = []
  for (const page of visible) {
    if (page.kind !== 'page') continue
    for (const block of page.blocks) {
      if (block.type === 'todo' && !block.checked && htmlToText(block.html).trim()) todos.push({ page, block })
    }
  }
  todos.sort((a, b) => b.page.updatedAt - a.page.updatedAt)

  // Meetings.
  const meetings = visible
    .flatMap((page) => page.blocks.filter((b) => b.type === 'meeting' && b.meeting).map((b) => ({ page, m: b.meeting! })))
    .sort((a, b) => b.m.date - a.m.date)
    .slice(0, 5)

  const count = (u: Urgency) => due.filter((d) => d.urgency === u).length
  const pendingActions = meetings.reduce((n, x) => n + (x.m.summary?.actionItems.filter((a) => !a.done).length ?? 0), 0)

  const markDone = (item: DueItem) => {
    const sp = statusProp(item.db)
    const doneOpt = sp?.options?.find((o) => /^(hecho|hecha|terminad[oa]|completad[oa]|listo|done)$/i.test(o.name))
    if (sp && doneOpt) store.updatePage(item.row.id, (p) => ({ props: { ...p.props, [sp.id]: doneOpt.id } }))
  }

  const toggleTodo = (t: TodoItem) =>
    store.updatePage(t.page.id, (p) => ({
      blocks: p.blocks.map((b) => (b.id === t.block.id ? { ...b, checked: true } : b)),
    }))

  const newFromTemplate = (templateId: string) => {
    const id = store.createPage(null)
    TEMPLATES.find((t) => t.id === templateId)?.apply(store, id)
    store.navigate(id)
  }

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Buenos días' : hour < 20 ? 'Buenas tardes' : 'Buenas noches'

  return (
    <div className="ws-home">
      <div className="ws-home-inner">
        <p className="ws-muted ws-home-date">
          {(() => {
            const d = new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })
            return d.charAt(0).toUpperCase() + d.slice(1)
          })()}
        </p>
        <h1 className="ws-home-title">{greeting} 👋</h1>

        <div className="ws-stats">
          <Stat label="Vencidas" value={count('overdue')} tone={count('overdue') ? 'red' : undefined} />
          <Stat label="Para hoy" value={count('today')} tone={count('today') ? 'orange' : undefined} />
          <Stat label="Próximos 7 días" value={count('soon')} />
          <Stat label="Acciones de reuniones" value={pendingActions} />
        </div>

        <div className="ws-quick">
          <button type="button" onClick={() => newFromTemplate('meeting')}>
            🎙️ Nueva reunión
          </button>
          <button type="button" onClick={() => newFromTemplate('project')}>
            🚀 Nuevo proyecto
          </button>
          <button type="button" onClick={() => newFromTemplate('week')}>
            🗓️ Plan semanal
          </button>
          <button type="button" onClick={() => store.navigate(store.createPage(null))}>
            📄 Página en blanco
          </button>
        </div>

        <div className="ws-home-grid">
          <section className="ws-home-card ws-home-agenda">
            <h2>Mis tareas</h2>
            {due.length === 0 && <p className="ws-muted">No hay tareas abiertas en tus bases de datos. 🎉</p>}
            {GROUPS.map((g) => {
              const items = due.filter((d) => d.urgency === g.id)
              if (!items.length) return null
              return (
                <div key={g.id} className="ws-agenda-group">
                  <div className={`ws-agenda-label ${g.id}`}>
                    {g.label} <span className="ws-muted">{items.length}</span>
                  </div>
                  {items.slice(0, 8).map((d) => (
                    <AgendaRow key={d.row.id} item={d} onDone={() => markDone(d)} />
                  ))}
                </div>
              )
            })}
            {due.some((d) => !d.due) && (
              <div className="ws-agenda-group">
                <div className="ws-agenda-label">
                  Sin fecha <span className="ws-muted">{due.filter((d) => !d.due).length}</span>
                </div>
                {due
                  .filter((d) => !d.due)
                  .slice(0, 5)
                  .map((d) => (
                    <AgendaRow key={d.row.id} item={d} onDone={() => markDone(d)} />
                  ))}
              </div>
            )}
          </section>

          <div className="ws-home-side">
            <section className="ws-home-card">
              <h2>Reuniones recientes</h2>
              {meetings.length === 0 && (
                <p className="ws-muted">
                  Aún no hay reuniones. Crea una con <b>🎙️ Nueva reunión</b> o escribe <code>/reunión</code> en cualquier página.
                </p>
              )}
              {meetings.map(({ page, m }, i) => {
                const pending = m.summary?.actionItems.filter((a) => !a.done).length ?? 0
                return (
                  <button type="button" key={`${page.id}-${i}`} className="ws-home-row" onClick={() => store.navigate(page.id)}>
                    <span>{page.icon ?? '🎙️'}</span>
                    <span className="ws-home-row-main">
                      <span className="ws-home-row-title">{m.title || page.title || 'Reunión'}</span>
                      <span className="ws-muted ws-home-row-sub">
                        {new Date(m.date).toLocaleDateString('es', { day: 'numeric', month: 'short' })} ·{' '}
                        {m.summary ? `${pending} acciones pendientes` : m.transcript.length ? 'Sin resumir' : 'Sin transcripción'}
                      </span>
                    </span>
                  </button>
                )
              })}
            </section>

            <section className="ws-home-card">
              <h2>
                Pendientes en páginas <span className="ws-muted">{todos.length}</span>
              </h2>
              {todos.length === 0 && <p className="ws-muted">No hay casillas sin marcar.</p>}
              {(showAllTodos ? todos : todos.slice(0, 8)).map((t) => (
                <div key={t.block.id} className="ws-home-todo">
                  <input type="checkbox" onChange={() => toggleTodo(t)} title="Marcar como hecha" />
                  <button type="button" className="ws-home-todo-text" onClick={() => store.navigate(t.page.id)}>
                    {htmlToText(t.block.html)}
                    <span className="ws-muted"> — {t.page.icon} {t.page.title || 'Sin título'}</span>
                  </button>
                </div>
              ))}
              {todos.length > 8 && (
                <button type="button" className="ws-inline-link" onClick={() => setShowAllTodos((v) => !v)}>
                  {showAllTodos ? 'Ver menos' : `Ver las ${todos.length}`}
                </button>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'red' | 'orange' }) {
  return (
    <div className={`ws-stat ${tone ?? ''}`}>
      <div className="ws-stat-value">{value}</div>
      <div className="ws-stat-label">{label}</div>
    </div>
  )
}

function AgendaRow({ item, onDone }: { item: DueItem; onDone: () => void }) {
  const store = useStore()
  const pp = personProp(item.db)
  const owner = pp ? pp.options?.find((o) => o.id === item.row.props?.[pp.id]) : undefined
  const canComplete = !!statusProp(item.db)
  return (
    <div className="ws-agenda-row">
      {canComplete && <input type="checkbox" title="Marcar como hecha" onChange={onDone} />}
      <button type="button" className="ws-agenda-title" onClick={() => store.navigate(item.row.id)}>
        {item.row.icon && <span>{item.row.icon} </span>}
        {item.row.title || 'Sin título'}
        <span className="ws-muted ws-agenda-db"> · {item.db.title}</span>
      </button>
      {owner && <Person option={owner} />}
      {item.due && (
        <span className={`ws-card-meta ${item.urgency === 'overdue' ? 'ws-overdue' : item.urgency === 'today' ? 'ws-due-today' : ''}`}>
          {item.due === todayIso() ? 'Hoy' : formatDate(item.due)}
        </span>
      )}
    </div>
  )
}
