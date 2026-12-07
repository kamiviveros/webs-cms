'use client'

import React, { useMemo, useState } from 'react'

import { COLORS, normalize, PROPERTY_TYPES } from '../constants'
import { addDaysIso, initials, isRowDone, statusProp, todayIso, urgencyOf } from '../pm'
import { uid, useStore } from '../store'
import type { BlockColor, DbFilter, DbSort, Page, Property, PropertyType, PropValue, SelectOption } from '../types'
import { type Anchor, anchorOf, MenuItem, Popover } from './Popover'

const OPTION_COLORS: BlockColor[] = ['blue', 'green', 'orange', 'purple', 'pink', 'red', 'yellow', 'brown', 'gray']

const isChoice = (p: Property) => p.type === 'select' || p.type === 'person'

export function Tag({ option }: { option?: SelectOption }) {
  if (!option) return null
  return <span className={`ws-tag ws-tag-${option.color}`}>{option.name}</span>
}

export function Person({ option }: { option?: SelectOption }) {
  if (!option) return null
  return (
    <span className="ws-person">
      <span className={`ws-avatar ws-tag-${option.color}`}>{initials(option.name)}</span>
      {option.name}
    </span>
  )
}

const Choice = ({ prop, option }: { prop: Property; option?: SelectOption }) =>
  prop.type === 'person' ? <Person option={option} /> : <Tag option={option} />

export function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })
}

const urgencyLabel = (iso: string, done: boolean) => {
  const u = urgencyOf(iso, done)
  if (u === 'overdue') return 'Vencida'
  if (u === 'today') return 'Hoy'
  return null
}

/** Editor for a single property value; used by the table, board and row pages. */
export function PropertyValue({
  db,
  prop,
  row,
  compact,
}: {
  db: Page
  prop: Property
  row: Page
  compact?: boolean
}) {
  const store = useStore()
  const value = row.props?.[prop.id] ?? null
  const set = (v: PropValue) => store.updatePage(row.id, (p) => ({ props: { ...p.props, [prop.id]: v } }))
  const [selAnchor, setSelAnchor] = useState<Anchor | null>(null)

  switch (prop.type) {
    case 'checkbox':
      return (
        <label className="ws-prop-check">
          <input type="checkbox" checked={!!value} onChange={(e) => set(e.target.checked)} />
        </label>
      )
    case 'number':
      return (
        <input
          className="ws-prop-input"
          type="number"
          value={value === null || value === '' ? '' : String(value)}
          placeholder={compact ? '' : 'Vacío'}
          onChange={(e) => set(e.target.value === '' ? null : Number(e.target.value))}
        />
      )
    case 'date': {
      const iso = typeof value === 'string' ? value : ''
      const u = iso ? urgencyOf(iso, isRowDone(db, row)) : null
      return (
        <span className={`ws-date-cell ${u === 'overdue' ? 'overdue' : u === 'today' ? 'today' : ''}`}>
          <input className="ws-prop-input" type="date" value={iso} onChange={(e) => set(e.target.value || null)} />
        </span>
      )
    }
    case 'select':
    case 'person': {
      const option = prop.options?.find((o) => o.id === value)
      return (
        <>
          <button type="button" className="ws-prop-select" onClick={(e) => setSelAnchor(anchorOf(e.currentTarget))}>
            {option ? <Choice prop={prop} option={option} /> : <span className="ws-muted">{compact ? '' : 'Vacío'}</span>}
          </button>
          {selAnchor && (
            <SelectMenu
              db={db}
              prop={prop}
              anchor={selAnchor}
              value={typeof value === 'string' ? value : null}
              onChange={(v) => {
                set(v)
                setSelAnchor(null)
              }}
              onClose={() => setSelAnchor(null)}
            />
          )}
        </>
      )
    }
    default:
      return (
        <input
          className="ws-prop-input"
          value={typeof value === 'string' ? value : value == null ? '' : String(value)}
          placeholder={compact ? '' : 'Vacío'}
          onChange={(e) => set(e.target.value)}
        />
      )
  }
}

function SelectMenu({
  db,
  prop,
  anchor,
  value,
  onChange,
  onClose,
}: {
  db: Page
  prop: Property
  anchor: Anchor
  value: string | null
  onChange: (v: string | null) => void
  onClose: () => void
}) {
  const store = useStore()
  const [q, setQ] = useState('')
  const options = prop.options ?? []
  const filtered = options.filter((o) => o.name.toLowerCase().includes(q.toLowerCase()))
  const exact = options.some((o) => o.name.toLowerCase() === q.trim().toLowerCase())
  const nextColor = OPTION_COLORS[options.length % OPTION_COLORS.length]

  const create = () => {
    const name = q.trim()
    if (!name) return
    const option: SelectOption = { id: uid(), name, color: nextColor }
    store.updatePage(db.id, (p) => ({
      schema: p.schema?.map((s) => (s.id === prop.id ? { ...s, options: [...(s.options ?? []), option] } : s)),
    }))
    onChange(option.id)
  }

  return (
    <Popover anchor={anchor} onClose={onClose} className="ws-select-menu">
      <input
        autoFocus
        className="ws-select-search"
        placeholder={prop.type === 'person' ? 'Busca o añade una persona' : 'Busca o crea una opción'}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            if (filtered.length && (exact || !q.trim())) onChange(filtered[0].id)
            else create()
          }
        }}
      />
      {value && <MenuItem icon="✕" label="Quitar" onClick={() => onChange(null)} />}
      {filtered.map((o) => (
        <MenuItem key={o.id} label={<Choice prop={prop} option={o} />} active={o.id === value} onClick={() => onChange(o.id)} />
      ))}
      {q.trim() && !exact && (
        <MenuItem
          icon="+"
          label={
            <>
              {prop.type === 'person' ? 'Añadir' : 'Crear'} <Choice prop={prop} option={{ id: '', name: q.trim(), color: nextColor }} />
            </>
          }
          onClick={create}
        />
      )}
    </Popover>
  )
}

function PropertyHeaderMenu({ db, prop, anchor, onClose }: { db: Page; prop: Property; anchor: Anchor; onClose: () => void }) {
  const store = useStore()
  const [name, setName] = useState(prop.name)
  const patchProp = (patch: Partial<Property>) =>
    store.updatePage(db.id, (p) => ({ schema: p.schema?.map((s) => (s.id === prop.id ? { ...s, ...patch } : s)) }))
  return (
    <Popover anchor={anchor} onClose={onClose} className="ws-block-menu">
      <input
        autoFocus
        className="ws-select-search"
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          patchProp({ name: e.target.value })
        }}
        onKeyDown={(e) => e.key === 'Enter' && onClose()}
      />
      <MenuItem
        icon="↑"
        label="Ordenar ascendente"
        onClick={() => {
          store.updatePage(db.id, { sort: { propId: prop.id, dir: 'asc' } })
          onClose()
        }}
      />
      <MenuItem
        icon="↓"
        label="Ordenar descendente"
        onClick={() => {
          store.updatePage(db.id, { sort: { propId: prop.id, dir: 'desc' } })
          onClose()
        }}
      />
      <div className="ws-menu-section">Tipo</div>
      {PROPERTY_TYPES.map((t) => (
        <MenuItem
          key={t.type}
          icon={t.icon}
          label={t.label}
          active={t.type === prop.type}
          onClick={() => patchProp({ type: t.type, options: prop.options ?? (t.type === 'select' || t.type === 'person' ? [] : undefined) })}
        />
      ))}
      {isChoice(prop) && (prop.options?.length ?? 0) > 0 && (
        <>
          <div className="ws-menu-section">{prop.type === 'person' ? 'Personas' : 'Opciones'}</div>
          {prop.options!.map((o) => (
            <div key={o.id} className="ws-option-row">
              <span className="ws-option-name">
                <Choice prop={prop} option={o} />
              </span>
              <select
                value={o.color}
                onChange={(e) =>
                  patchProp({
                    options: prop.options!.map((x) => (x.id === o.id ? { ...x, color: e.target.value as BlockColor } : x)),
                  })
                }
              >
                {COLORS.filter((c) => c.id !== 'default').map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="ws-icon-btn"
                title="Eliminar opción"
                onClick={() => patchProp({ options: prop.options!.filter((x) => x.id !== o.id) })}
              >
                ✕
              </button>
            </div>
          ))}
        </>
      )}
      <div className="ws-menu-sep" />
      <MenuItem
        icon="🗑"
        label="Eliminar propiedad"
        danger
        onClick={() => {
          store.updatePage(db.id, (p) => ({
            schema: p.schema?.filter((s) => s.id !== prop.id),
            filter: p.filter?.propId === prop.id ? null : p.filter,
            sort: p.sort?.propId === prop.id ? null : p.sort,
          }))
          onClose()
        }}
      />
    </Popover>
  )
}

// ---------------------------------------------------------------------------

const compare = (a: PropValue | undefined, b: PropValue | undefined, prop?: Property): number => {
  const empty = (v: PropValue | undefined) => v === null || v === undefined || v === ''
  if (empty(a) && empty(b)) return 0
  if (empty(a)) return 1
  if (empty(b)) return -1
  if (prop && isChoice(prop)) {
    const ia = prop.options?.findIndex((o) => o.id === a) ?? 0
    const ib = prop.options?.findIndex((o) => o.id === b) ?? 0
    return ia - ib
  }
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' || typeof b === 'boolean') return Number(!!b) - Number(!!a)
  return String(a).localeCompare(String(b), 'es')
}

function FilterMenu({ db, anchor, onClose }: { db: Page; anchor: Anchor; onClose: () => void }) {
  const store = useStore()
  const setFilter = (f: DbFilter | null) => {
    store.updatePage(db.id, { filter: f })
    onClose()
  }
  const props = (db.schema ?? []).filter((p) => isChoice(p) || p.type === 'checkbox' || p.type === 'date')
  return (
    <Popover anchor={anchor} onClose={onClose} className="ws-block-menu">
      {db.filter && <MenuItem icon="✕" label="Quitar filtro" onClick={() => setFilter(null)} />}
      {props.length === 0 && <div className="ws-menu-empty">Añade una propiedad de selección, persona, casilla o fecha para filtrar.</div>}
      {props.map((p) => (
        <React.Fragment key={p.id}>
          <div className="ws-menu-section">{p.name}</div>
          {isChoice(p) &&
            [...(p.options ?? []), null].map((o) => (
              <MenuItem
                key={o?.id ?? 'none'}
                label={o ? <Choice prop={p} option={o} /> : <span className="ws-muted">Vacío</span>}
                active={db.filter?.propId === p.id && db.filter.value === (o?.id ?? null)}
                onClick={() => setFilter({ propId: p.id, value: o?.id ?? null })}
              />
            ))}
          {p.type === 'checkbox' && (
            <>
              <MenuItem label="Marcada" active={db.filter?.propId === p.id && db.filter.value === true} onClick={() => setFilter({ propId: p.id, value: true })} />
              <MenuItem label="Sin marcar" active={db.filter?.propId === p.id && db.filter.value === false} onClick={() => setFilter({ propId: p.id, value: false })} />
            </>
          )}
          {p.type === 'date' && (
            <>
              <MenuItem label="Vencidas" active={db.filter?.propId === p.id && db.filter.value === 'overdue'} onClick={() => setFilter({ propId: p.id, value: 'overdue' })} />
              <MenuItem label="Próximos 7 días" active={db.filter?.propId === p.id && db.filter.value === 'week'} onClick={() => setFilter({ propId: p.id, value: 'week' })} />
            </>
          )}
        </React.Fragment>
      ))}
    </Popover>
  )
}

function SortMenu({ db, anchor, onClose }: { db: Page; anchor: Anchor; onClose: () => void }) {
  const store = useStore()
  const setSort = (s: DbSort | null) => {
    store.updatePage(db.id, { sort: s })
    onClose()
  }
  const options = [{ id: 'title', name: 'Nombre' }, ...(db.schema ?? []).map((p) => ({ id: p.id, name: p.name }))]
  return (
    <Popover anchor={anchor} onClose={onClose} className="ws-block-menu">
      {db.sort && <MenuItem icon="✕" label="Quitar orden" onClick={() => setSort(null)} />}
      {options.map((o) => (
        <React.Fragment key={o.id}>
          <MenuItem icon="↑" label={`${o.name} (A → Z)`} active={db.sort?.propId === o.id && db.sort.dir === 'asc'} onClick={() => setSort({ propId: o.id, dir: 'asc' })} />
          <MenuItem icon="↓" label={`${o.name} (Z → A)`} active={db.sort?.propId === o.id && db.sort.dir === 'desc'} onClick={() => setSort({ propId: o.id, dir: 'desc' })} />
        </React.Fragment>
      ))}
    </Popover>
  )
}

export function Database({ page }: { page: Page }) {
  const store = useStore()
  const schema = page.schema ?? []
  const view = page.view ?? 'table'
  const [headerMenu, setHeaderMenu] = useState<{ prop: Property; anchor: Anchor } | null>(null)
  const [addAnchor, setAddAnchor] = useState<Anchor | null>(null)
  const [filterAnchor, setFilterAnchor] = useState<Anchor | null>(null)
  const [sortAnchor, setSortAnchor] = useState<Anchor | null>(null)
  const [search, setSearch] = useState('')
  const [dragRow, setDragRow] = useState<string | null>(null)
  const [overCol, setOverCol] = useState<string | null>(null)

  const allRows = page.children.map((id) => store.state.pages[id]).filter((p): p is Page => !!p && !p.trashed)

  const rows = useMemo(() => {
    let out = allRows
    const q = normalize(search.trim())
    if (q) out = out.filter((r) => normalize(r.title).includes(q))
    const f = page.filter
    if (f) {
      const prop = schema.find((s) => s.id === f.propId)
      if (prop) {
        out = out.filter((r) => {
          const v = r.props?.[prop.id] ?? null
          if (prop.type === 'checkbox') return !!v === f.value
          if (prop.type === 'date') {
            const done = isRowDone(page, r)
            const u = typeof v === 'string' ? urgencyOf(v, done) : null
            return f.value === 'overdue' ? u === 'overdue' : u === 'today' || u === 'soon'
          }
          return v === f.value
        })
      }
    }
    const sort = page.sort
    if (sort) {
      const prop = schema.find((s) => s.id === sort.propId)
      out = [...out].sort((a, b) => {
        const c =
          sort.propId === 'title' ? a.title.localeCompare(b.title, 'es') : compare(a.props?.[sort.propId], b.props?.[sort.propId], prop)
        return sort.dir === 'asc' ? c : -c
      })
    }
    return out
  }, [allRows, search, page, schema])

  const addRow = (props: Record<string, PropValue> = {}) =>
    store.createPage(page.id, { props, blocks: [{ id: uid(), type: 'text', html: '', indent: 0 }] })

  const addProperty = (type: PropertyType) => {
    const label = PROPERTY_TYPES.find((t) => t.type === type)?.label ?? 'Propiedad'
    const prop: Property = { id: uid(), name: label, type, options: type === 'select' || type === 'person' ? [] : undefined }
    store.updatePage(page.id, (p) => ({ schema: [...(p.schema ?? []), prop] }))
    setAddAnchor(null)
  }

  const sp = statusProp(page)
  const groupProp = sp ?? schema.find((s) => isChoice(s))
  const dp = schema.find((s) => s.type === 'date')
  const doneCount = allRows.filter((r) => isRowDone(page, r)).length
  const overdueCount = dp
    ? allRows.filter((r) => urgencyOf(r.props?.[dp.id] as string | undefined, isRowDone(page, r)) === 'overdue').length
    : 0
  const filterProp = page.filter ? schema.find((s) => s.id === page.filter!.propId) : undefined
  const sortName = page.sort ? (page.sort.propId === 'title' ? 'Nombre' : schema.find((s) => s.id === page.sort!.propId)?.name) : null

  const cardMeta = (row: Page, skip?: string) =>
    schema
      .filter((s) => s.id !== skip)
      .map((s) => {
        const v = row.props?.[s.id]
        if (v == null || v === '' || v === false) return null
        if (isChoice(s)) return <Choice key={s.id} prop={s} option={s.options?.find((o) => o.id === v)} />
        if (s.type === 'checkbox') return <span key={s.id} className="ws-card-meta">☑ {s.name}</span>
        if (s.type === 'date') {
          const label = urgencyLabel(String(v), isRowDone(page, row))
          return (
            <span key={s.id} className={`ws-card-meta ${label === 'Vencida' ? 'ws-overdue' : label === 'Hoy' ? 'ws-due-today' : ''}`}>
              📅 {formatDate(String(v))}
              {label && ` · ${label}`}
            </span>
          )
        }
        return <span key={s.id} className="ws-card-meta">{String(v)}</span>
      })

  return (
    <div className="ws-db">
      <div className="ws-db-tabs">
        {(
          [
            ['table', '▦ Tabla'],
            ['board', '▥ Tablero'],
            ['calendar', '📅 Calendario'],
          ] as const
        ).map(([v, label]) => (
          <button key={v} type="button" className={view === v ? 'active' : ''} onClick={() => store.updatePage(page.id, { view: v })}>
            {label}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <input className="ws-db-search" placeholder="🔍 Buscar" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button type="button" className={`ws-db-tool ${page.filter ? 'on' : ''}`} onClick={(e) => setFilterAnchor(anchorOf(e.currentTarget))}>
          Filtrar
        </button>
        <button type="button" className={`ws-db-tool ${page.sort ? 'on' : ''}`} onClick={(e) => setSortAnchor(anchorOf(e.currentTarget))}>
          Ordenar
        </button>
        <button type="button" className="ws-btn-primary" onClick={() => store.navigate(addRow())}>
          Nuevo
        </button>
      </div>

      {(sp || overdueCount > 0 || page.filter || page.sort) && (
        <div className="ws-db-summary">
          {sp && allRows.length > 0 && (
            <span className="ws-progress" title={`${doneCount} de ${allRows.length} completadas`}>
              <span className="ws-progress-bar">
                <span style={{ width: `${Math.round((doneCount / allRows.length) * 100)}%` }} />
              </span>
              {Math.round((doneCount / allRows.length) * 100)}% completado · {doneCount}/{allRows.length}
            </span>
          )}
          {overdueCount > 0 && dp && (
            <button
              type="button"
              className="ws-chip ws-chip-red"
              onClick={() => store.updatePage(page.id, { filter: { propId: dp.id, value: 'overdue' } })}
            >
              ⚠ {overdueCount} vencida{overdueCount > 1 ? 's' : ''}
            </button>
          )}
          {page.filter && filterProp && (
            <span className="ws-chip">
              {filterProp.name}:{' '}
              {isChoice(filterProp)
                ? filterProp.options?.find((o) => o.id === page.filter!.value)?.name ?? 'Vacío'
                : page.filter.value === 'overdue'
                  ? 'vencidas'
                  : page.filter.value === 'week'
                    ? 'próximos 7 días'
                    : page.filter.value
                      ? 'marcada'
                      : 'sin marcar'}
              <button type="button" onClick={() => store.updatePage(page.id, { filter: null })} aria-label="Quitar filtro">
                ✕
              </button>
            </span>
          )}
          {page.sort && (
            <span className="ws-chip">
              {page.sort.dir === 'asc' ? '↑' : '↓'} {sortName}
              <button type="button" onClick={() => store.updatePage(page.id, { sort: null })} aria-label="Quitar orden">
                ✕
              </button>
            </span>
          )}
        </div>
      )}

      {view === 'table' && (
        <div className="ws-table-wrap">
          <table className="ws-table">
            <thead>
              <tr>
                <th className="ws-th-title">
                  <span className="ws-th-icon">Aa</span> Nombre
                </th>
                {schema.map((prop) => (
                  <th key={prop.id}>
                    <button type="button" className="ws-th-btn" onClick={(e) => setHeaderMenu({ prop, anchor: anchorOf(e.currentTarget) })}>
                      <span className="ws-th-icon">{PROPERTY_TYPES.find((t) => t.type === prop.type)?.icon}</span>
                      {prop.name}
                      {page.sort?.propId === prop.id && <span className="ws-muted">{page.sort.dir === 'asc' ? ' ↑' : ' ↓'}</span>}
                    </button>
                  </th>
                ))}
                <th className="ws-th-add">
                  <button type="button" className="ws-th-btn" title="Añadir propiedad" onClick={(e) => setAddAnchor(anchorOf(e.currentTarget))}>
                    +
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={isRowDone(page, row) ? 'ws-row-done' : ''}>
                  <td className="ws-td-title">
                    <span className="ws-row-icon">{row.icon ?? '📄'}</span>
                    <input
                      className="ws-prop-input ws-title-input"
                      value={row.title}
                      placeholder="Sin título"
                      onChange={(e) => store.updatePage(row.id, { title: e.target.value })}
                    />
                    <span className="ws-row-actions">
                      <button type="button" onClick={() => store.navigate(row.id)}>
                        Abrir
                      </button>
                      <button type="button" title="Mover a la papelera" onClick={() => store.trashPage(row.id)}>
                        🗑
                      </button>
                    </span>
                  </td>
                  {schema.map((prop) => (
                    <td key={prop.id}>
                      <PropertyValue db={page} prop={prop} row={row} compact />
                    </td>
                  ))}
                  <td />
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && allRows.length > 0 && <div className="ws-db-empty">Ningún elemento coincide con la búsqueda o el filtro.</div>}
          <button type="button" className="ws-table-new" onClick={() => addRow()}>
            + Nuevo
          </button>
        </div>
      )}

      {view === 'board' && (
        <div className="ws-board">
          {!groupProp && <div className="ws-muted ws-board-empty">Añade una propiedad de tipo “Selección” o “Persona” para agrupar el tablero.</div>}
          {groupProp &&
            [...(groupProp.options ?? []), null].map((opt) => {
              const key = opt?.id ?? '__none'
              const cards = rows.filter((r) => (r.props?.[groupProp.id] ?? null) === (opt?.id ?? null))
              if (!opt && !cards.length) return null
              return (
                <div
                  key={key}
                  className={`ws-board-col ${overCol === key ? 'over' : ''}`}
                  onDragOver={(e) => {
                    if (!dragRow) return
                    e.preventDefault()
                    setOverCol(key)
                  }}
                  onDragLeave={() => setOverCol((c) => (c === key ? null : c))}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (dragRow) store.updatePage(dragRow, (p) => ({ props: { ...p.props, [groupProp.id]: opt?.id ?? null } }))
                    setDragRow(null)
                    setOverCol(null)
                  }}
                >
                  <div className="ws-board-head">
                    {opt ? (
                      <Choice prop={groupProp} option={opt} />
                    ) : (
                      <span className="ws-tag ws-tag-gray">Sin {groupProp.name.toLowerCase()}</span>
                    )}
                    <span className="ws-muted">{cards.length}</span>
                  </div>
                  {cards.map((row) => (
                    <div
                      key={row.id}
                      className={`ws-card ${dragRow === row.id ? 'dragging' : ''}`}
                      draggable
                      onDragStart={(e) => {
                        setDragRow(row.id)
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('text/plain', row.id)
                      }}
                      onDragEnd={() => {
                        setDragRow(null)
                        setOverCol(null)
                      }}
                      onClick={() => store.navigate(row.id)}
                    >
                      <div className="ws-card-title">
                        {row.icon && <span>{row.icon}</span>}
                        {row.title || 'Sin título'}
                      </div>
                      <div className="ws-card-props">{cardMeta(row, groupProp.id)}</div>
                    </div>
                  ))}
                  <button type="button" className="ws-board-new" onClick={() => addRow({ [groupProp.id]: opt?.id ?? null })}>
                    + Nuevo
                  </button>
                </div>
              )
            })}
        </div>
      )}

      {view === 'calendar' &&
        (dp ? (
          <CalendarView db={page} rows={rows} dateProp={dp} onAdd={(iso) => addRow({ [dp.id]: iso })} />
        ) : (
          <div className="ws-muted ws-board-empty">
            Añade una propiedad de tipo “Fecha” para ver el calendario.{' '}
            <button type="button" className="ws-inline-link" onClick={() => addProperty('date')}>
              Añadir fecha
            </button>
          </div>
        ))}

      {headerMenu && (
        <PropertyHeaderMenu
          db={page}
          prop={schema.find((s) => s.id === headerMenu.prop.id) ?? headerMenu.prop}
          anchor={headerMenu.anchor}
          onClose={() => setHeaderMenu(null)}
        />
      )}
      {addAnchor && (
        <Popover anchor={addAnchor} onClose={() => setAddAnchor(null)} className="ws-block-menu" align="end">
          <div className="ws-menu-section">Tipo de propiedad</div>
          {PROPERTY_TYPES.map((t) => (
            <MenuItem key={t.type} icon={t.icon} label={t.label} onClick={() => addProperty(t.type)} />
          ))}
        </Popover>
      )}
      {filterAnchor && <FilterMenu db={page} anchor={filterAnchor} onClose={() => setFilterAnchor(null)} />}
      {sortAnchor && <SortMenu db={page} anchor={sortAnchor} onClose={() => setSortAnchor(null)} />}
    </div>
  )
}

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

function CalendarView({
  db,
  rows,
  dateProp: dp,
  onAdd,
}: {
  db: Page
  rows: Page[]
  dateProp: Property
  onAdd: (iso: string) => void
}) {
  const store = useStore()
  const today = todayIso()
  const [month, setMonth] = useState(() => today.slice(0, 7))
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)

  const first = new Date(`${month}-01T00:00:00`)
  const offset = (first.getDay() + 6) % 7 // Monday-first
  const startIso = addDaysIso(`${month}-01`, -offset)
  const days = Array.from({ length: 42 }, (_, i) => addDaysIso(startIso, i))
  const byDay = new Map<string, Page[]>()
  for (const r of rows) {
    const v = r.props?.[dp.id]
    if (typeof v === 'string') byDay.set(v, [...(byDay.get(v) ?? []), r])
  }
  const shift = (n: number) => {
    const d = new Date(`${month}-01T00:00:00`)
    d.setMonth(d.getMonth() + n)
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  const undated = rows.filter((r) => !r.props?.[dp.id])

  return (
    <div className="ws-cal">
      <div className="ws-cal-head">
        <strong>{capitalizeFirst(first.toLocaleDateString('es', { month: 'long', year: 'numeric' }))}</strong>
        <span style={{ flex: 1 }} />
        <button type="button" className="ws-db-tool" onClick={() => shift(-1)} aria-label="Mes anterior">
          ‹
        </button>
        <button type="button" className="ws-db-tool" onClick={() => setMonth(today.slice(0, 7))}>
          Hoy
        </button>
        <button type="button" className="ws-db-tool" onClick={() => shift(1)} aria-label="Mes siguiente">
          ›
        </button>
      </div>
      <div className="ws-cal-grid">
        {WEEKDAYS.map((d) => (
          <div key={d} className="ws-cal-wd">
            {d}
          </div>
        ))}
        {days.map((iso) => (
          <div
            key={iso}
            className={`ws-cal-day ${iso.slice(0, 7) !== month ? 'out' : ''} ${iso === today ? 'today' : ''} ${over === iso ? 'over' : ''}`}
            onDragOver={(e) => {
              if (!drag) return
              e.preventDefault()
              setOver(iso)
            }}
            onDrop={(e) => {
              e.preventDefault()
              if (drag) store.updatePage(drag, (p) => ({ props: { ...p.props, [dp.id]: iso } }))
              setDrag(null)
              setOver(null)
            }}
          >
            <div className="ws-cal-num">
              <span>{Number(iso.slice(8))}</span>
              <button type="button" className="ws-cal-add" title="Nuevo en este día" onClick={() => onAdd(iso)}>
                +
              </button>
            </div>
            {(byDay.get(iso) ?? []).map((r) => {
              const done = isRowDone(db, r)
              const u = urgencyOf(iso, done)
              return (
                <div
                  key={r.id}
                  className={`ws-cal-item ${done ? 'done' : ''} ${u === 'overdue' ? 'overdue' : ''}`}
                  draggable
                  onDragStart={(e) => {
                    setDrag(r.id)
                    e.dataTransfer.setData('text/plain', r.id)
                  }}
                  onDragEnd={() => {
                    setDrag(null)
                    setOver(null)
                  }}
                  onClick={() => store.navigate(r.id)}
                  title={r.title}
                >
                  {r.icon && <span>{r.icon}</span>} {r.title || 'Sin título'}
                </div>
              )
            })}
          </div>
        ))}
      </div>
      {undated.length > 0 && (
        <div className="ws-cal-undated">
          <span className="ws-muted">Sin fecha:</span>
          {undated.map((r) => (
            <span
              key={r.id}
              className="ws-cal-item"
              draggable
              onDragStart={(e) => {
                setDrag(r.id)
                e.dataTransfer.setData('text/plain', r.id)
              }}
              onClick={() => store.navigate(r.id)}
            >
              {r.icon} {r.title || 'Sin título'}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function capitalizeFirst(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
