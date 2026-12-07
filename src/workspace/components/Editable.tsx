'use client'

import React, { memo, useLayoutEffect, useRef } from 'react'

interface Props {
  html: string
  className?: string
  placeholder?: string
  /** Show the placeholder even when not focused. */
  alwaysPlaceholder?: boolean
  onInput: (el: HTMLDivElement, e: React.FormEvent<HTMLDivElement>) => void
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void
  onPaste?: (e: React.ClipboardEvent<HTMLDivElement>) => void
  onFocus?: () => void
  onBlur?: () => void
  register?: (el: HTMLDivElement | null) => void
  spellCheck?: boolean
  /** Treat `html` as plain text. */
  plain?: boolean
}

/**
 * An uncontrolled contentEditable div: React never re-renders its children,
 * the HTML is only written when it differs from what the DOM already has.
 */
export const Editable = memo(function Editable({
  html,
  className,
  placeholder,
  alwaysPlaceholder,
  onInput,
  onKeyDown,
  onPaste,
  onFocus,
  onBlur,
  register,
  spellCheck = true,
  plain = false,
}: Props) {
  const ref = useRef<HTMLDivElement | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (plain) {
      if ((el.textContent ?? '').replace(/\u00a0/g, ' ') !== html) el.textContent = html
    } else if (el.innerHTML !== html) el.innerHTML = html
  }, [html, plain])

  return (
    <div
      ref={(el) => {
        ref.current = el
        register?.(el)
      }}
      className={`ws-editable ${alwaysPlaceholder ? 'ws-ph-always' : ''} ${className ?? ''}`}
      contentEditable
      suppressContentEditableWarning
      spellCheck={spellCheck}
      data-placeholder={placeholder}
      onInput={(e) => {
        const el = e.currentTarget
        if (el.innerHTML === '<br>') el.innerHTML = ''
        onInput(el, e)
      }}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onFocus={onFocus}
      onBlur={onBlur}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest('a')
        if (a && (e.metaKey || e.ctrlKey)) {
          e.preventDefault()
          window.open(a.href, '_blank', 'noopener')
        }
      }}
    />
  )
})
