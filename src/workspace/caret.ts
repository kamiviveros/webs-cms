/** Helpers for working with the caret inside contentEditable elements. */

/** Text offset of the caret (selection focus) inside `el`, or -1 if outside. */
export function getCaretOffset(el: HTMLElement): number {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return -1
  const range = sel.getRangeAt(0)
  if (!el.contains(range.endContainer)) return -1
  const pre = document.createRange()
  pre.selectNodeContents(el)
  pre.setEnd(range.endContainer, range.endOffset)
  return pre.toString().length
}

export function getSelectionOffsets(el: HTMLElement): { start: number; end: number } | null {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null
  const pre = document.createRange()
  pre.selectNodeContents(el)
  pre.setEnd(range.startContainer, range.startOffset)
  const start = pre.toString().length
  return { start, end: start + range.toString().length }
}

/** Finds the DOM position for a text offset. */
function locate(el: HTMLElement, offset: number): { node: Node; offset: number } {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let remaining = offset
  let last: Text | null = null
  let node = walker.nextNode() as Text | null
  while (node) {
    const len = node.data.length
    if (remaining <= len) return { node, offset: remaining }
    remaining -= len
    last = node
    node = walker.nextNode() as Text | null
  }
  if (last) return { node: last, offset: last.data.length }
  return { node: el, offset: el.childNodes.length }
}

export function rangeFromOffsets(el: HTMLElement, start: number, end: number): Range {
  const r = document.createRange()
  const a = locate(el, start)
  const b = locate(el, end)
  r.setStart(a.node, a.offset)
  r.setEnd(b.node, b.offset)
  return r
}

export function setCaret(el: HTMLElement, offset: number | 'start' | 'end') {
  el.focus({ preventScroll: true })
  const sel = window.getSelection()
  if (!sel) return
  const r = document.createRange()
  if (offset === 'start') {
    r.selectNodeContents(el)
    r.collapse(true)
  } else if (offset === 'end') {
    r.selectNodeContents(el)
    r.collapse(false)
  } else {
    const p = locate(el, offset)
    r.setStart(p.node, p.offset)
    r.collapse(true)
  }
  sel.removeAllRanges()
  sel.addRange(r)
  const rect = el.getBoundingClientRect()
  if (rect.bottom > window.innerHeight - 40 || rect.top < 60) {
    el.scrollIntoView({ block: 'nearest' })
  }
}

/** Splits `el` at the caret: returns the HTML before and after it. */
export function splitAtCaret(el: HTMLElement): { before: string; after: string } {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return { before: el.innerHTML, after: '' }
  const range = sel.getRangeAt(0)
  range.deleteContents()
  const tail = document.createRange()
  tail.selectNodeContents(el)
  tail.setStart(range.endContainer, range.endOffset)
  const frag = tail.cloneContents()
  const head = document.createRange()
  head.selectNodeContents(el)
  head.setEnd(range.endContainer, range.endOffset)
  const fragHead = head.cloneContents()
  const div = document.createElement('div')
  div.appendChild(fragHead)
  const before = cleanHtml(div.innerHTML)
  div.innerHTML = ''
  div.appendChild(frag)
  const after = cleanHtml(div.innerHTML)
  return { before, after }
}

/** Removes empty formatting tags and trailing <br> browsers leave behind. */
export function cleanHtml(html: string): string {
  let out = html
  for (let i = 0; i < 3; i++) out = out.replace(/<(b|i|u|s|strong|em|code|a|span)[^>]*><\/\1>/g, '')
  if (out === '<br>') return ''
  return out.replace(/<br>$/, '')
}

export function htmlToText(html: string): string {
  if (typeof document === 'undefined') return html.replace(/<[^>]+>/g, '')
  const div = document.createElement('div')
  div.innerHTML = html
  return div.textContent ?? ''
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Whether the caret is on the first / last visual line of `el`. */
export function caretLine(el: HTMLElement): { first: boolean; last: boolean } {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0 || !el.textContent) return { first: true, last: true }
  const range = sel.getRangeAt(0).cloneRange()
  range.collapse(true)
  let rect = range.getClientRects()[0]
  if (!rect) {
    // Collapsed ranges at element boundaries may have no rect; insert a probe.
    const probe = document.createElement('span')
    probe.textContent = '​'
    range.insertNode(probe)
    rect = probe.getBoundingClientRect()
    const parent = probe.parentNode
    probe.remove()
    parent?.normalize()
    // Restore caret (normalize can drop it).
    sel.removeAllRanges()
    sel.addRange(range)
  }
  const box = el.getBoundingClientRect()
  const lh = parseFloat(getComputedStyle(el).lineHeight) || 24
  return {
    first: rect.top - box.top < lh * 0.8,
    last: box.bottom - rect.bottom < lh * 0.8,
  }
}
