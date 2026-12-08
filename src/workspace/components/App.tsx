'use client'

import React, { useEffect, useMemo, useState } from 'react'

import { OPEN_AI_SETTINGS } from '../ai'
import { htmlToText } from '../caret'
import { normalize } from '../constants'
import { HOME, StoreProvider, useStore } from '../store'
import { AiSettings } from './AiSettings'
import { Home } from './Home'
import type { Page } from '../types'
import { PageView, timeAgo, Topbar } from './PageView'
import { Sidebar } from './Sidebar'

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  )
}

function Shell() {
  const store = useStore()
  const { state } = store
  const [search, setSearch] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)

  useEffect(() => {
    const open = () => setAiOpen(true)
    window.addEventListener(OPEN_AI_SETTINGS, open)
    return () => window.removeEventListener(OPEN_AI_SETTINGS, open)
  }, [])
  const page = state.currentId ? state.pages[state.currentId] : undefined

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      if (mod && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p')) {
        e.preventDefault()
        setSearch((v) => !v)
      }
      if (mod && e.key === '\\') {
        e.preventDefault()
        store.setState((s) => ({ ...s, sidebarOpen: !s.sidebarOpen }))
      }
      if (mod && e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        store.navigate(store.createPage(null))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [store])

  // On phones the sidebar overlays the page: start closed and close it after
  // navigating so the chosen page is visible.
  const isNarrow = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches
  useEffect(() => {
    if (isNarrow()) store.setState((s) => (s.sidebarOpen ? { ...s, sidebarOpen: false } : s))
  }, [state.currentId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    document.title = page
      ? `${page.icon ? `${page.icon} ` : ''}${page.title || 'Sin título'}`
      : state.currentId === HOME
        ? `Inicio · ${state.name}`
        : state.name
  }, [page?.title, page?.icon, state.name]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="ws-root">
      {state.sidebarOpen && <Sidebar onSearch={() => setSearch(true)} />}
      {state.sidebarOpen && (
        <div
          className="ws-sidebar-backdrop"
          onClick={() => store.setState((s) => ({ ...s, sidebarOpen: false }))}
          aria-hidden
        />
      )}
      <main className="ws-main">
        {state.currentId === HOME ? (
          <>
            <div className="ws-topbar">
              {!state.sidebarOpen && (
                <button
                  type="button"
                  className="ws-icon-btn"
                  title="Abrir barra lateral"
                  onClick={() => store.setState((s) => ({ ...s, sidebarOpen: true }))}
                >
                  ☰
                </button>
              )}
              <span className="ws-crumb">🏠 Inicio</span>
            </div>
            <div className="ws-scroll">
              <Home />
            </div>
          </>
        ) : page ? (
          <>
            <Topbar page={page} />
            <div className="ws-scroll">
              <PageView key={page.id} page={page} />
            </div>
          </>
        ) : (
          <div className="ws-empty">
            {!state.sidebarOpen && (
              <button
                type="button"
                className="ws-icon-btn ws-empty-menu"
                onClick={() => store.setState((s) => ({ ...s, sidebarOpen: true }))}
              >
                ☰
              </button>
            )}
            <div className="ws-empty-icon">📄</div>
            <p>No hay ninguna página abierta.</p>
            <button type="button" className="ws-btn-primary" onClick={() => store.navigate(store.createPage(null))}>
              Crear una página
            </button>
          </div>
        )}
      </main>
      {search && <SearchModal onClose={() => setSearch(false)} />}
      {aiOpen && <AiSettings onClose={() => setAiOpen(false)} />}
    </div>
  )
}

function SearchModal({ onClose }: { onClose: () => void }) {
  const store = useStore()
  const [q, setQ] = useState('')
  const [index, setIndex] = useState(0)

  const results = useMemo(() => {
    const visible = Object.values(store.state.pages).filter((p) => store.isVisible(p.id))
    const nq = normalize(q.trim())
    if (!nq) {
      return visible
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 8)
        .map((p) => ({ page: p, snippet: '' }))
    }
    const out: { page: Page; snippet: string; score: number }[] = []
    for (const p of visible) {
      const title = normalize(p.title || 'Sin título')
      if (title.includes(nq)) {
        out.push({ page: p, snippet: '', score: title.startsWith(nq) ? 3 : 2 })
        continue
      }
      for (const b of p.blocks) {
        const text = htmlToText(b.html)
        const i = normalize(text).indexOf(nq)
        if (i >= 0) {
          const start = Math.max(0, i - 30)
          out.push({ page: p, snippet: (start ? '…' : '') + text.slice(start, i + nq.length + 50), score: 1 })
          break
        }
      }
    }
    return out.sort((a, b) => b.score - a.score || b.page.updatedAt - a.page.updatedAt).slice(0, 20)
  }, [q, store])

  const total = results.length + (q.trim() ? 1 : 0)

  const choose = (i: number) => {
    if (i < results.length) store.navigate(results[i].page.id)
    else store.navigate(store.createPage(null, { title: q.trim() }))
    onClose()
  }

  const parentTitle = (p: Page) => {
    const parent = p.parentId ? store.state.pages[p.parentId] : undefined
    return parent ? `${parent.icon ?? ''} ${parent.title || 'Sin título'}` : ''
  }

  return (
    <div className="ws-modal-backdrop" onMouseDown={onClose}>
      <div className="ws-search" onMouseDown={(e) => e.stopPropagation()}>
        <div className="ws-search-input">
          <span>🔍</span>
          <input
            autoFocus
            placeholder={`Buscar en ${store.state.name}…`}
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setIndex(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setIndex((i) => (i + 1) % Math.max(total, 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setIndex((i) => (i - 1 + total) % Math.max(total, 1))
              } else if (e.key === 'Enter' && total) {
                e.preventDefault()
                choose(index)
              } else if (e.key === 'Escape') {
                onClose()
              }
            }}
          />
        </div>
        <div className="ws-search-results">
          <div className="ws-menu-section">{q.trim() ? 'Resultados' : 'Recientes'}</div>
          {results.map((r, i) => (
            <button
              type="button"
              key={r.page.id}
              className={`ws-search-row ${i === index ? 'active' : ''}`}
              onMouseEnter={() => setIndex(i)}
              onClick={() => choose(i)}
            >
              <span className="ws-search-icon">{r.page.icon ?? (r.page.kind === 'database' ? '▦' : '📄')}</span>
              <span className="ws-search-text">
                <span className="ws-search-title">
                  {r.page.title || 'Sin título'}
                  {parentTitle(r.page) && <span className="ws-muted"> — {parentTitle(r.page)}</span>}
                </span>
                {r.snippet && <span className="ws-search-snippet">{r.snippet}</span>}
              </span>
              <span className="ws-muted ws-search-time">{timeAgo(r.page.updatedAt)}</span>
            </button>
          ))}
          {q.trim() && (
            <button
              type="button"
              className={`ws-search-row ${index === results.length ? 'active' : ''}`}
              onMouseEnter={() => setIndex(results.length)}
              onClick={() => choose(results.length)}
            >
              <span className="ws-search-icon">✚</span>
              <span className="ws-search-text">
                <span className="ws-search-title">Crear página “{q.trim()}”</span>
              </span>
            </button>
          )}
          {!q.trim() && results.length === 0 && <div className="ws-menu-empty">No hay páginas todavía</div>}
        </div>
        <div className="ws-search-foot ws-muted">↑↓ para navegar · Enter para abrir · Esc para cerrar</div>
      </div>
    </div>
  )
}
