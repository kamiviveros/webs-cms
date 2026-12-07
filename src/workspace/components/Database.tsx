'use client'

import React, { useState } from 'react'

import { COLORS, PROPERTY_TYPES } from '../constants'
import { uid, useStore } from '../store'
import type { BlockColor, Page, Property, PropertyType, PropValue, SelectOption } from '../types'
import { type Anchor, anchorOf, MenuItem, Popover } from './Popover'

const OPTION_COLORS: BlockColor[] = ['blue', 'green', 'orange', 'purple', 'pink', 'red', 'yellow', 'brown', 'gray']

export function Tag({ option }: { option?: SelectOption }) {
  if (!option) return null
  return <span className={`ws-tag ws-tag-${option.color}`}>{option.name}</span>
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
    case 'date':
      return (
        <input
          className="ws-prop-input"
          type="date"
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => set(e.target.value || null)}
        />
      )
    case 'select': {
      const option = prop.options?.find((o) => o.id === value)
      return (
        <>
          <button
            type="button"
            className="ws-prop-select"
            onClick={(e) => setSelAnchor(anchorOf(e.currentTarget))}
          >
            {option ? <Tag option={option} /> : <span className="ws-muted">{compact ? '' : 'Vacío'}</span>}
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

  const create = () => {
    const name = q.trim()
    if (!name) return
    const option: SelectOption = { id: uid(), name, color: OPTION_COLORS[options.length % OPTION_COLORS.length] }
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
        placeholder="Busca o crea una opción"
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
        <MenuItem key={o.id} label={<Tag option={o} />} active={o.id === value} onClick={() => onChange(o.id)} />
      ))}
      {q.trim() && !exact && (
        <MenuItem icon="+" label={<>Crear <Tag option={{ id: '', name: q.trim(), color: OPTION_COLORS[options.length % OPTION_COLORS.length] }} /></>} onClick={create} />
      )}
    </Popover>
  )
}

function PropertyHeaderMenu({
  db,
  prop,
  anchor,
  onClose,
}: {
  db: Page
  prop: Property
  anchor: Anchor
  onClose: () => void
}) {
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
      <div className="ws-menu-section">Tipo</div>
      {PROPERTY_TYPES.map((t) => (
        <MenuItem
          key={t.type}
          icon={t.icon}
          label={t.label}
          active={t.type === prop.type}
          onClick={() => patchProp({ type: t.type, options: t.type === 'select' ? prop.options ?? [] : prop.options })}
        />
      ))}
      {prop.type === 'select' && (prop.options?.length ?? 0) > 0 && (
        <>
          <div className="ws-menu-section">Opciones</div>
          {prop.options!.map((o) => (
            <div key={o.id} className="ws-option-row">
              <Tag option={o} />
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
          store.updatePage(db.id, (p) => ({ schema: p.schema?.filter((s) => s.id !== prop.id) }))
          onClose()
        }}
      />
    </Popover>
  )
}

export function Database({ page }: { page: Page }) {
  const store = useStore()
  const schema = page.schema ?? []
  const rows = page.children.map((id) => store.state.pages[id]).filter((p): p is Page => !!p && !p.trashed)
  const view = page.view ?? 'table'
  const [headerMenu, setHeaderMenu] = useState<{ prop: Property; anchor: Anchor } | null>(null)
  const [addAnchor, setAddAnchor] = useState<Anchor | null>(null)
  const [dragRow, setDragRow] = useState<string | null>(null)
  const [overCol, setOverCol] = useState<string | null>(null)

  const addRow = (props: Record<string, PropValue> = {}) =>
    store.createPage(page.id, { props, blocks: [{ id: uid(), type: 'text', html: '', indent: 0 }] })

  const addProperty = (type: PropertyType) => {
    const label = PROPERTY_TYPES.find((t) => t.type === type)?.label ?? 'Propiedad'
    const prop: Property = { id: uid(), name: label, type, options: type === 'select' ? [] : undefined }
    store.updatePage(page.id, (p) => ({ schema: [...(p.schema ?? []), prop] }))
    setAddAnchor(null)
  }

  const groupProp = schema.find((s) => s.type === 'select')

  return (
    <div className="ws-db">
      <div className="ws-db-tabs">
        <button
          type="button"
          className={view === 'table' ? 'active' : ''}
          onClick={() => store.updatePage(page.id, { view: 'table' })}
        >
          ▦ Tabla
        </button>
        <button
          type="button"
          className={view === 'board' ? 'active' : ''}
          onClick={() => store.updatePage(page.id, { view: 'board' })}
        >
          ▥ Tablero
        </button>
        <span className="ws-db-count">{rows.length} elementos</span>
        <button type="button" className="ws-btn-primary" onClick={() => store.navigate(addRow())}>
          Nuevo
        </button>
      </div>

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
                <tr key={row.id}>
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
          <button type="button" className="ws-table-new" onClick={() => addRow()}>
            + Nuevo
          </button>
        </div>
      )}

      {view === 'board' && (
        <div className="ws-board">
          {!groupProp && <div className="ws-muted ws-board-empty">Añade una propiedad de tipo “Selección” para agrupar el tablero.</div>}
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
                    if (dragRow) {
                      store.updatePage(dragRow, (p) => ({ props: { ...p.props, [groupProp.id]: opt?.id ?? null } }))
                    }
                    setDragRow(null)
                    setOverCol(null)
                  }}
                >
                  <div className="ws-board-head">
                    {opt ? <Tag option={opt} /> : <span className="ws-tag ws-tag-gray">Sin {groupProp.name.toLowerCase()}</span>}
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
                      <div className="ws-card-props">
                        {schema
                          .filter((s) => s.id !== groupProp.id)
                          .map((s) => {
                            const v = row.props?.[s.id]
                            if (v == null || v === '' || v === false) return null
                            if (s.type === 'select') return <Tag key={s.id} option={s.options?.find((o) => o.id === v)} />
                            if (s.type === 'checkbox') return <span key={s.id} className="ws-card-meta">☑ {s.name}</span>
                            if (s.type === 'date') return <span key={s.id} className="ws-card-meta">📅 {formatDate(String(v))}</span>
                            return <span key={s.id} className="ws-card-meta">{String(v)}</span>
                          })}
                      </div>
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
    </div>
  )
}

export function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })
}
