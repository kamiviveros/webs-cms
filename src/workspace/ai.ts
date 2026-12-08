// Claude access for the workspace. The server's own credentials
// (ANTHROPIC_API_KEY or `ant auth login`) are used first; otherwise the user
// can paste a key in "Configurar IA". That key stays in this browser and is
// only sent to this app's own API routes, which forward it to Anthropic.

const KEY = 'workspace-ai-key'
export const OPEN_AI_SETTINGS = 'ws-open-ai-settings'

export const getAiKey = (): string => {
  try {
    return localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

export const setAiKey = (value: string) => {
  try {
    if (value) localStorage.setItem(KEY, value)
    else localStorage.removeItem(KEY)
  } catch {
    /* storage unavailable */
  }
}

export const aiHeaders = (): Record<string, string> => {
  const k = getAiKey()
  return k ? { 'x-anthropic-api-key': k } : {}
}

export const openAiSettings = () => window.dispatchEvent(new Event(OPEN_AI_SETTINGS))

export type AiStatus =
  | { ok: true; via: 'server' | 'browser' }
  | { ok: false; reason: 'no_credentials' | 'invalid_key' | 'unreachable' | 'error'; detail?: string }

export async function checkAi(key?: string): Promise<AiStatus> {
  try {
    const k = key ?? getAiKey()
    const res = await fetch('/workspace/api/ai-check', {
      method: 'POST',
      headers: k ? { 'x-anthropic-api-key': k } : {},
    })
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; via?: 'server' | 'browser'; error?: string }
    if (res.ok && data.ok) return { ok: true, via: data.via ?? 'server' }
    if (data.error === 'no_credentials') return { ok: false, reason: 'no_credentials' }
    if (data.error === 'invalid_key') return { ok: false, reason: 'invalid_key' }
    if (data.error === 'api_unreachable') return { ok: false, reason: 'error', detail: 'el servidor no llega a api.anthropic.com' }
    return { ok: false, reason: 'error', detail: data.error ?? String(res.status) }
  } catch {
    return { ok: false, reason: 'unreachable' }
  }
}
