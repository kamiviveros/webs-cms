import Anthropic from '@anthropic-ai/sdk'

/**
 * Builds a Claude client for a workspace API request. A key sent by the
 * browser (pasted in "Configurar IA") wins; otherwise the server's own
 * credentials are used. Returns null when there are none.
 */
export function clientFor(req: Request): { client: Anthropic; via: 'server' | 'browser' } | null {
  const key = req.headers.get('x-anthropic-api-key')?.trim()
  try {
    if (key) return { client: new Anthropic({ apiKey: key }), via: 'browser' }
    return { client: new Anthropic(), via: 'server' }
  } catch {
    return null
  }
}
