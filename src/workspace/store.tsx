'use client'

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { createSeed } from './seed'
import type { Block, Page, WorkspaceState } from './types'

const STORAGE_KEY = 'workspace-v1'

/** Pseudo page id for the "Inicio" dashboard. */
export const HOME = '__home'

export const uid = (): string =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export const newBlock = (partial: Partial<Block> = {}): Block => ({
  id: uid(),
  type: 'text',
  html: '',
  indent: 0,
  ...partial,
})

export const newPage = (partial: Partial<Page> = {}): Page => {
  const now = Date.now()
  return {
    id: uid(),
    title: '',
    icon: null,
    cover: null,
    parentId: null,
    children: [],
    blocks: [newBlock()],
    kind: 'page',
    favorite: false,
    trashed: false,
    fullWidth: false,
    smallText: false,
    createdAt: now,
    updatedAt: now,
    ...partial,
  }
}

type Updater = (s: WorkspaceState) => WorkspaceState

export interface Store {
  state: WorkspaceState
  /** Latest state, safe to read from timers and async callbacks. */
  getState: () => WorkspaceState
  setState: (fn: Updater) => void
  createPage: (parentId: string | null, partial?: Partial<Page>, opts?: { link?: boolean }) => string
  updatePage: (id: string, patch: Partial<Page> | ((p: Page) => Partial<Page>)) => void
  setBlocks: (pageId: string, blocks: Block[]) => void
  trashPage: (id: string) => void
  restorePage: (id: string) => void
  deletePage: (id: string) => void
  duplicatePage: (id: string) => string | null
  movePage: (id: string, newParentId: string | null, index?: number) => void
  navigate: (id: string | null) => void
  toggleExpanded: (id: string, value?: boolean) => void
  isVisible: (id: string) => boolean
  ancestors: (id: string) => Page[]
}

const StoreContext = createContext<Store | null>(null)

export const useStore = (): Store => {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside <StoreProvider>')
  return ctx
}

const load = (): WorkspaceState => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as WorkspaceState
      if (parsed && parsed.version === 1 && parsed.pages) return parsed
    }
  } catch {
    // ignore corrupt storage and start fresh
  }
  return createSeed()
}

const readHash = (): string | null => {
  const m = window.location.hash.match(/^#\/?p\/([\w-]+)/)
  return m ? m[1] : null
}

/** Removes a page id from wherever it is currently listed. */
const detach = (s: WorkspaceState, id: string): WorkspaceState => {
  const page = s.pages[id]
  if (!page) return s
  if (page.parentId && s.pages[page.parentId]) {
    const parent = s.pages[page.parentId]
    return {
      ...s,
      pages: {
        ...s.pages,
        [parent.id]: { ...parent, children: parent.children.filter((c) => c !== id) },
      },
    }
  }
  return { ...s, rootIds: s.rootIds.filter((r) => r !== id) }
}

const descendants = (s: WorkspaceState, id: string): string[] => {
  const out: string[] = []
  const walk = (pid: string) => {
    const p = s.pages[pid]
    if (!p) return
    for (const c of p.children) {
      out.push(c)
      walk(c)
    }
  }
  walk(id)
  return out
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setStateRaw] = useState<WorkspaceState | null>(null)
  const stateRef = useRef<WorkspaceState | null>(null)

  useEffect(() => {
    const initial = load()
    const fromHash = readHash()
    if (fromHash && (initial.pages[fromHash] || fromHash === HOME)) initial.currentId = fromHash
    if (!initial.currentId || (!initial.pages[initial.currentId] && initial.currentId !== HOME)) {
      initial.currentId = initial.rootIds.find((id) => !initial.pages[id]?.trashed) ?? null
    }
    stateRef.current = initial
    setStateRaw(initial)
  }, [])

  // Persist (debounced).
  useEffect(() => {
    if (!state) return
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
      } catch {
        // storage full or unavailable
      }
    }, 250)
    return () => window.clearTimeout(t)
  }, [state])

  // Theme on <html>.
  useEffect(() => {
    if (state) document.documentElement.dataset.theme = state.theme
  }, [state?.theme]) // eslint-disable-line react-hooks/exhaustive-deps

  // Keep URL hash in sync and react to back/forward.
  useEffect(() => {
    if (!state?.currentId) return
    const want = `#/p/${state.currentId}`
    if (window.location.hash !== want) window.history.pushState(null, '', want)
  }, [state?.currentId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onPop = () => {
      const id = readHash()
      if (id) setStateRaw((s) => (s && (s.pages[id] || id === HOME) ? { ...s, currentId: id } : s))
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const setState = useCallback((fn: Updater) => {
    setStateRaw((s) => {
      if (!s) return s
      const next = fn(s)
      stateRef.current = next
      return next
    })
  }, [])

  const store = useMemo<Store | null>(() => {
    if (!state) return null

    const touch = (p: Page, patch: Partial<Page>): Page => ({ ...p, ...patch, updatedAt: Date.now() })

    const createPage: Store['createPage'] = (parentId, partial = {}, opts = {}) => {
      const page = newPage({ parentId, ...partial })
      setState((s) => {
        const pages = { ...s.pages, [page.id]: page }
        let rootIds = s.rootIds
        if (parentId && pages[parentId]) {
          const parent = pages[parentId]
          const patch: Partial<Page> = { children: [...parent.children, page.id] }
          if (opts.link && parent.kind === 'page') {
            patch.blocks = [...parent.blocks, newBlock({ type: 'page', pageId: page.id })]
          }
          pages[parentId] = touch(parent, patch)
        } else {
          rootIds = [...rootIds, page.id]
        }
        const expanded = parentId ? { ...s.expanded, [parentId]: true } : s.expanded
        return { ...s, pages, rootIds, expanded }
      })
      return page.id
    }

    const updatePage: Store['updatePage'] = (id, patch) =>
      setState((s) => {
        const p = s.pages[id]
        if (!p) return s
        const resolved = typeof patch === 'function' ? patch(p) : patch
        return { ...s, pages: { ...s.pages, [id]: touch(p, resolved) } }
      })

    const setBlocks: Store['setBlocks'] = (pageId, blocks) => updatePage(pageId, { blocks })

    const firstVisible = (s: WorkspaceState, exclude: string) =>
      s.rootIds.find((r) => r !== exclude && !s.pages[r]?.trashed) ?? null

    const trashPage: Store['trashPage'] = (id) =>
      setState((s) => {
        const p = s.pages[id]
        if (!p) return s
        const pages = { ...s.pages, [id]: { ...p, trashed: true, favorite: false } }
        let currentId = s.currentId
        const affected = new Set([id, ...descendants(s, id)])
        if (currentId && affected.has(currentId)) {
          currentId = p.parentId && !s.pages[p.parentId]?.trashed ? p.parentId : firstVisible(s, id)
        }
        return { ...s, pages, currentId }
      })

    const restorePage: Store['restorePage'] = (id) =>
      setState((s) => {
        const p = s.pages[id]
        if (!p) return s
        let next: WorkspaceState = { ...s, pages: { ...s.pages, [id]: { ...p, trashed: false } } }
        // If the parent no longer exists (or is trashed), move it to the root.
        if (p.parentId && (!s.pages[p.parentId] || s.pages[p.parentId].trashed)) {
          next = detach(next, id)
          next = {
            ...next,
            rootIds: [...next.rootIds, id],
            pages: { ...next.pages, [id]: { ...next.pages[id], parentId: null } },
          }
        }
        return next
      })

    const deletePage: Store['deletePage'] = (id) =>
      setState((s) => {
        const p = s.pages[id]
        if (!p) return s
        let next = detach(s, id)
        const pages = { ...next.pages }
        for (const d of [id, ...descendants(s, id)]) delete pages[d]
        // Remove links to the deleted page from its parent's content.
        if (p.parentId && pages[p.parentId]) {
          const parent = pages[p.parentId]
          pages[p.parentId] = {
            ...parent,
            blocks: parent.blocks.filter((b) => !(b.type === 'page' && b.pageId === id)),
          }
        }
        next = { ...next, pages }
        if (next.currentId && !pages[next.currentId]) next.currentId = firstVisible(next, id)
        return next
      })

    const duplicatePage: Store['duplicatePage'] = (id) => {
      const s = stateRef.current
      if (!s?.pages[id]) return null
      const idMap = new Map<string, string>()
      for (const d of [id, ...descendants(s, id)]) idMap.set(d, uid())
      const clones: Record<string, Page> = {}
      const now = Date.now()
      for (const [oldId, nid] of idMap) {
        const o = s.pages[oldId]
        clones[nid] = {
          ...o,
          id: nid,
          title: oldId === id ? `${o.title || 'Sin título'} (copia)` : o.title,
          parentId: oldId === id ? o.parentId : idMap.get(o.parentId!) ?? null,
          children: o.children.map((c) => idMap.get(c)!).filter(Boolean),
          blocks: o.blocks.map((b) => ({
            ...b,
            id: uid(),
            pageId: b.pageId ? idMap.get(b.pageId) ?? b.pageId : undefined,
          })),
          favorite: false,
          createdAt: now,
          updatedAt: now,
        }
      }
      const newId = idMap.get(id)!
      setState((st) => {
        const pages = { ...st.pages, ...clones }
        const orig = st.pages[id]
        let rootIds = st.rootIds
        if (orig.parentId && pages[orig.parentId]) {
          const parent = pages[orig.parentId]
          const children = [...parent.children]
          children.splice(children.indexOf(id) + 1, 0, newId)
          const blocks = [...parent.blocks]
          const linkIdx = blocks.findIndex((b) => b.type === 'page' && b.pageId === id)
          if (linkIdx >= 0) blocks.splice(linkIdx + 1, 0, newBlock({ type: 'page', pageId: newId }))
          pages[orig.parentId] = { ...parent, children, blocks }
        } else {
          rootIds = [...rootIds]
          rootIds.splice(rootIds.indexOf(id) + 1, 0, newId)
        }
        return { ...st, pages, rootIds }
      })
      return newId
    }

    const movePage: Store['movePage'] = (id, newParentId, index) =>
      setState((s) => {
        if (id === newParentId) return s
        if (newParentId && descendants(s, id).includes(newParentId)) return s
        const old = s.pages[id]
        if (!old) return s
        let next = detach(s, id)
        const pages = { ...next.pages }
        // Drop the inline link from the old parent if the parent changes.
        if (old.parentId && old.parentId !== newParentId && pages[old.parentId]) {
          const op = pages[old.parentId]
          pages[old.parentId] = {
            ...op,
            blocks: op.blocks.filter((b) => !(b.type === 'page' && b.pageId === id)),
          }
        }
        pages[id] = { ...pages[id], parentId: newParentId }
        if (newParentId) {
          const np = pages[newParentId]
          const children = [...np.children]
          children.splice(index ?? children.length, 0, id)
          const hasLink = np.blocks.some((b) => b.type === 'page' && b.pageId === id)
          pages[newParentId] = {
            ...np,
            children,
            blocks:
              hasLink || np.kind === 'database'
                ? np.blocks
                : [...np.blocks, newBlock({ type: 'page', pageId: id })],
          }
          next = { ...next, pages, expanded: { ...next.expanded, [newParentId]: true } }
        } else {
          const rootIds = [...next.rootIds]
          rootIds.splice(index ?? rootIds.length, 0, id)
          next = { ...next, pages, rootIds }
        }
        return next
      })

    const navigate: Store['navigate'] = (id) =>
      setState((s) => {
        if (!id) return { ...s, currentId: null }
        // Expand the path so the page is visible in the sidebar.
        const expanded = { ...s.expanded }
        let p = s.pages[id]?.parentId
        while (p) {
          expanded[p] = true
          p = s.pages[p]?.parentId ?? null
        }
        return { ...s, currentId: id, expanded }
      })

    const toggleExpanded: Store['toggleExpanded'] = (id, value) =>
      setState((s) => ({ ...s, expanded: { ...s.expanded, [id]: value ?? !s.expanded[id] } }))

    const isVisible: Store['isVisible'] = (id) => {
      let p: Page | undefined = state.pages[id]
      while (p) {
        if (p.trashed) return false
        p = p.parentId ? state.pages[p.parentId] : undefined
      }
      return !!state.pages[id]
    }

    const ancestors: Store['ancestors'] = (id) => {
      const out: Page[] = []
      let p = state.pages[id]
      while (p) {
        out.unshift(p)
        p = p.parentId ? state.pages[p.parentId] : (undefined as unknown as Page)
      }
      return out
    }

    return {
      state,
      getState: () => stateRef.current ?? state,
      setState,
      createPage,
      updatePage,
      setBlocks,
      trashPage,
      restorePage,
      deletePage,
      duplicatePage,
      movePage,
      navigate,
      toggleExpanded,
      isVisible,
      ancestors,
    }
  }, [state, setState])

  if (!store) return <div className="ws-loading" />
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}
