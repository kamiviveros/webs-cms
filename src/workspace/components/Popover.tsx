'use client'

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export interface Anchor {
  left: number
  top: number
  bottom: number
  right?: number
}

export const anchorOf = (el: Element | null | undefined): Anchor => {
  const r = el?.getBoundingClientRect()
  return r ? { left: r.left, top: r.top, bottom: r.bottom, right: r.right } : { left: 0, top: 0, bottom: 0 }
}

interface Props {
  anchor: Anchor
  onClose: () => void
  children: React.ReactNode
  className?: string
  align?: 'start' | 'end'
  /** Keep focus where it is (e.g. the slash menu while typing). */
  noFocusTrap?: boolean
}

export function Popover({ anchor, onClose, children, className, align = 'start' }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: anchor.left,
    top: anchor.bottom + 4,
    ready: false,
  })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const w = el.offsetWidth
      const h = el.offsetHeight
      let left = align === 'end' && anchor.right != null ? anchor.right - w : anchor.left
      let top = anchor.bottom + 4
      if (top + h > window.innerHeight - 8) {
        const above = anchor.top - h - 4
        top = above > 8 ? above : Math.max(8, window.innerHeight - h - 8)
      }
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8))
      setPos((p) => (p.left === left && p.top === top && p.ready ? p : { left, top, ready: true }))
    }
    measure()
    // Content can change size (e.g. the slash menu filtering): re-measure.
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [anchor.left, anchor.top, anchor.bottom, anchor.right, align])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    // Defer so the click that opened the popover doesn't close it.
    const t = window.setTimeout(() => document.addEventListener('mousedown', onDown), 0)
    document.addEventListener('keydown', onKey, true)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [onClose])

  return createPortal(
    <div
      ref={ref}
      className={`ws-popover ${className ?? ''}`}
      style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
    >
      {children}
    </div>,
    document.querySelector('.ws-root') ?? document.body,
  )
}

export function MenuItem({
  icon,
  label,
  hint,
  onClick,
  danger,
  active,
}: {
  icon?: React.ReactNode
  label: React.ReactNode
  hint?: React.ReactNode
  onClick: () => void
  danger?: boolean
  active?: boolean
}) {
  return (
    <button
      type="button"
      className={`ws-menu-item ${danger ? 'danger' : ''} ${active ? 'active' : ''}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {icon != null && <span className="ws-menu-icon">{icon}</span>}
      <span className="ws-menu-label">{label}</span>
      {hint != null && <span className="ws-menu-hint">{hint}</span>}
    </button>
  )
}
