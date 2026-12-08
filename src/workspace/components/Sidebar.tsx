'use client'

import React, { useRef, useState } from 'react'

import { openAiSettings } from '../ai'
import { normalize } from '../constants'
import { HOME, useStore } from '../store'
import { TEMPLATES } from '../templates'
import type { Page } from '../types'
import { type Anchor, anchorOf, MenuItem, Popover } from './Popover'

type DropPos = 'before' | 'inside' | 'after'

export function Sidebar({ onSearch }: { onSearch: () => void }) {
  const store = useStore()
  const { state } = store
  const [trash, setTrash] = useState<Anchor | null>(null)
  const [wsMenu, setWsMenu] = useState<Anchor | null>(null)
  const [drag, setDrag] = useState<{ id: string; over?: string; pos?: DropPos } | null>(null)
  const resizing = useRef(false)

  const favorites = Object.values(state.pages).filter((p) => p.favorite && store.isVisible(p.id))
  const roots = state.rootIds.map((id) => state.pages[id]).filter((p): p is Page => !!p && !p.trashed)

  const newRootPage = () => store.navigate(store.createPage(null))

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    resizing.current = true
    const onMove = (ev: MouseEvent) => {
      const w = Math.max(200, Math.min(480, ev.clientX))
      store.setState((s) => ({ ...s, sidebarWidth: w }))
    }
    const onUp = () => {
      resizing.current = false
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.classList.remove('ws-resizing')
    }
    document.body.classList.add('ws-resizing')
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  const dropOn = () => {
    if (!drag?.over || !drag.pos || drag.over === drag.id) return setDrag(null)
    const target = state.pages[drag.over]
    if (!target) return setDrag(null)
    if (drag.pos === 'inside') {
      if (target.kind !== 'database') store.movePage(drag.id, target.id)
    } else {
      const siblings = target.parentId ? state.pages[target.parentId].children : state.rootIds
      const without = siblings.filter((s) => s !== drag.id)
      const idx = without.indexOf(target.id) + (drag.pos === 'after' ? 1 : 0)
      store.movePage(drag.id, target.parentId, idx)
    }
    setDrag(null)
  }

  return (
    <aside className="ws-sidebar" style={{ width: state.sidebarWidth }}>
      <div className="ws-sidebar-top">
        <button type="button" className="ws-workspace" onClick={(e) => setWsMenu(anchorOf(e.currentTarget))}>
          <span className="ws-workspace-avatar">{(state.name || 'E')[0].toUpperCase()}</span>
          <span className="ws-workspace-name">{state.name}</span>
          <span className="ws-muted">⌄</span>
        </button>
        <button
          type="button"
          className="ws-icon-btn ws-collapse"
          title="Cerrar barra lateral (Ctrl+\)"
          onClick={() => store.setState((s) => ({ ...s, sidebarOpen: false }))}
        >
          «
        </button>
      </div>

      <div className="ws-side-actions">
        <button
          type="button"
          className={`ws-side-item ${state.currentId === HOME ? 'active' : ''}`}
          onClick={() => store.navigate(HOME)}
        >
          <span className="ws-side-icon">🏠</span>
          <span>Inicio</span>
        </button>
        <button type="button" className="ws-side-item" onClick={onSearch}>
          <span className="ws-side-icon">🔍</span>
          <span>Buscar</span>
          <kbd>Ctrl K</kbd>
        </button>
        <button
          type="button"
          className="ws-side-item"
          onClick={() => store.setState((s) => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' }))}
        >
          <span className="ws-side-icon">{state.theme === 'dark' ? '☀️' : '🌙'}</span>
          <span>{state.theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}</span>
        </button>
        <button type="button" className="ws-side-item" onClick={newRootPage}>
          <span className="ws-side-icon">✚</span>
          <span>Nueva página</span>
        </button>
        <button
          type="button"
          className="ws-side-item"
          onClick={() => {
            const id = store.createPage(null)
            TEMPLATES.find((t) => t.id === 'meeting')!.apply(store, id)
            store.navigate(id)
          }}
        >
          <span className="ws-side-icon">🎙️</span>
          <span>Nueva reunión</span>
        </button>
        <button type="button" className="ws-side-item" onClick={openAiSettings}>
          <span className="ws-side-icon">✨</span>
          <span>Configurar IA</span>
        </button>
      </div>

      <div className="ws-side-scroll">
        {favorites.length > 0 && (
          <div className="ws-side-section">
            <div className="ws-side-heading">Favoritos</div>
            {favorites.map((p) => (
              <TreeItem key={`fav-${p.id}`} page={p} depth={0} prefix="fav" drag={null} setDrag={() => {}} onDrop={() => {}} />
            ))}
          </div>
        )}
        <div className="ws-side-section">
          <div className="ws-side-heading">
            Privado
            <button type="button" className="ws-icon-btn ws-heading-add" title="Añadir página" onClick={newRootPage}>
              +
            </button>
          </div>
          {roots.map((p) => (
            <TreeItem key={p.id} page={p} depth={0} prefix="tree" drag={drag} setDrag={setDrag} onDrop={dropOn} />
          ))}
          {roots.length === 0 && <div className="ws-muted ws-side-empty">No hay páginas</div>}
        </div>
      </div>

      <div className="ws-side-bottom">
        <button type="button" className="ws-side-item" onClick={(e) => setTrash(anchorOf(e.currentTarget))}>
          <span className="ws-side-icon">🗑</span>
          <span>Papelera</span>
        </button>
      </div>

      <div className="ws-resize" onMouseDown={startResize} />

      {trash && <TrashPanel anchor={trash} onClose={() => setTrash(null)} />}
      {wsMenu && (
        <Popover anchor={wsMenu} onClose={() => setWsMenu(null)} className="ws-block-menu">
          <div className="ws-menu-section">Nombre del espacio</div>
          <input
            autoFocus
            className="ws-select-search"
            value={state.name}
            onChange={(e) => store.setState((s) => ({ ...s, name: e.target.value }))}
            onKeyDown={(e) => e.key === 'Enter' && setWsMenu(null)}
          />
          <div className="ws-menu-sep" />
          <MenuItem
            icon="⬇"
            label="Exportar copia (JSON)"
            onClick={() => {
              const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
              const a = document.createElement('a')
              a.href = URL.createObjectURL(blob)
              a.download = 'espacio-de-trabajo.json'
              a.click()
              setWsMenu(null)
            }}
          />
          <MenuItem
            icon="⬆"
            label="Importar copia (JSON)"
            onClick={() => {
              const input = document.createElement('input')
              input.type = 'file'
              input.accept = 'application/json'
              input.onchange = async () => {
                const file = input.files?.[0]
                if (!file) return
                try {
                  const data = JSON.parse(await file.text())
                  if (data?.version === 1 && data.pages) store.setState(() => data)
                  else window.alert('El archivo no es una copia válida.')
                } catch {
                  window.alert('No se pudo leer el archivo.')
                }
              }
              input.click()
              setWsMenu(null)
            }}
          />
          <MenuItem
            icon="↺"
            label="Restablecer contenido de ejemplo"
            danger
            onClick={() => {
              if (window.confirm('Se borrarán todas tus páginas. ¿Continuar?')) {
                window.localStorage.removeItem('workspace-v1')
                window.location.hash = ''
                window.location.reload()
              }
            }}
          />
        </Popover>
      )}
    </aside>
  )
}

function TreeItem({
  page,
  depth,
  prefix,
  drag,
  setDrag,
  onDrop,
}: {
  page: Page
  depth: number
  prefix: string
  drag: { id: string; over?: string; pos?: DropPos } | null
  setDrag: (d: { id: string; over?: string; pos?: DropPos } | null) => void
  onDrop: () => void
}) {
  const store = useStore()
  const { state } = store
  const [menu, setMenu] = useState<Anchor | null>(null)
  const [renaming, setRenaming] = useState(false)
  const key = prefix === 'fav' ? `fav:${page.id}` : page.id
  const open = !!state.expanded[key]
  const children = page.children.map((id) => state.pages[id]).filter((p): p is Page => !!p && !p.trashed)
  const active = state.currentId === page.id
  const draggable = prefix === 'tree'
  const dropHere = drag && drag.over === page.id && drag.id !== page.id ? drag.pos : undefined

  return (
    <>
      <div
        className={`ws-tree-item ${active ? 'active' : ''} ${dropHere ? `drop-${dropHere}` : ''}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => store.navigate(page.id)}
        draggable={draggable && !renaming}
        onDragStart={(e) => {
          if (!draggable) return
          e.stopPropagation()
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', page.id)
          setDrag({ id: page.id })
        }}
        onDragOver={(e) => {
          if (!drag) return
          e.preventDefault()
          e.stopPropagation()
          const r = e.currentTarget.getBoundingClientRect()
          const y = e.clientY - r.top
          const pos: DropPos = y < r.height * 0.28 ? 'before' : y > r.height * 0.72 ? 'after' : 'inside'
          if (drag.over !== page.id || drag.pos !== pos) setDrag({ ...drag, over: page.id, pos })
        }}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          onDrop()
        }}
        onDragEnd={() => setDrag(null)}
      >
        <button
          type="button"
          className={`ws-tree-toggle ${open ? 'open' : ''}`}
          onClick={(e) => {
            e.stopPropagation()
            store.toggleExpanded(key)
          }}
          aria-label="Expandir"
        >
          ▶
        </button>
        <span className="ws-tree-icon">{page.icon ?? (page.kind === 'database' ? '▦' : '📄')}</span>
        {renaming ? (
          <input
            autoFocus
            className="ws-tree-rename"
            defaultValue={page.title}
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => {
              store.updatePage(page.id, { title: e.target.value })
              setRenaming(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setRenaming(false)
            }}
          />
        ) : (
          <span className="ws-tree-title">{page.title || 'Sin título'}</span>
        )}
        <span className="ws-tree-actions">
          <button
            type="button"
            className="ws-icon-btn"
            title="Eliminar, duplicar y más…"
            onClick={(e) => {
              e.stopPropagation()
              setMenu(anchorOf(e.currentTarget))
            }}
          >
            ⋯
          </button>
          <button
            type="button"
            className="ws-icon-btn"
            title={page.kind === 'database' ? 'Añadir fila' : 'Añadir una página dentro'}
            onClick={(e) => {
              e.stopPropagation()
              const id = store.createPage(page.id, {}, { link: true })
              store.toggleExpanded(key, true)
              store.navigate(id)
            }}
          >
            +
          </button>
        </span>
      </div>
      {open &&
        (children.length ? (
          children.map((c) => (
            <TreeItem key={c.id} page={c} depth={depth + 1} prefix={prefix} drag={drag} setDrag={setDrag} onDrop={onDrop} />
          ))
        ) : (
          <div className="ws-tree-empty" style={{ paddingLeft: 30 + depth * 14 }}>
            No hay páginas dentro
          </div>
        ))}
      {menu && (
        <Popover anchor={menu} onClose={() => setMenu(null)} className="ws-block-menu">
          <MenuItem
            icon={page.favorite ? '★' : '☆'}
            label={page.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
            onClick={() => {
              store.updatePage(page.id, { favorite: !page.favorite })
              setMenu(null)
            }}
          />
          <MenuItem
            icon="✎"
            label="Renombrar"
            onClick={() => {
              setMenu(null)
              setRenaming(true)
            }}
          />
          <MenuItem
            icon="⧉"
            label="Duplicar"
            onClick={() => {
              setMenu(null)
              store.duplicatePage(page.id)
            }}
          />
          <div className="ws-menu-sep" />
          <MenuItem
            icon="🗑"
            label="Mover a la papelera"
            danger
            onClick={() => {
              setMenu(null)
              store.trashPage(page.id)
            }}
          />
        </Popover>
      )}
    </>
  )
}

function TrashPanel({ anchor, onClose }: { anchor: Anchor; onClose: () => void }) {
  const store = useStore()
  const [q, setQ] = useState('')
  const trashed = Object.values(store.state.pages)
    .filter((p) => p.trashed && normalize(p.title || 'Sin título').includes(normalize(q)))
    .sort((a, b) => b.updatedAt - a.updatedAt)
  return (
    <Popover anchor={{ ...anchor, top: anchor.top, bottom: anchor.top }} onClose={onClose} className="ws-trash">
      <input
        autoFocus
        className="ws-select-search"
        placeholder="Buscar páginas en la papelera"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {trashed.length === 0 && <div className="ws-menu-empty">La papelera está vacía</div>}
      {trashed.map((p) => (
        <div key={p.id} className="ws-trash-row">
          <button
            type="button"
            className="ws-trash-title"
            onClick={() => {
              store.navigate(p.id)
              onClose()
            }}
          >
            <span>{p.icon ?? '📄'}</span> {p.title || 'Sin título'}
          </button>
          <button type="button" className="ws-icon-btn" title="Restaurar" onClick={() => store.restorePage(p.id)}>
            ↺
          </button>
          <button
            type="button"
            className="ws-icon-btn"
            title="Eliminar definitivamente"
            onClick={() => {
              if (window.confirm('¿Eliminar definitivamente esta página?')) store.deletePage(p.id)
            }}
          >
            🗑
          </button>
        </div>
      ))}
    </Popover>
  )
}
