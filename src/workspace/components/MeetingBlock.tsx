'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'

import { openAiSettings } from '../ai'
import {
  callAudioSupported,
  captureCallAudio,
  emptyMeeting,
  formatClock,
  parseTranscript,
  type Recorder,
  speechSupported,
  startRecognition,
  summarizeMeeting,
  transcriptToText,
} from '../meeting'
import { databases, initials, sendActionItems } from '../pm'
import { newBlock, uid, useStore } from '../store'
import type { Block, MeetingData, MeetingSummary } from '../types'
import { download } from '../markdown'
import { formatDate } from './Database'
import { type Anchor, anchorOf, MenuItem, Popover } from './Popover'

const LANGS = [
  { id: 'es-ES', label: 'Español (España)' },
  { id: 'es-MX', label: 'Español (México)' },
  { id: 'es-US', label: 'Español (EE. UU.)' },
  { id: 'en-US', label: 'English (US)' },
  { id: 'pt-BR', label: 'Português (Brasil)' },
]

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function MeetingBlock({
  block,
  pageId,
  onChange,
  onInsertAfter,
}: {
  block: Block
  pageId: string
  onChange: (patch: Partial<Block>) => void
  onInsertAfter: (blocks: Block[]) => void
}) {
  const store = useStore()
  const meeting = block.meeting ?? emptyMeeting()
  const meetingRef = useRef(meeting)
  meetingRef.current = meeting
  // Keep the ref ahead of React so two updates in the same tick (e.g. the mic
  // and the call audio both finishing a phrase) don't overwrite each other.
  const commit = (next: MeetingData) => {
    meetingRef.current = next
    onChange({ meeting: next })
  }
  const setMeeting = (patch: Partial<MeetingData>) => commit({ ...meetingRef.current, ...patch })

  const [tab, setTab] = useState<'summary' | 'transcript'>(meeting.summary ? 'summary' : 'transcript')
  const [recording, setRecording] = useState(false)
  const [micInterim, setMicInterim] = useState('')
  const [callInterim, setCallInterim] = useState('')
  const interim = [callInterim, micInterim].filter(Boolean).join(' · ')
  const [source, setSource] = useState<'mic' | 'call'>('mic')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [needsSetup, setNeedsSetup] = useState(false)
  const [speaker, setSpeaker] = useState('Yo')
  const [now, setNow] = useState(Date.now())
  const [query, setQuery] = useState('')
  const [importOpen, setImportOpen] = useState<Anchor | null>(null)
  const [sendOpen, setSendOpen] = useState<Anchor | null>(null)
  const [moreOpen, setMoreOpen] = useState<Anchor | null>(null)
  const recorders = useRef<Recorder[]>([])
  const callStream = useRef<MediaStream | null>(null)
  const segmentStart = useRef(0)
  const speakerRef = useRef(speaker)
  speakerRef.current = speaker
  const scroller = useRef<HTMLDivElement>(null)

  const elapsed = meeting.durationMs + (recording ? now - segmentStart.current : 0)

  useEffect(() => {
    if (!recording) return
    const t = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(t)
  }, [recording])

  // Stop the microphone if the block goes away mid-recording.
  useEffect(
    () => () => {
      recorders.current.forEach((r) => r.stop())
      callStream.current?.getTracks().forEach((t) => t.stop())
    },
    [],
  )

  useEffect(() => {
    if (recording && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [meeting.transcript.length, interim, recording])

  const [callSupported, setCallSupported] = useState(false)
  useEffect(() => setCallSupported(callAudioSupported()), [])

  const speakers = useMemo(() => {
    const set = new Set<string>(['Yo'])
    meeting.transcript.forEach((l) => set.add(l.speaker))
    return [...set]
  }, [meeting.transcript])

  const start = async () => {
    setError(null)
    if (!speechSupported()) {
      setError(
        'Este navegador no ofrece reconocimiento de voz. Usa Chrome, Edge o Safari, o importa la transcripción de tu herramienta de videollamadas.',
      )
      return
    }
    let track: MediaStreamTrack | undefined
    if (source === 'call') {
      try {
        const cap = await captureCallAudio()
        callStream.current = cap.stream
        track = cap.track
      } catch (err) {
        const msg = err instanceof Error ? err.message : ''
        setError(
          /Permission|NotAllowed|denied/i.test(msg) || !msg
            ? 'No se compartió ninguna pestaña. Para transcribir la llamada, elige la pestaña de Meet/Zoom/Teams y activa compartir su audio.'
            : msg,
        )
        return
      }
    }

    segmentStart.current = Date.now()
    const base = meetingRef.current.durationMs
    const append = (speakerName: string, text: string) => {
      const m = meetingRef.current
      const at = base + (Date.now() - segmentStart.current)
      const line = { id: uid(), at, speaker: speakerName, text: text[0].toUpperCase() + text.slice(1) }
      commit({ ...m, transcript: [...m.transcript, line] })
    }
    const lang = meetingRef.current.lang
    const started: Recorder[] = []

    if (track) {
      const r = startRecognition({
        lang,
        track,
        onFinal: (text) => append(CALL_SPEAKER, text),
        onInterim: setCallInterim,
        onError: (msg) => {
          setError(msg)
          stop(false)
        },
      })
      if (!r) {
        callStream.current?.getTracks().forEach((t) => t.stop())
        return
      }
      started.push(r)
      track.addEventListener('ended', () => {
        setNotice('Se dejó de compartir la pestaña: transcripción en pausa.')
        stop(false)
      })
    }

    // Microphone: your own voice. With a call it runs alongside the tab audio;
    // if the browser keeps aborting one session for the other, keep only the call.
    const aborts: number[] = []
    const mic = startRecognition({
      lang,
      onFinal: (text) => append(speakerRef.current, text),
      onInterim: setMicInterim,
      onError: (msg) => {
        setError(msg)
        if (/permiso/.test(msg) && !track) stop(false)
      },
      onAborted: () => {
        if (!track) return
        const now = Date.now()
        aborts.push(now)
        while (aborts.length && now - aborts[0] > 15000) aborts.shift()
        if (aborts.length >= 3) {
          mic?.stop()
          recorders.current = recorders.current.filter((x) => x !== mic)
          setMicInterim('')
          setNotice(
            'Tu navegador no permite transcribir el micrófono y la llamada a la vez: solo se transcribe el audio de la llamada.',
          )
        }
      },
    })
    if (mic) started.push(mic)
    if (!started.length) return

    recorders.current = started
    setTab('transcript')
    setRecording(true)
    setNow(Date.now())
  }

  const stop = (finish: boolean) => {
    const wasRecording = recorders.current.length > 0
    recorders.current.forEach((r) => r.stop())
    recorders.current = []
    callStream.current?.getTracks().forEach((t) => t.stop())
    callStream.current = null
    setMicInterim('')
    setCallInterim('')
    if (wasRecording) setMeeting({ durationMs: meetingRef.current.durationMs + (Date.now() - segmentStart.current) })
    setRecording(false)
    if (finish && meetingRef.current.transcript.length) void summarize()
  }

  const summarize = async () => {
    const m = meetingRef.current
    if (!m.transcript.length) {
      setNotice('No hay transcripción para resumir todavía.')
      return
    }
    setBusy(true)
    setNotice(null)
    const { summary, notice: n, needsSetup: ns } = await summarizeMeeting(m)
    setBusy(false)
    setNeedsSetup(!!ns)
    if (n) setNotice(n)
    commit({ ...meetingRef.current, summary })
    setTab('summary')
  }

  const updateSummary = (patch: Partial<MeetingSummary>) => {
    const s = meetingRef.current.summary
    if (s) setMeeting({ summary: { ...s, ...patch } })
  }

  const insertSummaryBlocks = () => {
    const s = meeting.summary
    if (!s) return
    const blocks: Block[] = [newBlock({ type: 'h3', html: 'Resumen' }), newBlock({ html: esc(s.overview) })]
    if (s.keyPoints.length) {
      blocks.push(newBlock({ type: 'h3', html: 'Puntos clave' }))
      s.keyPoints.forEach((k) => blocks.push(newBlock({ type: 'bullet', html: esc(k) })))
    }
    if (s.decisions.length) {
      blocks.push(newBlock({ type: 'h3', html: 'Decisiones' }))
      s.decisions.forEach((k) => blocks.push(newBlock({ type: 'bullet', html: esc(k) })))
    }
    if (s.actionItems.length) {
      blocks.push(newBlock({ type: 'h3', html: 'Acciones' }))
      s.actionItems.forEach((a) =>
        blocks.push(
          newBlock({
            type: 'todo',
            checked: !!a.done,
            html:
              esc(a.task) +
              (a.owner ? ` — <b>${esc(a.owner)}</b>` : '') +
              (a.due ? ` <span>(${esc(formatDate(a.due))})</span>` : ''),
          }),
        ),
      )
    }
    onInsertAfter(blocks)
    setNotice('Resumen añadido a la página como bloques editables.')
  }

  const page = store.state.pages[pageId]
  const dbs = databases(store.state, store.isVisible)

  const filtered = query.trim()
    ? meeting.transcript.filter((l) => `${l.speaker} ${l.text}`.toLowerCase().includes(query.toLowerCase()))
    : meeting.transcript

  return (
    <div className="ws-meeting" contentEditable={false}>
      <div className="ws-meeting-head">
        <span className="ws-meeting-badge">🎙️</span>
        <div className="ws-meeting-headtext">
          <input
            className="ws-meeting-title"
            placeholder="Notas de reunión"
            value={meeting.title}
            onChange={(e) => setMeeting({ title: e.target.value })}
          />
          <div className="ws-meeting-meta">
            {new Date(meeting.date).toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' })}
            {' · '}
            {formatClock(elapsed)}
            {meeting.transcript.length > 0 && ` · ${speakers.filter((s) => meeting.transcript.some((l) => l.speaker === s)).length} participantes`}
            {recording && <span className="ws-rec-dot"> ● Grabando</span>}
          </div>
        </div>
        <div className="ws-meeting-actions">
          {!recording ? (
            <>
              <select
                className="ws-source-select"
                value={source}
                onChange={(e) => setSource(e.target.value as 'mic' | 'call')}
                title="Qué audio transcribir"
                aria-label="Qué audio transcribir"
              >
                <option value="mic">🎤 Micrófono</option>
                <option value="call" disabled={!callSupported}>
                  🔊 Llamada + micrófono{callSupported ? '' : ' (requiere Chrome o Edge)'}
                </option>
              </select>
              <button type="button" className="ws-btn-primary" onClick={() => void start()}>
                {meeting.transcript.length ? 'Reanudar' : 'Empezar a transcribir'}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="ws-btn-ghost" onClick={() => stop(false)}>
                Pausar
              </button>
              <button type="button" className="ws-btn-danger" onClick={() => stop(true)}>
                Finalizar y resumir
              </button>
            </>
          )}
          <button type="button" className="ws-icon-btn" title="Más opciones" onClick={(e) => setMoreOpen(anchorOf(e.currentTarget))}>
            ⋯
          </button>
        </div>
      </div>

      {error && <div className="ws-meeting-error">{error}</div>}
      {notice && (
        <div className="ws-meeting-notice">
          <span>{notice}</span>
          {needsSetup && (
            <button type="button" className="ws-btn-primary ws-notice-btn" onClick={openAiSettings}>
              Configurar IA
            </button>
          )}
          <button type="button" onClick={() => setNotice(null)} aria-label="Cerrar aviso">
            ✕
          </button>
        </div>
      )}

      <div className="ws-meeting-tabs">
        <button type="button" className={tab === 'summary' ? 'active' : ''} onClick={() => setTab('summary')}>
          Resumen
        </button>
        <button type="button" className={tab === 'transcript' ? 'active' : ''} onClick={() => setTab('transcript')}>
          Transcripción {meeting.transcript.length > 0 && <span className="ws-muted">({meeting.transcript.length})</span>}
        </button>
      </div>

      {tab === 'transcript' && (
        <div className="ws-meeting-body">
          <div className="ws-meeting-toolbar">
            <span className="ws-muted">Habla:</span>
            {speakers.map((s) => (
              <button
                type="button"
                key={s}
                className={`ws-speaker-chip ${s === speaker ? 'active' : ''}`}
                onClick={() => setSpeaker(s)}
                title="Las próximas frases se asignarán a esta persona"
              >
                <span className="ws-avatar">{initials(s)}</span>
                {s}
              </button>
            ))}
            <button
              type="button"
              className="ws-speaker-chip"
              onClick={() => {
                const name = window.prompt('Nombre del participante')
                if (name?.trim()) setSpeaker(name.trim())
              }}
            >
              + Persona
            </button>
            {meeting.transcript.length > 6 && (
              <input
                className="ws-meeting-search"
                placeholder="Buscar en la transcripción"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
          </div>
          <div className="ws-transcript" ref={scroller}>
            {meeting.transcript.length === 0 && !interim && (
              <div className="ws-meeting-empty">
                <p>
                  Pulsa <b>Empezar a transcribir</b> para convertir en texto lo que se dice. Con <b>🎤 Micrófono</b> se
                  transcribe lo que capta tu micrófono; cambia de persona con los botones de arriba para atribuir cada
                  intervención.
                </p>
                <p>
                  Para una videollamada en el navegador elige <b>🔊 Llamada + micrófono</b>: comparte la pestaña de
                  Meet, Zoom o Teams con su audio y se transcriben las dos partes, tu voz como «Yo» y la de los demás
                  como «Participantes». Usa auriculares para que tu micrófono no repita lo que dicen los demás.
                </p>
                <p className="ws-muted">
                  ¿La llamada ya terminó o fue en la app de escritorio? Usa <b>⋯ → Importar transcripción</b> para pegar
                  o subir su archivo (.vtt, .srt o .txt).
                </p>
              </div>
            )}
            {filtered.map((l) => (
              <div key={l.id} className="ws-tline">
                <span className="ws-tline-time">{formatClock(l.at)}</span>
                <button
                  type="button"
                  className="ws-tline-speaker"
                  title="Renombrar a esta persona en toda la transcripción"
                  onClick={() => {
                    const name = window.prompt('Nuevo nombre', l.speaker)?.trim()
                    if (!name) return
                    setMeeting({
                      transcript: meetingRef.current.transcript.map((x) =>
                        x.speaker === l.speaker ? { ...x, speaker: name } : x,
                      ),
                    })
                    if (speaker === l.speaker) setSpeaker(name)
                  }}
                >
                  {l.speaker}
                </button>
                <span
                  className="ws-tline-text"
                  contentEditable
                  suppressContentEditableWarning
                  onBlur={(e) => {
                    const text = e.currentTarget.textContent?.trim() ?? ''
                    if (text === l.text) return
                    setMeeting({
                      transcript: text
                        ? meetingRef.current.transcript.map((x) => (x.id === l.id ? { ...x, text } : x))
                        : meetingRef.current.transcript.filter((x) => x.id !== l.id),
                    })
                  }}
                >
                  {l.text}
                </span>
              </div>
            ))}
            {interim && (
              <div className="ws-tline interim">
                <span className="ws-tline-time">{formatClock(elapsed)}</span>
                <span className="ws-tline-speaker">{speaker}</span>
                <span className="ws-tline-text">{interim}…</span>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'summary' && (
        <div className="ws-meeting-body">
          {busy && <div className="ws-meeting-loading">Generando resumen…</div>}
          {!busy && !meeting.summary && (
            <div className="ws-meeting-empty">
              <p>Aquí aparecerán el resumen, los puntos clave, las decisiones y las acciones de la reunión.</p>
              <button type="button" className="ws-btn-primary" onClick={summarize} disabled={!meeting.transcript.length}>
                Generar resumen
              </button>
              {!meeting.transcript.length && <p className="ws-muted">Primero transcribe o importa la conversación.</p>}
            </div>
          )}
          {!busy && meeting.summary && (
            <div className="ws-summary">
              <div className="ws-summary-source">
                {meeting.summary.source === 'claude'
                  ? '✨ Resumen generado con Claude'
                  : meeting.summary.source === 'example'
                    ? '✨ Resumen de ejemplo'
                    : '⚙️ Resumen básico (sin IA)'}
                <span className="ws-muted"> · {new Date(meeting.summary.createdAt).toLocaleString('es')}</span>
              </div>
              <p className="ws-summary-overview">{meeting.summary.overview}</p>
              {meeting.summary.keyPoints.length > 0 && (
                <>
                  <h4>Puntos clave</h4>
                  <ul>
                    {meeting.summary.keyPoints.map((k, i) => (
                      <li key={i}>{k}</li>
                    ))}
                  </ul>
                </>
              )}
              {meeting.summary.decisions.length > 0 && (
                <>
                  <h4>Decisiones</h4>
                  <ul>
                    {meeting.summary.decisions.map((k, i) => (
                      <li key={i}>{k}</li>
                    ))}
                  </ul>
                </>
              )}
              <h4>
                Acciones <span className="ws-muted">({meeting.summary.actionItems.filter((a) => !a.done).length} pendientes)</span>
              </h4>
              {meeting.summary.actionItems.length === 0 && <p className="ws-muted">No se detectaron acciones.</p>}
              <div className="ws-actions-list">
                {meeting.summary.actionItems.map((a, i) => (
                  <label key={i} className={`ws-action-item ${a.done ? 'done' : ''}`}>
                    <input
                      type="checkbox"
                      checked={!!a.done}
                      onChange={(e) =>
                        updateSummary({
                          actionItems: meeting.summary!.actionItems.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)),
                        })
                      }
                    />
                    <span className="ws-action-task">{a.task}</span>
                    {a.owner && (
                      <span className="ws-person">
                        <span className="ws-avatar">{initials(a.owner)}</span>
                        {a.owner}
                      </span>
                    )}
                    {a.due && <span className="ws-card-meta">📅 {formatDate(a.due)}</span>}
                  </label>
                ))}
              </div>
              <div className="ws-summary-buttons">
                {meeting.summary.actionItems.length > 0 && (
                  <button type="button" className="ws-btn-primary" onClick={(e) => setSendOpen(anchorOf(e.currentTarget))}>
                    {meeting.sentTo ? 'Enviar acciones de nuevo…' : 'Enviar acciones a una base de tareas…'}
                  </button>
                )}
                <button type="button" className="ws-btn-ghost" onClick={insertSummaryBlocks}>
                  Insertar en la página
                </button>
                <button type="button" className="ws-btn-ghost" onClick={summarize}>
                  Regenerar
                </button>
              </div>
              {meeting.sentTo && store.state.pages[meeting.sentTo] && (
                <p className="ws-muted ws-sent-note">
                  Acciones enviadas a{' '}
                  <button type="button" className="ws-inline-link" onClick={() => store.navigate(meeting.sentTo!)}>
                    {store.state.pages[meeting.sentTo].icon} {store.state.pages[meeting.sentTo].title}
                  </button>
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {moreOpen && (
        <Popover anchor={moreOpen} onClose={() => setMoreOpen(null)} className="ws-block-menu" align="end">
          <MenuItem
            icon="⬆"
            label="Importar transcripción"
            onClick={() => {
              setImportOpen(moreOpen)
              setMoreOpen(null)
            }}
          />
          <MenuItem
            icon="⧉"
            label="Copiar transcripción"
            onClick={() => {
              navigator.clipboard?.writeText(transcriptToText(meeting.transcript))
              setMoreOpen(null)
            }}
          />
          <MenuItem
            icon="⬇"
            label="Descargar transcripción (.txt)"
            onClick={() => {
              download(`${meeting.title || page?.title || 'reunion'}.txt`, transcriptToText(meeting.transcript))
              setMoreOpen(null)
            }}
          />
          <div className="ws-menu-sep" />
          <div className="ws-menu-section">Idioma del reconocimiento</div>
          {LANGS.map((l) => (
            <MenuItem
              key={l.id}
              label={l.label}
              active={meeting.lang === l.id}
              onClick={() => {
                setMeeting({ lang: l.id })
                setMoreOpen(null)
              }}
            />
          ))}
          <div className="ws-menu-sep" />
          <MenuItem
            icon="🗑"
            label="Borrar transcripción y resumen"
            danger
            onClick={() => {
              setMoreOpen(null)
              if (window.confirm('¿Borrar la transcripción y el resumen de esta reunión?')) {
                stop(false)
                setMeeting({ transcript: [], summary: undefined, durationMs: 0, sentTo: undefined })
              }
            }}
          />
        </Popover>
      )}

      {importOpen && (
        <ImportPanel
          anchor={importOpen}
          onClose={() => setImportOpen(null)}
          onImport={(raw, mode) => {
            const lines = parseTranscript(raw)
            if (!lines.length) return 'No se encontró texto en la transcripción.'
            const m = meetingRef.current
            const offset = mode === 'append' && m.transcript.length ? m.durationMs : 0
            const shifted = lines.map((l) => ({ ...l, at: l.at + offset }))
            const transcript = mode === 'append' ? [...m.transcript, ...shifted] : shifted
            setMeeting({ transcript, durationMs: Math.max(m.durationMs, transcript[transcript.length - 1].at) })
            setImportOpen(null)
            setTab('transcript')
            setNotice(`Se importaron ${lines.length} intervenciones. Pulsa “Generar resumen” en la pestaña Resumen cuando quieras.`)
            return null
          }}
        />
      )}

      {sendOpen && meeting.summary && (
        <Popover anchor={sendOpen} onClose={() => setSendOpen(null)} className="ws-block-menu">
          <div className="ws-menu-section">Crear una tarea por acción en…</div>
          {dbs.map((db) => (
            <MenuItem
              key={db.id}
              icon={db.icon ?? '▦'}
              label={db.title || 'Sin título'}
              onClick={() => {
                const pending = meeting.summary!.actionItems
                const n = sendActionItems(store, db.id, pending, { pageId, title: page?.title ?? '' })
                setMeeting({ sentTo: db.id })
                setSendOpen(null)
                setNotice(`Se crearon ${n} tareas en “${db.title || 'Sin título'}”.`)
              }}
            />
          ))}
          <MenuItem
            icon="+"
            label="Nueva base de tareas"
            onClick={() => {
              const id = store.createPage(null, {
                kind: 'database',
                title: 'Tareas',
                icon: '✅',
                view: 'board',
                blocks: [],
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
                  { id: 'owner', name: 'Responsable', type: 'person', options: [] },
                  { id: 'due', name: 'Fecha límite', type: 'date' },
                ],
              })
              // The new database lives in the store now; send in the next tick.
              setTimeout(() => {
                const n = sendActionItems(store, id, meetingRef.current.summary!.actionItems, {
                  pageId,
                  title: page?.title ?? '',
                })
                setMeeting({ sentTo: id })
                setNotice(`Se creó la base “Tareas” con ${n} tareas.`)
              }, 0)
              setSendOpen(null)
            }}
          />
        </Popover>
      )}
    </div>
  )
}

function ImportPanel({
  anchor,
  onClose,
  onImport,
}: {
  anchor: Anchor
  onClose: () => void
  onImport: (raw: string, mode: 'replace' | 'append') => string | null
}) {
  const [text, setText] = useState('')
  const [err, setErr] = useState<string | null>(null)
  return (
    <Popover anchor={anchor} onClose={onClose} className="ws-import" align="end">
      <div className="ws-menu-section">Importar transcripción</div>
      <p className="ws-import-help">
        Pega el texto o sube el archivo que exporta tu herramienta de videollamadas (Zoom, Google Meet, Teams…). Se
        aceptan .vtt, .srt y texto con líneas del tipo <code>Ana: hola</code> o <code>[00:12] Ana: hola</code>.
      </p>
      <textarea
        className="ws-import-text"
        placeholder={'[00:00] Ana: Empecemos con el estado del proyecto…\n[00:15] Luis: El diseño está casi listo…'}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="ws-import-row">
        <label className="ws-btn-ghost ws-file-btn">
          Subir archivo
          <input
            type="file"
            accept=".vtt,.srt,.txt,text/plain,text/vtt"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (f) setText(await f.text())
            }}
          />
        </label>
        <span style={{ flex: 1 }} />
        <button type="button" className="ws-btn-ghost" disabled={!text.trim()} onClick={() => setErr(onImport(text, 'append'))}>
          Añadir al final
        </button>
        <button type="button" className="ws-btn-primary" disabled={!text.trim()} onClick={() => setErr(onImport(text, 'replace'))}>
          Importar
        </button>
      </div>
      {err && <div className="ws-meeting-error">{err}</div>}
    </Popover>
  )
}

/** Speaker label for lines transcribed from the shared call audio. */
const CALL_SPEAKER = 'Participantes'
