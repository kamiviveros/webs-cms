import Anthropic from '@anthropic-ai/sdk'

import { clientFor } from '../client'

const MODEL = 'claude-opus-5-5'

/** Verifies that Claude credentials work, without generating any text. */
export async function POST(req: Request) {
  const c = clientFor(req)
  if (!c) return Response.json({ ok: false, error: 'no_credentials' }, { status: 503 })
  try {
    await c.client.models.retrieve(MODEL)
    return Response.json({ ok: true, via: c.via })
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      return Response.json(
        { ok: false, error: c.via === 'browser' ? 'invalid_key' : 'no_credentials' },
        { status: c.via === 'browser' ? 401 : 503 },
      )
    }
    if (error instanceof Anthropic.APIConnectionError) {
      return Response.json({ ok: false, error: 'api_unreachable' }, { status: 502 })
    }
    if (error instanceof Anthropic.APIError) {
      return Response.json({ ok: false, error: `api_error_${error.status}` }, { status: 502 })
    }
    if (error instanceof Anthropic.AnthropicError) {
      return Response.json({ ok: false, error: 'no_credentials' }, { status: 503 })
    }
    throw error
  }
}
