import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'

import { clientFor } from '../client'

/**
 * Summarises a meeting transcript with Claude.
 *
 * Credentials: a key sent by the browser ("Configurar IA"), else the server's
 * environment (ANTHROPIC_API_KEY or an `ant auth login` profile). Without them
 * this returns 503 and the client falls back to its offline summary.
 */

const MeetingSummarySchema = z.object({
  overview: z.string().describe('Resumen de 2 a 4 frases de la reunión.'),
  keyPoints: z.array(z.string()).describe('Puntos clave tratados, uno por elemento.'),
  decisions: z.array(z.string()).describe('Decisiones tomadas explícitamente.'),
  actionItems: z
    .array(
      z.object({
        task: z.string().describe('La acción, empezando por un verbo.'),
        owner: z.string().nullable().describe('Persona responsable si se menciona, si no null.'),
        due: z
          .string()
          .nullable()
          .describe('Fecha límite en formato YYYY-MM-DD si se menciona o se deduce, si no null.'),
      }),
    )
    .describe('Tareas acordadas con responsable y fecha cuando existan.'),
})

const SYSTEM = `Eres un asistente experto en gestión de proyectos que resume reuniones de trabajo.
Lee la transcripción y devuelve un resumen fiel: no inventes decisiones, responsables ni fechas que no aparezcan o no se deduzcan claramente de lo dicho.
Escribe en el mismo idioma que la transcripción. Sé concreto y breve: los puntos clave y las acciones deben poder leerse de un vistazo.
Las transcripciones vienen de reconocimiento de voz y pueden tener errores; interpreta la intención cuando sea evidente.`

const MAX_CHARS = 400_000

export async function POST(req: Request) {
  let body: { title?: string; transcript?: string; date?: string }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 })
  }
  const transcript = (body.transcript ?? '').trim()
  if (!transcript) return Response.json({ error: 'empty_transcript' }, { status: 400 })
  if (transcript.length > MAX_CHARS) {
    return Response.json({ error: 'transcript_too_long', max: MAX_CHARS }, { status: 413 })
  }

  const c = clientFor(req)
  if (!c) return Response.json({ error: 'no_credentials' }, { status: 503 })
  const { client, via } = c

  const today = body.date ?? new Date().toISOString().slice(0, 10)
  try {
    const response = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(MeetingSummarySchema) },
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: `Reunión: ${body.title || 'Sin título'}\nFecha de la reunión: ${today}\n\n<transcripcion>\n${transcript}\n</transcripcion>`,
        },
      ],
    })

    if (response.stop_reason === 'refusal') {
      return Response.json({ error: 'refusal' }, { status: 422 })
    }
    if (!response.parsed_output) {
      return Response.json({ error: 'unparsable', stop_reason: response.stop_reason }, { status: 502 })
    }
    const s = response.parsed_output
    return Response.json({
      overview: s.overview,
      keyPoints: s.keyPoints,
      decisions: s.decisions,
      actionItems: s.actionItems.map((a) => ({
        task: a.task,
        owner: a.owner ?? undefined,
        due: a.due && /^\d{4}-\d{2}-\d{2}$/.test(a.due) ? a.due : undefined,
      })),
    })
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      return Response.json({ error: via === 'browser' ? 'invalid_key' : 'no_credentials' }, { status: 503 })
    }
    if (error instanceof Anthropic.RateLimitError) {
      return Response.json({ error: 'rate_limited' }, { status: 429 })
    }
    if (error instanceof Anthropic.APIConnectionError) {
      return Response.json({ error: 'api_unreachable' }, { status: 502 })
    }
    if (error instanceof Anthropic.APIError) {
      return Response.json({ error: 'api_error', status: error.status }, { status: 502 })
    }
    if (error instanceof Anthropic.AnthropicError) {
      // Raised before any request is sent, e.g. when no credentials are configured.
      return Response.json({ error: 'no_credentials' }, { status: 503 })
    }
    throw error
  }
}
