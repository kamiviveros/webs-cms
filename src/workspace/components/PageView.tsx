'use client'

import React, { useEffect, useRef, useState } from 'react'

import { setCaret } from '../caret'

import { COVERS, EMOJI_GROUPS } from '../constants'
import { download, pageToMarkdown } from '../markdown'
import { useStore } from '../store'
import type { Page } from '../types'
import { Database, PropertyValue } from './Database'
import { Editable } from './Editable'
import { Editor, type EditorHandle } from './Editor'
import { isBlankPage, TEMPLATES } from '../templates'
import { CoverPicker, EmojiPicker } from './Pickers'
import { type Anchor, anchorOf, MenuItem, Popover } from './Popover'

export function timeAgo(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 45) return 'justo ahora'
  const m = Math.round(s / 60)
  if (m < 60) return `hace ${m} min`
  const h = Math.round(m / 60)
  if (h < 24) return `hace ${h} h`
  const d = Math.round(h / 24)
  if (d < 30) return `hace ${d} d`
  return new Date(ts).toLocaleDateString('es')
}

export function Topbar({ page }: { page: Page }) {
  const store = useStore()
  const [more, setMore] = useState<Anchor | null>(null)
  const trail = store.ancestors(page.id)

  return (
    <div className="ws-topbar">
      {!store.state.sidebarOpen && (
        <button
          type="button"
          className="ws-icon-btn"
          title="Abrir barra lateral"
          onClick={() => store.setState((s) => ({ ...s, sidebarOpen: true }))}
        >
          ☰
        </button>
      )}
      <nav className="ws-breadcrumbs">
        {trail.map((p, i) => (
          <React.Fragment key={p.id}>
            {i > 0 && <span className="ws-crumb-sep">/</span>}
            <button type="button" className="ws-crumb" onClick={() => store.navigate(p.id)}>
              {p.icon && <span>{p.icon}</span>}
              <span className="ws-crumb-title">{p.title || 'Sin título'}</span>
            </button>
          </React.Fragment>
        ))}
      </nav>
      <div className="ws-topbar-right">
        <span className="ws-muted ws-edited">Editado {timeAgo(page.updatedAt)}</span>
        <button
          type="button"
          className={`ws-icon-btn ${page.favorite ? 'ws-star-on' : ''}`}
          title={page.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
          onClick={() => store.updatePage(page.id, { favorite: !page.favorite })}
        >
          {page.favorite ? '★' : '☆'}
        </button>
        <button type="button" className="ws-icon-btn" title="Más" onClick={(e) => setMore(anchorOf(e.currentTarget))}>
          ⋯
        </button>
      </div>
      {more && (
        <Popover anchor={more} onClose={() => setMore(null)} className="ws-block-menu" align="end">
          <MenuItem
            icon="↔"
            label="Ancho completo"
            hint={<Switch on={page.fullWidth} />}
            onClick={() => store.updatePage(page.id, { fullWidth: !page.fullWidth })}
          />
          <MenuItem
            icon="Aa"
            label="Texto pequeño"
            hint={<Switch on={page.smallText} />}
            onClick={() => store.updatePage(page.id, { smallText: !page.smallText })}
          />
          <div className="ws-menu-sep" />
          <MenuItem
            icon="⧉"
            label="Duplicar"
            onClick={() => {
              setMore(null)
              const id = store.duplicatePage(page.id)
              if (id) store.navigate(id)
            }}
          />
          <MenuItem
            icon="⬇"
            label="Exportar a Markdown"
            onClick={() => {
              setMore(null)
              download(`${(page.title || 'pagina').replace(/[^\w\- ]+/g, '').trim() || 'pagina'}.md`, pageToMarkdown(page, store.state))
            }}
          />
          <MenuItem
            icon="🔗"
            label="Copiar enlace"
            onClick={() => {
              setMore(null)
              navigator.clipboard?.writeText(window.location.href)
            }}
          />
          <div className="ws-menu-sep" />
          <MenuItem
            icon="🗑"
            label="Mover a la papelera"
            danger
            onClick={() => {
              setMore(null)
              store.trashPage(page.id)
            }}
          />
          <div className="ws-menu-foot">
            {countWords(page)} palabras · Creado {new Date(page.createdAt).toLocaleDateString('es')}
          </div>
        </Popover>
      )}
    </div>
  )
}

const countWords = (page: Page) => {
  const div = typeof document !== 'undefined' ? document.createElement('div') : null
  if (!div) return 0
  div.innerHTML = page.blocks.map((b) => b.html).join(' ')
  return (div.textContent ?? '').split(/\s+/).filter(Boolean).length + page.title.split(/\s+/).filter(Boolean).length
}

const Switch = ({ on }: { on: boolean }) => <span className={`ws-switch ${on ? 'on' : ''}`} />

export function PageView({ page }: { page: Page }) {
  const store = useStore()
  const editorHandle = useRef<EditorHandle | null>(null)
  const titleRef = useRef<HTMLDivElement | null>(null)

  // Freshly created pages start with the caret in the title.
  useEffect(() => {
    if (!page.title && Date.now() - page.createdAt < 3000 && titleRef.current) {
      setCaret(titleRef.current, 'end')
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [emoji, setEmoji] = useState<Anchor | null>(null)
  const [cover, setCover] = useState<Anchor | null>(null)
  const parent = page.parentId ? store.state.pages[page.parentId] : undefined
  const parentDb = parent?.kind === 'database' ? parent : undefined
  const trashedAncestor = store.ancestors(page.id).find((p) => p.trashed)

  const randomEmoji = () => {
    const all = EMOJI_GROUPS[0].emojis
    return all[Math.floor(Math.random() * all.length)]
  }

  return (
    <div className={`ws-page ${page.fullWidth ? 'full' : ''} ${page.smallText ? 'small' : ''}`}>
      {trashedAncestor && (
        <div className="ws-trash-banner">
          Esta página está en la papelera.
          <button type="button" onClick={() => store.restorePage(trashedAncestor.id)}>
            Restaurar
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.confirm('¿Eliminar definitivamente esta página?')) store.deletePage(trashedAncestor.id)
            }}
          >
            Eliminar definitivamente
          </button>
        </div>
      )}
      {page.cover && (
        <div className="ws-cover" style={{ background: page.cover }}>
          <div className="ws-cover-actions">
            <button type="button" onClick={(e) => setCover(anchorOf(e.currentTarget))}>
              Cambiar portada
            </button>
            <button type="button" onClick={() => store.updatePage(page.id, { cover: null })}>
              Quitar
            </button>
          </div>
        </div>
      )}
      <div className={`ws-page-inner ${page.cover ? 'has-cover' : ''} ${page.icon ? 'has-icon' : ''}`}>
        {page.icon && (
          <button type="button" className="ws-page-icon" onClick={(e) => setEmoji(anchorOf(e.currentTarget))}>
            {page.icon}
          </button>
        )}
        <div className="ws-page-controls">
          {!page.icon && (
            <button type="button" onClick={() => store.updatePage(page.id, { icon: randomEmoji() })}>
              ☺ Añadir icono
            </button>
          )}
          {!page.cover && (
            <button
              type="button"
              onClick={() =>
                store.updatePage(page.id, { cover: COVERS[Math.floor(Math.random() * COVERS.length)] })
              }
            >
              🖼 Añadir portada
            </button>
          )}
        </div>
        <Editable
          register={(el) => (titleRef.current = el)}
          html={page.title}
          plain
          className="ws-title"
          placeholder="Sin título"
          alwaysPlaceholder
          onInput={(el) => store.updatePage(page.id, { title: (el.textContent ?? '').replace(/\n/g, ' ').replace(/\u00a0/g, ' ') })}
          onPaste={(e) => {
            e.preventDefault()
            document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' '))
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || (e.key === 'ArrowDown' && page.kind === 'page')) {
              e.preventDefault()
              if (page.kind === 'page') editorHandle.current?.focusFirst()
              else (e.currentTarget as HTMLElement).blur()
            }
          }}
        />

        {parentDb && (
          <div className="ws-row-props">
            {(parentDb.schema ?? []).map((prop) => (
              <div key={prop.id} className="ws-row-prop">
                <span className="ws-row-prop-name">{prop.name}</span>
                <span className="ws-row-prop-value">
                  <PropertyValue db={parentDb} prop={prop} row={page} />
                </span>
              </div>
            ))}
            <div className="ws-menu-sep" />
          </div>
        )}

        {page.kind === 'database' ? (
          <Database page={page} />
        ) : (
          <>
            <Editor page={page} handleRef={editorHandle} />
            {isBlankPage(page.blocks) && !parentDb && page.children.length === 0 && (
              <div className="ws-templates">
                <div className="ws-muted ws-templates-label">Empieza con una plantilla</div>
                {TEMPLATES.map((t) => (
                  <button type="button" key={t.id} className="ws-template" onClick={() => t.apply(store, page.id)}>
                    <span className="ws-template-icon">{t.icon}</span>
                    <span>
                      <span className="ws-template-name">{t.name}</span>
                      <span className="ws-muted ws-template-desc">{t.description}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {emoji && (
        <EmojiPicker
          anchor={emoji}
          onClose={() => setEmoji(null)}
          onPick={(icon) => {
            store.updatePage(page.id, { icon })
            setEmoji(null)
          }}
          onRemove={() => {
            store.updatePage(page.id, { icon: null })
            setEmoji(null)
          }}
        />
      )}
      {cover && (
        <CoverPicker
          anchor={cover}
          onClose={() => setCover(null)}
          onPick={(c) => store.updatePage(page.id, { cover: c })}
          onRemove={() => {
            store.updatePage(page.id, { cover: null })
            setCover(null)
          }}
        />
      )}
    </div>
  )
}
