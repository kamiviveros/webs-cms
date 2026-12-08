import { aiHeaders } from './ai'
import { uid } from './store'
import type { ActionItem, MeetingData, MeetingSummary, TranscriptLine } from './types'

// ---------------------------------------------------------------------------
// Speech recognition (Web Speech API: Chrome, Edge, Safari)

interface SpeechAlternative {
  transcript: string
}
interface SpeechResult {
  isFinal: boolean
  0: SpeechAlternative
}
interface SpeechEvent {
  resultIndex: number
  results: ArrayLike<SpeechResult>
}
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: SpeechEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start: (track?: MediaStreamTrack) => void
  stop: () => void
}

type RecognitionCtor = new () => Recognition

export const speechSupported = (): boolean =>
  typeof window !== 'undefined' &&
  !!((window as unknown as Record<string, unknown>).SpeechRecognition ||
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition)

export interface Recorder {
  stop: () => void
}

/**
 * Starts continuous dictation. Browsers stop recognition after a silence, so
 * it is restarted until `stop()` is called.
 */
export function startRecognition(opts: {
  lang: string
  /** Audio to transcribe instead of the microphone (e.g. a shared call tab). */
  track?: MediaStreamTrack
  onFinal: (text: string) => void
  onInterim: (text: string) => void
  onError: (message: string) => void
  /** Called when the browser aborts the session (e.g. another one started). */
  onAborted?: () => void
}): Recorder | null {
  const w = window as unknown as Record<string, RecognitionCtor | undefined>
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition
  if (!Ctor) return null
  let active = true
  let rec: Recognition | null = null

  const boot = () => {
    rec = new Ctor()
    rec.lang = opts.lang
    rec.continuous = true
    rec.interimResults = true
    rec.onresult = (e) => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        const text = r[0].transcript.trim()
        if (!text) continue
        if (r.isFinal) opts.onFinal(text)
        else interim += `${text} `
      }
      opts.onInterim(interim.trim())
    }
    rec.onerror = (e) => {
      if (e.error === 'no-speech') return
      if (e.error === 'aborted') {
        opts.onAborted?.()
        return
      }
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        active = false
        opts.onError(
          opts.track
            ? 'El navegador no permitió transcribir el audio de la llamada.'
            : 'No hay permiso para usar el micrófono. Actívalo en el navegador e inténtalo de nuevo.',
        )
        return
      }
      if (e.error === 'network') {
        opts.onError('El reconocimiento de voz del navegador necesita conexión a internet.')
        return
      }
      opts.onError(`Error del reconocimiento de voz: ${e.error}`)
    }
    rec.onend = () => {
      opts.onInterim('')
      if (active) {
        try {
          boot()
        } catch {
          active = false
        }
      }
    }
    if (opts.track) {
      if (opts.track.readyState === 'ended') {
        active = false
        opts.onError('Se dejó de compartir el audio de la llamada.')
        return
      }
      rec.start(opts.track)
    } else {
      rec.start()
    }
  }

  try {
    boot()
  } catch (err) {
    opts.onError(err instanceof Error ? err.message : 'No se pudo iniciar el reconocimiento de voz.')
    return null
  }
  return {
    stop: () => {
      active = false
      rec?.stop()
    },
  }
}

/**
 * Transcribing a shared tab needs SpeechRecognition.start(MediaStreamTrack),
 * which only recent Chromium browsers (Chrome, Edge) implement.
 */
export const callAudioSupported = (): boolean => {
  if (typeof navigator === 'undefined' || !speechSupported()) return false
  if (!navigator.mediaDevices?.getDisplayMedia) return false
  const m = navigator.userAgent.match(/Chrom(?:e|ium)\/(\d+)/)
  return !!m && Number(m[1]) >= 135
}

/**
 * Asks the user to share the tab (or window/screen) where the call is running,
 * with its audio. Returns the stream; its audio track feeds the recogniser.
 */
export async function captureCallAudio(): Promise<{ stream: MediaStream; track: MediaStreamTrack }> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  } as DisplayMediaStreamOptions)
  const track = stream.getAudioTracks()[0]
  if (!track) {
    stream.getTracks().forEach((t) => t.stop())
    throw new Error(
      'No se compartió audio. Vuelve a intentarlo, elige la pestaña de la llamada y activa "Compartir también el audio de la pestaña".',
    )
  }
  // Only the audio is needed; keep the video track (stopping it can end the share) but idle.
  stream.getVideoTracks().forEach((t) => (t.enabled = false))
  return { stream, track }
}

// ---------------------------------------------------------------------------
// Formatting & import

export const formatClock = (ms: number): string => {
  const s = Math.floor(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(sec).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export const transcriptToText = (lines: TranscriptLine[]): string =>
  lines.map((l) => `[${formatClock(l.at)}] ${l.speaker}: ${l.text}`).join('\n')

const parseTimestamp = (ts: string): number => {
  const m = ts.trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/)
  if (!m) return 0
  const [, h, mi, s, ms] = m
  return ((Number(h ?? 0) * 60 + Number(mi)) * 60 + Number(s)) * 1000 + Number((ms ?? '0').padEnd(3, '0'))
}

/**
 * Parses transcripts exported by meeting tools: WebVTT / SRT (with or without
 * `<v Speaker>` voice tags) and plain text with optional "[mm:ss] Name: text"
 * or "Name: text" lines.
 */
export function parseTranscript(raw: string, defaultSpeaker = 'Participante'): TranscriptLine[] {
  const text = raw.replace(/\r\n?/g, '\n').replace(/^﻿/, '')
  const lines: TranscriptLine[] = []
  const push = (at: number, speaker: string, content: string) => {
    const clean = content.replace(/<[^>]+>/g, '').trim()
    if (!clean) return
    const prev = lines[lines.length - 1]
    // Merge consecutive cues from the same speaker that are close together.
    if (prev && prev.speaker === speaker && at - prev.at < 15000 && prev.text.length < 400) {
      prev.text = `${prev.text} ${clean}`
    } else {
      lines.push({ id: uid(), at, speaker, text: clean })
    }
  }

  if (/^WEBVTT/m.test(text) || /-->/.test(text)) {
    for (const cue of text.split(/\n{2,}/)) {
      const rows = cue.split('\n').filter((r) => r.trim() && !/^WEBVTT|^NOTE|^\d+$/.test(r.trim()))
      const timeIdx = rows.findIndex((r) => r.includes('-->'))
      if (timeIdx < 0) continue
      const at = parseTimestamp(rows[timeIdx].split('-->')[0])
      let body = rows.slice(timeIdx + 1).join(' ')
      let speaker = defaultSpeaker
      const voice = body.match(/<v(?:\.[^ >]+)? ([^>]+)>/)
      if (voice) speaker = voice[1].trim()
      else {
        const named = body.match(/^([^:]{1,40}):\s+(.*)$/)
        if (named) {
          speaker = named[1].trim()
          body = named[2]
        }
      }
      push(at, speaker, body)
    }
    return lines
  }

  let clock = 0
  for (const row of text.split('\n')) {
    const r = row.trim()
    if (!r) continue
    const m = r.match(/^\[?((?:\d+:)?\d{1,2}:\d{2})\]?\s*(.*)$/)
    let rest = r
    if (m) {
      clock = parseTimestamp(m[1])
      rest = m[2]
    }
    const named = rest.match(/^([^:]{1,40}):\s+(.*)$/)
    if (named && !/https?$/.test(named[1])) push(clock, named[1].trim(), named[2])
    else push(clock, lines[lines.length - 1]?.speaker ?? defaultSpeaker, rest)
  }
  return lines
}

// ---------------------------------------------------------------------------
// Summaries

const STOP = new Set(
  'a al algo con como de del el ella ellos en entre es esa ese eso esta este esto fue ha hay la las le les lo los mas me mi muy no nos o para pero por que se si sin sobre su sus te tu un una uno y ya yo the and to of is it that we you i for on in this be are was with so um eh pues bueno vale entonces o sea'.split(
    ' ',
  ),
)

const sentencesOf = (lines: TranscriptLine[]) =>
  lines.flatMap((l) =>
    l.text
      .split(/(?<=[.!?¿¡])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.split(/\s+/).length >= 4)
      .map((s) => ({ s, speaker: l.speaker })),
  )

const DECISION = /\b(decid\w*|acord\w*|aprob\w*|qued\w* en|nos quedamos con|vamos con|definimos|elegimos|decision|agreed|decided)\b/i
const ACTION =
  /\b(tengo que|tienes que|tiene que|hay que|debe\w*|me encargo|se encarga\w*|te encargas|va a|voy a|vas a|pendiente|enviar|mandar|preparar|revisar|llamar|agendar|actualizar|crear|terminar|entregar|will|todo|to do|action item)\b/i

/** First-person commitments ("mañana envío el informe", "yo reviso el presupuesto"). */
const COMMIT =
  /\b(me encargo|me ocupo|voy a|tengo que|lo hago|envío|mando|reviso|preparo|llamo|agendo|actualizo|termino|entrego|escribo|organizo|confirmo|comparto|subo)\b/i

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

/** Due date mentioned in a sentence ("hoy", "mañana", "el viernes", "la próxima semana"), as YYYY-MM-DD. */
export function dueFromText(text: string, from = new Date()): string | undefined {
  const t = text.toLowerCase()
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const plus = (n: number) => {
    const d = new Date(from)
    d.setDate(d.getDate() + n)
    return iso(d)
  }
  if (/\bpasado mañana\b/.test(t)) return plus(2)
  if (/\bmañana\b/.test(t)) return plus(1)
  if (/\b(hoy|esta tarde|esta noche)\b/.test(t)) return plus(0)
  const wd = t.match(/\b(lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo)\b/)
  if (wd) {
    const name = wd[1].replace('miercoles', 'miércoles').replace('sabado', 'sábado')
    const target = WEEKDAYS.indexOf(name)
    let diff = (target - from.getDay() + 7) % 7
    if (diff === 0) diff = 7
    return plus(diff)
  }
  if (/\b(la )?(próxima|proxima|siguiente) semana\b/.test(t)) return plus(7)
  if (/\bfin de mes\b/.test(t)) return iso(new Date(from.getFullYear(), from.getMonth() + 1, 0))
  return undefined
}

/** Offline, extractive summary used when Claude isn't configured. */
export function localSummary(lines: TranscriptLine[]): MeetingSummary {
  const sentences = sentencesOf(lines)
  const freq = new Map<string, number>()
  for (const { s } of sentences) {
    for (const w of s.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []) {
      if (!STOP.has(w)) freq.set(w, (freq.get(w) ?? 0) + 1)
    }
  }
  const score = (s: string) => {
    const words = s.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []
    const sum = words.reduce((acc, w) => acc + (freq.get(w) ?? 0), 0)
    return words.length ? sum / Math.sqrt(words.length) : 0
  }
  const ranked = [...sentences].map((x, i) => ({ ...x, i, score: score(x.s) })).sort((a, b) => b.score - a.score)
  const keyPoints = ranked
    .slice(0, 5)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.s)
  const decisions = sentences.filter((x) => DECISION.test(x.s)).map((x) => x.s).slice(0, 6)
  const actionItems: ActionItem[] = sentences
    .filter((x) => (ACTION.test(x.s) || COMMIT.test(x.s)) && !DECISION.test(x.s))
    .slice(0, 8)
    .map((x) => {
      const owner = x.s.match(/\b([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+) (?:se encarga|va a|tiene que|debe)/)?.[1]
      const firstPerson = COMMIT.test(x.s)
      return { task: x.s, owner: owner ?? (firstPerson && x.speaker !== 'Participantes' ? x.speaker : undefined), due: dueFromText(x.s) }
    })
  const speakers = [...new Set(lines.map((l) => l.speaker))]
  const duration = lines.length ? lines[lines.length - 1].at : 0
  const overview = sentences.length
    ? `Reunión de ${formatClock(duration)} con ${speakers.join(', ')}. ${ranked[0]?.s ?? ''}`.trim()
    : 'La transcripción es demasiado corta para resumirla.'
  return { overview, keyPoints, decisions, actionItems, source: 'local', createdAt: Date.now() }
}

export type SummaryResult = { summary: MeetingSummary; notice?: string; needsSetup?: boolean }

/** Asks the server (Claude) for a summary; falls back to the offline one. */
export async function summarizeMeeting(meeting: MeetingData): Promise<SummaryResult> {
  const transcript = transcriptToText(meeting.transcript)
  try {
    const res = await fetch('/workspace/api/summarize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...aiHeaders() },
      body: JSON.stringify({
        title: meeting.title,
        transcript,
        date: new Date(meeting.date).toISOString().slice(0, 10),
      }),
    })
    if (res.ok) {
      const data = (await res.json()) as Omit<MeetingSummary, 'source' | 'createdAt'>
      return { summary: { ...data, source: 'claude', createdAt: Date.now() } }
    }
    const err = (await res.json().catch(() => ({}))) as { error?: string }
    const notice =
      err.error === 'no_credentials'
        ? 'La IA no está configurada: se generó un resumen básico sin IA. Pulsa "Configurar IA" para activar los resúmenes de Claude.'
        : err.error === 'invalid_key'
          ? 'La clave de Claude guardada no es válida: se generó un resumen básico. Revísala en "Configurar IA".'
          : err.error === 'api_unreachable'
            ? 'El servidor no pudo conectar con Claude: se generó un resumen básico. Inténtalo de nuevo más tarde.'
            : err.error === 'rate_limited'
          ? 'Claude está recibiendo demasiadas peticiones: se generó un resumen básico. Vuelve a intentarlo en un momento.'
          : `No se pudo usar Claude (${err.error ?? res.status}): se generó un resumen básico.`
    const needsSetup = err.error === 'no_credentials' || err.error === 'invalid_key'
    return { summary: localSummary(meeting.transcript), notice, needsSetup }
  } catch {
    return {
      summary: localSummary(meeting.transcript),
      notice: 'Sin conexión con el servidor: se generó un resumen básico sin IA.',
    }
  }
}

export const emptyMeeting = (title = ''): MeetingData => ({
  title,
  date: Date.now(),
  durationMs: 0,
  lang: 'es-ES',
  transcript: [],
})
