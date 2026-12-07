'use client'

import React from 'react'

import { ALL_EMOJIS, COVERS, EMOJI_GROUPS } from '../constants'
import { type Anchor, Popover } from './Popover'

export function EmojiPicker({
  anchor,
  onPick,
  onRemove,
  onClose,
}: {
  anchor: Anchor
  onPick: (emoji: string) => void
  onRemove?: () => void
  onClose: () => void
}) {
  return (
    <Popover anchor={anchor} onClose={onClose} className="ws-emoji-picker">
      <div className="ws-picker-head">
        <span>Emoji</span>
        <div>
          <button
            type="button"
            className="ws-link-btn"
            onClick={() => onPick(ALL_EMOJIS[Math.floor(Math.random() * ALL_EMOJIS.length)])}
          >
            Aleatorio
          </button>
          {onRemove && (
            <button type="button" className="ws-link-btn" onClick={onRemove}>
              Quitar
            </button>
          )}
        </div>
      </div>
      <div className="ws-emoji-scroll">
        {EMOJI_GROUPS.map((g) => (
          <div key={g.name}>
            <div className="ws-menu-section">{g.name}</div>
            <div className="ws-emoji-grid">
              {g.emojis.map((e) => (
                <button type="button" key={e} className="ws-emoji" onClick={() => onPick(e)}>
                  {e}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Popover>
  )
}

export function CoverPicker({
  anchor,
  onPick,
  onRemove,
  onClose,
}: {
  anchor: Anchor
  onPick: (cover: string) => void
  onRemove: () => void
  onClose: () => void
}) {
  return (
    <Popover anchor={anchor} onClose={onClose} className="ws-cover-picker" align="end">
      <div className="ws-picker-head">
        <span>Portada</span>
        <button type="button" className="ws-link-btn" onClick={onRemove}>
          Quitar
        </button>
      </div>
      <div className="ws-cover-grid">
        {COVERS.map((c) => (
          <button
            type="button"
            key={c}
            className="ws-cover-swatch"
            style={{ background: c }}
            onClick={() => onPick(c)}
            aria-label="Elegir portada"
          />
        ))}
      </div>
    </Popover>
  )
}
