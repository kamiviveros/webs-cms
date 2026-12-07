'use client'

import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import {
  caretLine,
  cleanHtml,
  escapeHtml,
  getCaretOffset,
  getSelectionOffsets,
  htmlToText,
  rangeFromOffsets,
  setCaret,
  splitAtCaret,
} from '../caret'
import { BLOCK_TYPES, type BlockTypeInfo, COLORS, normalize, TEXT_TYPES } from '../constants'
import { emptyMeeting } from '../meeting'
import { newBlock, useStore } from '../store'
import type { Block, BlockColor, BlockType, Page } from '../types'
import { Editable } from './Editable'
import { MeetingBlock } from './MeetingBlock'
import { EmojiPicker } from './Pickers'
import { type Anchor, anchorOf, MenuItem, Popover } from './Popover'

const LIST_TYPES = new Set<BlockType>(['bullet', 'numbered', 'todo', 'toggle'])

const PLACEHOLDERS: Partial<Record<BlockType, string>> = {
  text: "Escribe '/' para ver comandos…",
  h1: 'Encabezado 1',
  h2: 'Encabezado 2',
  h3: 'Encabezado 3',
  bullet: 'Lista',
  numbered: 'Lista',
  todo: 'Tarea',
  toggle: 'Desplegable',
  quote: 'Cita vacía',
  callout: 'Escribe algo…',
  code: 'Código',
}

const SHORTCUTS: [RegExp, BlockType][] = [
  [/^#\s/, 'h1'],
  [/^##\s/, 'h2'],
  [/^###\s/, 'h3'],
  [/^[-*+]\s/, 'bullet'],
  [/^1[.)]\s/, 'numbered'],
  [/^\[ ?\]\s?/, 'todo'],
  [/^>\s/, 'toggle'],
  [/^"\s/, 'quote'],
  [/^```/, 'code'],
  [/^---$/, 'divider'],
]

interface SlashState {
  blockId: string
  offset: number
  query: string
  index: number
  anchor: Anchor
}

interface DropState {
  id: string
  pos: 'before' | 'after'
}

export interface EditorHandle {
  focusFirst: () => void
}

export function filterBlockTypes(query: string): BlockTypeInfo[] {
  const q = normalize(query.trim())
  if (!q) return BLOCK_TYPES
  return BLOCK_TYPES.filter(
    (t) => normalize(t.label).includes(q) || t.keywords.some((k) => k.startsWith(q)),
  )
}

/** A block plus every following block that is nested deeper than it. */
const groupEnd = (blocks: Block[], index: number): number => {
  const base = blocks[index].indent
  let end = index + 1
  while (end < blocks.length && blocks[end].indent > base) end++
  return end
}

export function Editor({
  page,
  handleRef,
}: {
  page: Page
  handleRef?: React.MutableRefObject<EditorHandle | null>
}) {
  const store = useStore()
  const blocksRef = useRef(page.blocks)
  blocksRef.current = page.blocks
  const els = useRef(new Map<string, HTMLDivElement>())
  const focusReq = useRef<{ id: string; at: number | 'start' | 'end' } | null>(null)
  const [slash, setSlash] = useState<SlashState | null>(null)
  const slashRef = useRef(slash)
  slashRef.current = slash
  const [drop, setDrop] = useState<DropState | null>(null)
  const dragId = useRef<string | null>(null)
  const [menu, setMenu] = useState<{ id: string; anchor: Anchor } | null>(null)
  const [emojiFor, setEmojiFor] = useState<{ id: string; anchor: Anchor } | null>(null)
  const [toolbar, setToolbar] = useState<{ left: number; top: number } | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const commit = useCallback(
    (next: Block[]) => {
      blocksRef.current = next
      store.setBlocks(page.id, next)
    },
    [store, page.id],
  )

  const focus = (id: string, at: number | 'start' | 'end' = 'end') => {
    // Apply now (if the element exists) and again after the next render, since
    // changing a block's type re-mounts its editable element.
    const req = { id, at }
    focusReq.current = req
    const el = els.current.get(id)
    if (el) setCaret(el, at)
    requestAnimationFrame(() => {
      if (focusReq.current === req) focusReq.current = null
    })
  }

  useLayoutEffect(() => {
    const req = focusReq.current
    if (!req) return
    const el = els.current.get(req.id)
    if (el) {
      // Only (re)apply when the target isn't already focused, e.g. it re-mounted.
      if (document.activeElement !== el) setCaret(el, req.at)
      focusReq.current = null
    }
  })

  // Visibility (collapsed toggles) and list numbering.
  const { visible, numbers, hasChildren } = useMemo(() => {
    const visible: Block[] = []
    const numbers: Record<string, number> = {}
    const hasChildren: Record<string, boolean> = {}
    let hideAbove: number | null = null
    const counters: number[] = []
    const lastType: (BlockType | undefined)[] = []
    page.blocks.forEach((b, i) => {
      const next = page.blocks[i + 1]
      hasChildren[b.id] = !!next && next.indent > b.indent
      if (hideAbove !== null) {
        if (b.indent > hideAbove) return
        hideAbove = null
      }
      visible.push(b)
      if (b.type === 'toggle' && !b.open) hideAbove = b.indent
      counters.length = b.indent + 1
      lastType.length = b.indent + 1
      if (b.type === 'numbered') {
        counters[b.indent] = lastType[b.indent] === 'numbered' ? (counters[b.indent] ?? 0) + 1 : 1
        numbers[b.id] = counters[b.indent]
      }
      lastType[b.indent] = b.type
    })
    return { visible, numbers, hasChildren }
  }, [page.blocks])

  const visibleRef = useRef(visible)
  visibleRef.current = visible

  const editableNeighbor = (id: string, dir: -1 | 1): Block | undefined => {
    const list = visibleRef.current
    let i = list.findIndex((b) => b.id === id) + dir
    while (i >= 0 && i < list.length) {
      if (TEXT_TYPES.has(list[i].type)) return list[i]
      i += dir
    }
    return undefined
  }

  const updateBlock = (id: string, patch: Partial<Block>) => {
    commit(blocksRef.current.map((b) => (b.id === id ? { ...b, ...patch } : b)))
  }

  const insertAfter = (afterId: string | null, block: Block, at: number | 'start' | 'end' = 'start') => {
    const list = [...blocksRef.current]
    const idx = afterId ? list.findIndex((b) => b.id === afterId) : list.length - 1
    list.splice(idx + 1, 0, block)
    commit(list)
    focus(block.id, at)
    return block
  }

  const removeBlock = (id: string) => commit(blocksRef.current.filter((b) => b.id !== id))

  /** Deleting a link to a sub-page moves the sub-page to the trash; links elsewhere are just removed. */
  const trashLinkedChild = (b: Block) => {
    if (b.type === 'page' && b.pageId && store.state.pages[b.pageId]?.parentId === page.id) store.trashPage(b.pageId)
  }

  const convertBlock = (id: string, type: BlockType | 'database') => {
    const list = blocksRef.current
    const idx = list.findIndex((b) => b.id === id)
    if (idx < 0) return
    const block = list[idx]
    if (type === 'page' || type === 'database') {
      const title = htmlToText(block.html).trim()
      const childId = store.createPage(
        page.id,
        type === 'database'
          ? {
              kind: 'database',
              title,
              icon: '▦',
              blocks: [],
              view: 'table',
              schema: [
                {
                  id: 'status',
                  name: 'Estado',
                  type: 'select',
                  options: [
                    { id: 'todo', name: 'Sin empezar', color: 'gray' },
                    { id: 'doing', name: 'En curso', color: 'blue' },
                    { id: 'done', name: 'Hecho', color: 'green' },
                  ],
                },
                { id: 'date', name: 'Fecha', type: 'date' },
              ],
            }
          : { title },
      )
      commit(list.map((b) => (b.id === id ? { ...b, type: 'page', html: '', pageId: childId } : b)))
      store.navigate(childId)
      return
    }
    if (type === 'divider' || type === 'meeting') {
      const next = [...list]
      next[idx] =
        type === 'meeting'
          ? { ...block, type: 'meeting', html: '', meeting: emptyMeeting(htmlToText(block.html).trim() || page.title) }
          : { ...block, type: 'divider', html: '' }
      const after = next[idx + 1]
      if (after && after.type === 'text' && !after.html) {
        commit(next)
        focus(after.id, 'start')
      } else {
        const nb = newBlock({ indent: block.indent })
        next.splice(idx + 1, 0, nb)
        commit(next)
        focus(nb.id, 'start')
      }
      return
    }
    const patch: Partial<Block> = { type }
    if (type === 'todo') patch.checked = false
    if (type === 'toggle') patch.open = true
    if (type === 'callout') {
      patch.icon = block.icon ?? '💡'
      patch.color = block.color && block.color !== 'default' ? block.color : 'gray'
    }
    if (block.type === 'callout' && type !== 'callout') patch.color = 'default'
    if (type === 'code') patch.html = escapeHtml(htmlToText(block.html))
    updateBlock(id, patch)
    focus(id, 'end')
  }

  // ---------- Slash menu ----------
  const slashItems = useMemo(() => (slash ? filterBlockTypes(slash.query) : []), [slash])

  const applySlash = (item: BlockTypeInfo) => {
    const s = slashRef.current
    if (!s) return
    setSlash(null)
    const el = els.current.get(s.blockId)
    const block = blocksRef.current.find((b) => b.id === s.blockId)
    if (!el || !block) return
    const end = s.offset + 1 + s.query.length
    const r = rangeFromOffsets(el, s.offset, end)
    r.deleteContents()
    const html = cleanHtml(el.innerHTML)
    el.innerHTML = html
    if (!htmlToText(html).trim()) {
      commit(blocksRef.current.map((b) => (b.id === block.id ? { ...b, html } : b)))
      convertBlock(block.id, item.type)
    } else {
      commit(blocksRef.current.map((b) => (b.id === block.id ? { ...b, html } : b)))
      const nb = newBlock({ indent: block.indent })
      insertAfter(block.id, nb)
      convertBlock(nb.id, item.type)
    }
  }

  const openSlashFor = (blockId: string, offset: number) => {
    const sel = window.getSelection()
    let anchor: Anchor
    const r = sel && sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null
    if (r && (r.left || r.top)) anchor = { left: r.left, top: r.top, bottom: r.bottom }
    else anchor = anchorOf(els.current.get(blockId))
    setSlash({ blockId, offset, query: '', index: 0, anchor })
  }

  // ---------- Input ----------
  const onInput = (block: Block, el: HTMLDivElement, e: React.FormEvent<HTMLDivElement>) => {
    const native = e.nativeEvent as InputEvent
    const text = el.textContent ?? ''
    const caret = getCaretOffset(el)

    // Markdown shortcuts at the start of a plain text block.
    if (block.type === 'text' && native.inputType?.startsWith('insert')) {
      for (const [re, type] of SHORTCUTS) {
        const m = text.match(re)
        if (m && caret === m[0].length) {
          rangeFromOffsets(el, 0, m[0].length).deleteContents()
          const html = cleanHtml(el.innerHTML)
          el.innerHTML = html
          commit(blocksRef.current.map((b) => (b.id === block.id ? { ...b, html } : b)))
          setSlash(null)
          convertBlock(block.id, type)
          return
        }
      }
    }

    updateBlock(block.id, { html: el.innerHTML })

    const s = slashRef.current
    if (native.data === '/' && block.type !== 'code') {
      openSlashFor(block.id, caret - 1)
    } else if (s && s.blockId === block.id) {
      if (caret <= s.offset || text[s.offset] !== '/') {
        setSlash(null)
      } else {
        const query = text.slice(s.offset + 1, caret)
        if (query.length > 24 || (/\s\s/.test(query) && !filterBlockTypes(query).length)) setSlash(null)
        else setSlash({ ...s, query, index: 0 })
      }
    }
  }

  // ---------- Keyboard ----------
  const onKeyDown = (block: Block, e: React.KeyboardEvent<HTMLDivElement>) => {
    const el = e.currentTarget
    const mod = e.metaKey || e.ctrlKey
    if (e.nativeEvent.isComposing) return

    const s = slashRef.current
    if (s && s.blockId === block.id) {
      const items = filterBlockTypes(s.query)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        if (!items.length) return
        const d = e.key === 'ArrowDown' ? 1 : -1
        setSlash({ ...s, index: (s.index + d + items.length) % items.length })
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        if (items.length) {
          e.preventDefault()
          applySlash(items[Math.min(s.index, items.length - 1)])
          return
        }
        setSlash(null)
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setSlash(null)
        return
      }
    }

    const sel = getSelectionOffsets(el)
    const collapsed = sel ? sel.start === sel.end : true
    const caret = sel?.start ?? 0
    const textLen = (el.textContent ?? '').length

    // Move block up / down.
    if (mod && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      const list = [...blocksRef.current]
      const i = list.findIndex((b) => b.id === block.id)
      const j = e.key === 'ArrowUp' ? i - 1 : i + 1
      if (j < 0 || j >= list.length) return
      ;[list[i], list[j]] = [list[j], list[i]]
      commit(list)
      focus(block.id, caret)
      return
    }

    if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault()
      insertAfter(block.id, { ...block, id: newBlock().id }, 'end')
      return
    }

    if (e.key === 'Enter') {
      if (block.type === 'code') {
        e.preventDefault()
        if (mod) {
          insertAfter(block.id, newBlock({ indent: block.indent }))
        } else {
          // Insert a literal newline. At the very end a second one is needed so
          // the new (empty) line is rendered in pre-wrap mode.
          const selection = window.getSelection()
          if (!selection || !selection.rangeCount) return
          const range = selection.getRangeAt(0)
          range.deleteContents()
          const atEnd = caret === textLen && !(el.textContent ?? '').endsWith('\n')
          const nl = document.createTextNode(atEnd ? '\n\n' : '\n')
          range.insertNode(nl)
          el.normalize()
          updateBlock(block.id, { html: el.innerHTML })
          setCaret(el, caret + 1)
        }
        return
      }
      if (e.shiftKey) return // soft line break
      e.preventDefault()
      const text = (el.textContent ?? '').trim()
      if (LIST_TYPES.has(block.type) && !text) {
        if (block.indent > 0) updateBlock(block.id, { indent: block.indent - 1 })
        else updateBlock(block.id, { type: 'text' })
        focus(block.id, 'start')
        return
      }
      const { before, after } = splitAtCaret(el)
      const isToggleOpen = block.type === 'toggle' && block.open
      const nextType: BlockType = LIST_TYPES.has(block.type) && block.type !== 'toggle' ? block.type : 'text'
      if (!htmlToText(before) && htmlToText(after)) {
        // Caret at the start: push an empty block above.
        el.innerHTML = after
        const list = [...blocksRef.current]
        const idx = list.findIndex((b) => b.id === block.id)
        list.splice(idx, 0, newBlock({ type: nextType === block.type ? nextType : 'text', indent: block.indent }))
        commit(list.map((b) => (b.id === block.id ? { ...b, html: after } : b)))
        focus(block.id, 'start')
        return
      }
      el.innerHTML = before
      const list = blocksRef.current.map((b) => (b.id === block.id ? { ...b, html: before } : b))
      blocksRef.current = list
      const nb = newBlock({
        type: nextType,
        html: after,
        indent: isToggleOpen ? block.indent + 1 : block.indent,
        checked: nextType === 'todo' ? false : undefined,
      })
      // An open toggle's new child goes right below it; otherwise after the block's nested group.
      const idx = list.findIndex((b) => b.id === block.id)
      const insertAt = isToggleOpen ? idx + 1 : block.type === 'toggle' ? groupEnd(list, idx) : idx + 1
      const next = [...list]
      next.splice(insertAt, 0, nb)
      commit(next)
      focus(nb.id, 'start')
      return
    }

    if (e.key === 'Backspace' && collapsed && caret === 0) {
      e.preventDefault()
      if (block.type !== 'text') {
        updateBlock(block.id, { type: 'text' })
        focus(block.id, 'start')
        return
      }
      if (block.indent > 0) {
        updateBlock(block.id, { indent: block.indent - 1 })
        focus(block.id, 'start')
        return
      }
      const list = visibleRef.current
      const vi = list.findIndex((b) => b.id === block.id)
      const prev = list[vi - 1]
      if (!prev) {
        if (!textLen && blocksRef.current.length > 1) {
          const nxt = editableNeighbor(block.id, 1)
          removeBlock(block.id)
          if (nxt) focus(nxt.id, 'start')
        }
        return
      }
      if (!TEXT_TYPES.has(prev.type)) {
        // Never wipe a meeting (transcript) with a stray Backspace.
        if (prev.type === 'meeting') {
          if (!textLen) {
            removeBlock(block.id)
          }
          return
        }
        trashLinkedChild(prev)
        removeBlock(prev.id)
        focus(block.id, 'start')
        return
      }
      const prevEl = els.current.get(prev.id)
      const prevLen = prevEl ? (prevEl.textContent ?? '').length : htmlToText(prev.html).length
      const merged = cleanHtml(prev.html + el.innerHTML)
      commit(
        blocksRef.current
          .filter((b) => b.id !== block.id)
          .map((b) => (b.id === prev.id ? { ...b, html: merged } : b)),
      )
      focus(prev.id, prevLen)
      return
    }

    if (e.key === 'Delete' && collapsed && caret === textLen) {
      const nxt = visibleRef.current[visibleRef.current.findIndex((b) => b.id === block.id) + 1]
      if (nxt && TEXT_TYPES.has(nxt.type)) {
        e.preventDefault()
        const merged = cleanHtml(el.innerHTML + nxt.html)
        commit(
          blocksRef.current
            .filter((b) => b.id !== nxt.id)
            .map((b) => (b.id === block.id ? { ...b, html: merged } : b)),
        )
        focus(block.id, caret)
      }
      return
    }

    if (e.key === 'Tab') {
      e.preventDefault()
      const list = blocksRef.current
      const idx = list.findIndex((b) => b.id === block.id)
      const end = groupEnd(list, idx)
      if (e.shiftKey) {
        if (block.indent === 0) return
        commit(list.map((b, i) => (i >= idx && i < end ? { ...b, indent: b.indent - 1 } : b)))
      } else {
        const prev = list[idx - 1]
        if (!prev || block.indent > prev.indent) return
        commit(list.map((b, i) => (i >= idx && i < end ? { ...b, indent: b.indent + 1 } : b)))
      }
      focus(block.id, caret)
      return
    }

    if (e.key === 'ArrowUp' && !e.shiftKey && caretLine(el).first) {
      const prev = editableNeighbor(block.id, -1)
      if (prev) {
        e.preventDefault()
        focus(prev.id, 'end')
      }
      return
    }
    if (e.key === 'ArrowDown' && !e.shiftKey && caretLine(el).last) {
      const nxt = editableNeighbor(block.id, 1)
      if (nxt) {
        e.preventDefault()
        focus(nxt.id, 'start')
      }
      return
    }
    if (e.key === 'ArrowLeft' && !e.shiftKey && collapsed && caret === 0) {
      const prev = editableNeighbor(block.id, -1)
      if (prev) {
        e.preventDefault()
        focus(prev.id, 'end')
      }
      return
    }
    if (e.key === 'ArrowRight' && !e.shiftKey && collapsed && caret === textLen) {
      const nxt = editableNeighbor(block.id, 1)
      if (nxt) {
        e.preventDefault()
        focus(nxt.id, 'start')
      }
    }
  }

  const onPaste = (block: Block, e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault()
    const text = e.clipboardData.getData('text/plain')
    if (!text) return
    const el = e.currentTarget
    if (block.type === 'code') {
      document.execCommand('insertText', false, text)
      return
    }
    const lines = text.replace(/\r\n?/g, '\n').split('\n')
    if (lines.length === 1) {
      document.execCommand('insertText', false, text)
      return
    }
    document.execCommand('insertText', false, lines[0])
    const { before, after } = splitAtCaret(el)
    el.innerHTML = before
    const created: Block[] = lines.slice(1).map((line) => {
      let type: BlockType = 'text'
      let content = line
      for (const [re, t] of SHORTCUTS) {
        const m = line.match(re)
        if (m && t !== 'divider' && t !== 'code' && t !== 'toggle') {
          type = t
          content = line.slice(m[0].length)
          break
        }
      }
      if (/^---+$/.test(line.trim())) return newBlock({ type: 'divider', indent: block.indent })
      return newBlock({ type, html: escapeHtml(content), indent: block.indent, checked: type === 'todo' ? false : undefined })
    })
    const last = created[created.length - 1]
    const lastLen = htmlToText(last.html).length
    if (last.type !== 'divider') last.html += after
    else created.push(newBlock({ html: after, indent: block.indent }))
    const list = blocksRef.current.map((b) => (b.id === block.id ? { ...b, html: before } : b))
    const idx = list.findIndex((b) => b.id === block.id)
    list.splice(idx + 1, 0, ...created)
    commit(list)
    const focusBlock = created[created.length - 1]
    focus(focusBlock.id, focusBlock === last ? lastLen : 'start')
  }

  // ---------- Inline toolbar ----------
  useEffect(() => {
    const onSel = () => {
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setToolbar(null)
        return
      }
      const range = sel.getRangeAt(0)
      const host = (range.commonAncestorContainer as HTMLElement).nodeType === 1
        ? (range.commonAncestorContainer as HTMLElement)
        : range.commonAncestorContainer.parentElement
      const editable = host?.closest('.ws-block .ws-editable')
      if (!editable || !containerRef.current?.contains(editable) || editable.closest('.ws-code')) {
        setToolbar(null)
        return
      }
      const r = range.getBoundingClientRect()
      setToolbar({ left: r.left + r.width / 2, top: r.top })
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [])

  // ---------- Drag & drop ----------
  const onDragStart = (id: string, e: React.DragEvent) => {
    dragId.current = id
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
    const row = (e.currentTarget as HTMLElement).closest('.ws-block')
    if (row) e.dataTransfer.setDragImage(row, 0, 0)
  }

  const onDragOver = (id: string, e: React.DragEvent) => {
    if (!dragId.current) return
    e.preventDefault()
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const pos = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
    if (drop?.id !== id || drop.pos !== pos) setDrop({ id, pos })
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const from = dragId.current
    const target = drop
    dragId.current = null
    setDrop(null)
    if (!from || !target || from === target.id) return
    const list = [...blocksRef.current]
    const fi = list.findIndex((b) => b.id === from)
    const fe = groupEnd(list, fi)
    const group = list.slice(fi, fe)
    if (group.some((b) => b.id === target.id)) return
    list.splice(fi, fe - fi)
    let ti = list.findIndex((b) => b.id === target.id)
    const targetBlock = list[ti]
    if (target.pos === 'after') ti = targetBlock.type === 'toggle' && !targetBlock.open ? groupEnd(list, ti) : ti + 1
    const delta = targetBlock.indent - group[0].indent
    list.splice(ti, 0, ...group.map((b) => ({ ...b, indent: Math.max(0, b.indent + delta) })))
    commit(list)
  }

  // ---------- Stable callbacks for memoised rows ----------
  const handlers = {
    onInput,
    onKeyDown,
    onPaste,
    updateBlock,
    onDragStart,
    onDragOver,
    onDrop,
    openMenu: (id: string, anchor: Anchor) => setMenu({ id, anchor }),
    openEmoji: (id: string, anchor: Anchor) => setEmojiFor({ id, anchor }),
    addBelow: (id: string) => {
      const block = blocksRef.current.find((b) => b.id === id)
      const nb = newBlock({ html: '/', indent: block?.indent ?? 0 })
      insertAfter(id, nb, 'end')
      requestAnimationFrame(() => openSlashFor(nb.id, 0))
    },
    addChild: (id: string) => {
      const block = blocksRef.current.find((b) => b.id === id)
      if (block) insertAfter(id, newBlock({ indent: block.indent + 1 }))
    },
    navigate: (pid: string) => store.navigate(pid),
    insertBlocksAfter: (id: string, blocks: Block[]) => {
      const list = [...blocksRef.current]
      const idx = list.findIndex((b) => b.id === id)
      list.splice(idx + 1, 0, ...blocks)
      commit(list)
    },
  }
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers
  const api = useMemo(
    () =>
      new Proxy({} as typeof handlers, {
        get: (_t, key: string) =>
          (...args: unknown[]) =>
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (handlersRef.current as any)[key](...args),
      }),
    [],
  )

  const register = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) els.current.set(id, el)
    else els.current.delete(id)
  }, [])

  const clickBelow = () => {
    const list = blocksRef.current
    const last = list[list.length - 1]
    if (last && last.type === 'text' && !htmlToText(last.html) && last.indent === 0) focus(last.id, 'end')
    else insertAfter(last?.id ?? null, newBlock())
  }

  if (handleRef) {
    handleRef.current = {
      focusFirst: () => {
        const first = visibleRef.current.find((b) => TEXT_TYPES.has(b.type))
        if (first) focus(first.id, 'start')
        else {
          const nb = newBlock()
          commit([nb, ...blocksRef.current])
          focus(nb.id, 'start')
        }
      },
    }
  }

  const menuBlock = menu ? page.blocks.find((b) => b.id === menu.id) : null

  return (
    <div className="ws-editor" ref={containerRef} onDragEnd={() => { dragId.current = null; setDrop(null) }}>
      {visible.map((b) => (
        <BlockRow
          key={b.id}
          block={b}
          number={numbers[b.id]}
          hasChildren={hasChildren[b.id]}
          childPage={b.pageId ? store.state.pages[b.pageId] : undefined}
          drop={drop?.id === b.id ? drop.pos : null}
          pageId={page.id}
          api={api}
          register={register}
        />
      ))}
      <div className="ws-click-below" onClick={clickBelow} />

      {slash && (
        <Popover anchor={slash.anchor} onClose={() => setSlash(null)} className="ws-slash">
          {slashItems.length ? (
            <>
              <div className="ws-menu-section">Bloques básicos</div>
              {slashItems.map((it, i) => (
                <button
                  type="button"
                  key={it.type}
                  className={`ws-slash-item ${i === slash.index ? 'active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setSlash({ ...slash, index: i })}
                  onClick={() => applySlash(it)}
                  ref={(el) => {
                    if (el && i === slash.index) el.scrollIntoView({ block: 'nearest' })
                  }}
                >
                  <span className="ws-slash-icon">{it.icon}</span>
                  <span className="ws-slash-text">
                    <span className="ws-slash-label">{it.label}</span>
                    <span className="ws-slash-desc">{it.description}</span>
                  </span>
                  {it.shortcut && <span className="ws-menu-hint">{it.shortcut}</span>}
                </button>
              ))}
            </>
          ) : (
            <div className="ws-menu-empty">Sin resultados</div>
          )}
        </Popover>
      )}

      {menu && menuBlock && (
        <BlockMenu
          block={menuBlock}
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          onDelete={() => {
            setMenu(null)
            const list = blocksRef.current
            const idx = list.findIndex((b) => b.id === menuBlock.id)
            if (menuBlock.type === 'meeting' && menuBlock.meeting?.transcript.length) {
              if (!window.confirm('¿Eliminar esta reunión con su transcripción y resumen?')) return
            }
            trashLinkedChild(menuBlock)
            const next = list.filter((b) => b.id !== menuBlock.id)
            commit(next.length ? next : [newBlock()])
            const neighbour = next[Math.max(0, idx - 1)]
            if (neighbour && TEXT_TYPES.has(neighbour.type)) focus(neighbour.id, 'end')
          }}
          onDuplicate={() => {
            setMenu(null)
            insertAfter(menuBlock.id, { ...menuBlock, id: newBlock().id }, 'end')
          }}
          onTurnInto={(t) => {
            setMenu(null)
            convertBlock(menuBlock.id, t)
          }}
          onColor={(c) => {
            setMenu(null)
            updateBlock(menuBlock.id, { color: c })
          }}
        />
      )}

      {emojiFor && (
        <EmojiPicker
          anchor={emojiFor.anchor}
          onClose={() => setEmojiFor(null)}
          onPick={(icon) => {
            updateBlock(emojiFor.id, { icon })
            setEmojiFor(null)
          }}
        />
      )}

      {toolbar && <InlineToolbar pos={toolbar} />}
    </div>
  )
}

// ---------------------------------------------------------------------------

type Api = {
  onInput: (b: Block, el: HTMLDivElement, e: React.FormEvent<HTMLDivElement>) => void
  onKeyDown: (b: Block, e: React.KeyboardEvent<HTMLDivElement>) => void
  onPaste: (b: Block, e: React.ClipboardEvent<HTMLDivElement>) => void
  updateBlock: (id: string, patch: Partial<Block>) => void
  onDragStart: (id: string, e: React.DragEvent) => void
  onDragOver: (id: string, e: React.DragEvent) => void
  onDrop: (e: React.DragEvent) => void
  openMenu: (id: string, anchor: Anchor) => void
  openEmoji: (id: string, anchor: Anchor) => void
  addBelow: (id: string) => void
  addChild: (id: string) => void
  navigate: (pageId: string) => void
  insertBlocksAfter: (id: string, blocks: Block[]) => void
}

const BlockRow = memo(function BlockRow({
  block,
  number,
  hasChildren,
  childPage,
  drop,
  pageId,
  api,
  register,
}: {
  block: Block
  pageId: string
  number?: number
  hasChildren: boolean
  childPage?: Page
  drop: 'before' | 'after' | null
  api: Api
  register: (id: string, el: HTMLDivElement | null) => void
}) {
  const reg = useCallback((el: HTMLDivElement | null) => register(block.id, el), [register, block.id])
  const color = block.color && block.color !== 'default' ? `ws-color-${block.color}` : ''

  const editable = (className = '') => (
    <Editable
      html={block.html}
      className={className}
      placeholder={PLACEHOLDERS[block.type]}
      alwaysPlaceholder={block.type !== 'text'}
      register={reg}
      spellCheck={block.type !== 'code'}
      onInput={(el, e) => api.onInput(block, el, e)}
      onKeyDown={(e) => api.onKeyDown(block, e)}
      onPaste={(e) => api.onPaste(block, e)}
    />
  )

  let body: React.ReactNode
  switch (block.type) {
    case 'h1':
    case 'h2':
    case 'h3':
      body = editable(`ws-${block.type}`)
      break
    case 'bullet':
      body = (
        <div className="ws-list">
          <span className="ws-bullet">{['•', '◦', '▪'][block.indent % 3]}</span>
          {editable()}
        </div>
      )
      break
    case 'numbered':
      body = (
        <div className="ws-list">
          <span className="ws-number">{formatNumber(number ?? 1, block.indent)}.</span>
          {editable()}
        </div>
      )
      break
    case 'todo':
      body = (
        <div className={`ws-list ws-todo ${block.checked ? 'checked' : ''}`}>
          <span className="ws-check-wrap">
            <input
              type="checkbox"
              checked={!!block.checked}
              onChange={(e) => api.updateBlock(block.id, { checked: e.target.checked })}
            />
          </span>
          {editable()}
        </div>
      )
      break
    case 'toggle':
      body = (
        <>
          <div className="ws-list">
            <button
              type="button"
              className={`ws-toggle-btn ${block.open ? 'open' : ''}`}
              onClick={() => api.updateBlock(block.id, { open: !block.open })}
              aria-label="Desplegar"
            >
              ▶
            </button>
            {editable()}
          </div>
          {block.open && !hasChildren && (
            <button type="button" className="ws-toggle-empty" onClick={() => api.addChild(block.id)}>
              Desplegable vacío. Haz clic para añadir un bloque.
            </button>
          )}
        </>
      )
      break
    case 'quote':
      body = <div className="ws-quote">{editable()}</div>
      break
    case 'callout':
      body = (
        <div className={`ws-callout ws-bg-${block.color ?? 'gray'}`}>
          <button
            type="button"
            className="ws-callout-icon"
            onClick={(e) => api.openEmoji(block.id, anchorOf(e.currentTarget))}
          >
            {block.icon ?? '💡'}
          </button>
          {editable()}
        </div>
      )
      break
    case 'code':
      body = (
        <div className="ws-code">
          <div className="ws-code-bar">
            <span>Código</span>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(htmlToText(block.html).replace(/​/g, ''))}
            >
              Copiar
            </button>
          </div>
          {editable('ws-code-text')}
        </div>
      )
      break
    case 'divider':
      body = <div className="ws-divider"><hr /></div>
      break
    case 'meeting':
      body = (
        <MeetingBlock
          block={block}
          pageId={pageId}
          onChange={(patch) => api.updateBlock(block.id, patch)}
          onInsertAfter={(blocks) => api.insertBlocksAfter(block.id, blocks)}
        />
      )
      break
    case 'page':
      body = (
        <button
          type="button"
          className={`ws-page-link ${childPage?.trashed ? 'trashed' : ''}`}
          onClick={() => childPage && api.navigate(childPage.id)}
        >
          <span className="ws-page-link-icon">{childPage?.icon ?? (childPage?.kind === 'database' ? '▦' : '📄')}</span>
          <span className="ws-page-link-title">
            {childPage ? childPage.title || 'Sin título' : 'Página eliminada'}
          </span>
        </button>
      )
      break
    default:
      body = editable()
  }

  return (
    <div
      className={`ws-block ws-block-${block.type} ${color} ${drop ? `drop-${drop}` : ''}`}
      style={{ paddingLeft: block.indent * 26 }}
      data-block-id={block.id}
      onDragOver={(e) => api.onDragOver(block.id, e)}
      onDrop={(e) => api.onDrop(e)}
    >
      <div className="ws-block-handles" style={{ left: block.indent * 26 - 48 }}>
        <button type="button" className="ws-handle" title="Añadir bloque debajo" onClick={() => api.addBelow(block.id)}>
          +
        </button>
        <button
          type="button"
          className="ws-handle ws-drag"
          title="Arrastra para mover · Clic para abrir el menú"
          draggable
          onDragStart={(e) => api.onDragStart(block.id, e)}
          onClick={(e) => api.openMenu(block.id, anchorOf(e.currentTarget))}
        >
          ⋮⋮
        </button>
      </div>
      {body}
    </div>
  )
})

function formatNumber(n: number, indent: number): string {
  const level = indent % 3
  if (level === 1) {
    let s = ''
    let x = n
    while (x > 0) {
      x--
      s = String.fromCharCode(97 + (x % 26)) + s
      x = Math.floor(x / 26)
    }
    return s
  }
  if (level === 2) {
    const romans: [number, string][] = [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
    let s = ''
    let x = n
    for (const [v, r] of romans) while (x >= v) { s += r; x -= v }
    return s
  }
  return String(n)
}

function BlockMenu({
  block,
  anchor,
  onClose,
  onDelete,
  onDuplicate,
  onTurnInto,
  onColor,
}: {
  block: Block
  anchor: Anchor
  onClose: () => void
  onDelete: () => void
  onDuplicate: () => void
  onTurnInto: (t: BlockType) => void
  onColor: (c: BlockColor) => void
}) {
  const [sub, setSub] = useState<'turn' | 'color' | null>(null)
  const canTurn = TEXT_TYPES.has(block.type)
  return (
    <Popover anchor={anchor} onClose={onClose} className="ws-block-menu">
      {sub === null && (
        <>
          <MenuItem icon="🗑" label="Eliminar" hint="Supr" onClick={onDelete} danger />
          <MenuItem icon="⧉" label="Duplicar" hint="Ctrl+D" onClick={onDuplicate} />
          {canTurn && <MenuItem icon="↻" label="Convertir en" hint="›" onClick={() => setSub('turn')} />}
          {canTurn && <MenuItem icon="🎨" label="Color" hint="›" onClick={() => setSub('color')} />}
        </>
      )}
      {sub === 'turn' && (
        <>
          <div className="ws-menu-section">Convertir en</div>
          {BLOCK_TYPES.filter((t) => TEXT_TYPES.has(t.type as BlockType)).map((t) => (
            <MenuItem
              key={t.type}
              icon={<span className="ws-mini-icon">{t.icon}</span>}
              label={t.label}
              active={t.type === block.type}
              onClick={() => onTurnInto(t.type as BlockType)}
            />
          ))}
        </>
      )}
      {sub === 'color' && (
        <>
          <div className="ws-menu-section">{block.type === 'callout' ? 'Fondo' : 'Color'}</div>
          {COLORS.map((c) => (
            <MenuItem
              key={c.id}
              icon={<span className={`ws-color-chip ws-color-${c.id} ws-bg-${c.id}`}>A</span>}
              label={c.name}
              active={(block.color ?? 'default') === c.id}
              onClick={() => onColor(c.id)}
            />
          ))}
        </>
      )}
    </Popover>
  )
}

function InlineToolbar({ pos }: { pos: { left: number; top: number } }) {
  const run = (cmd: string, value?: string) => {
    document.execCommand(cmd, false, value)
  }
  const wrapCode = () => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed) return
    const text = sel.toString()
    const node = sel.anchorNode?.parentElement
    if (node?.tagName === 'CODE') {
      document.execCommand('insertText', false, text)
    } else {
      document.execCommand('insertHTML', false, `<code>${escapeHtml(text)}</code>`)
    }
  }
  const link = () => {
    const url = window.prompt('URL del enlace', 'https://')
    if (url) run('createLink', url)
  }
  const btn = (label: React.ReactNode, title: string, action: () => void, cls = '') => (
    <button
      type="button"
      title={title}
      className={cls}
      onMouseDown={(e) => {
        e.preventDefault()
        action()
      }}
    >
      {label}
    </button>
  )
  return (
    <div className="ws-toolbar" style={{ left: pos.left, top: pos.top }}>
      {btn(<b>B</b>, 'Negrita (Ctrl+B)', () => run('bold'))}
      {btn(<i>i</i>, 'Cursiva (Ctrl+I)', () => run('italic'))}
      {btn(<u>U</u>, 'Subrayado (Ctrl+U)', () => run('underline'))}
      {btn(<s>S</s>, 'Tachado', () => run('strikeThrough'))}
      {btn(<code>{'<>'}</code>, 'Código en línea', wrapCode)}
      {btn('🔗', 'Enlace', link)}
      {btn(<span className="ws-hl">A</span>, 'Resaltar', () => run('hiliteColor', 'rgba(255, 212, 0, 0.35)'))}
      {btn('✕', 'Quitar formato', () => run('removeFormat'))}
    </div>
  )
}
