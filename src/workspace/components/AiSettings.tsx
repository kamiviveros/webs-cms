'use client'

import React, { useEffect, useState } from 'react'

import { type AiStatus, checkAi, getAiKey, setAiKey } from '../ai'

const describe = (s: AiStatus | null, checking: boolean): { tone: 'ok' | 'warn' | 'muted'; text: string } => {
  if (checking || !s) return { tone: 'muted', text: 'Comprobando la conexión con Claude…' }
  if (s.ok) {
    return {
      tone: 'ok',
      text:
        s.via === 'server'
          ? 'Activa: el servidor tiene credenciales de Claude.'
          : 'Activa: se usa la clave guardada en este navegador.',
    }
  }
  switch (s.reason) {
    case 'invalid_key':
      return { tone: 'warn', text: 'La clave no es válida o fue revocada.' }
    case 'unreachable':
      return { tone: 'warn', text: 'No se pudo contactar con el servidor de la app.' }
    case 'no_credentials':
      return { tone: 'warn', text: 'Sin configurar: los resúmenes se hacen sin IA.' }
    default:
      return { tone: 'warn', text: `No se pudo conectar con Claude (${s.detail ?? 'error'}).` }
  }
}

export function AiSettings({ onClose }: { onClose: () => void }) {
  const [saved, setSaved] = useState(getAiKey())
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [checking, setChecking] = useState(true)

  const run = async (key?: string) => {
    setChecking(true)
    const s = await checkAi(key)
    setStatus(s)
    setChecking(false)
    return s
  }

  useEffect(() => {
    void run()
  }, [])

  const save = async () => {
    const key = draft.trim()
    if (!key) return
    const s = await run(key)
    if (s.ok) {
      setAiKey(key)
      setSaved(key)
      setDraft('')
    }
  }

  const remove = async () => {
    setAiKey('')
    setSaved('')
    await run('')
  }

  const d = describe(status, checking)

  return (
    <div className="ws-modal-backdrop" onMouseDown={onClose}>
      <div className="ws-dialog" role="dialog" aria-label="Configurar IA" onMouseDown={(e) => e.stopPropagation()}>
        <div className="ws-dialog-head">
          <strong>Inteligencia artificial</strong>
          <button type="button" className="ws-icon-btn" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </div>
        <p className="ws-muted">
          Los resúmenes de reuniones (puntos clave, decisiones y acciones con responsable y fecha) los genera Claude.
        </p>
        <div className={`ws-ai-status ws-ai-${d.tone}`}>
          <span className="ws-ai-dot" />
          {d.text}
        </div>

        {saved ? (
          <div className="ws-ai-row">
            <span>
              Clave guardada: <code>{`${saved.slice(0, 10)}…${saved.slice(-4)}`}</code>
            </span>
            <span style={{ flex: 1 }} />
            <button type="button" className="ws-btn-ghost" onClick={() => void run()} disabled={checking}>
              Probar
            </button>
            <button type="button" className="ws-btn-ghost" onClick={remove}>
              Quitar
            </button>
          </div>
        ) : null}

        {!(status?.ok && status.via === 'server') && (
          <>
            <label className="ws-ai-label" htmlFor="ws-ai-key">
              {saved ? 'Reemplazar la clave de API de Claude' : 'Clave de API de Claude'}
            </label>
            <div className="ws-ai-row">
              <input
                id="ws-ai-key"
                type="password"
                autoComplete="off"
                className="ws-ai-input"
                placeholder="sk-ant-…"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void save()
                }}
              />
              <button type="button" className="ws-btn-primary" onClick={save} disabled={!draft.trim() || checking}>
                Guardar y probar
              </button>
            </div>
            <p className="ws-ai-help">
              Créala en <b>console.anthropic.com</b> → API Keys. Se guarda solo en este navegador y se envía únicamente a
              esta app para pedir los resúmenes. Si administras el servidor, es mejor definir{' '}
              <code>ANTHROPIC_API_KEY</code> allí: así funciona para todos sin pegar la clave.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
