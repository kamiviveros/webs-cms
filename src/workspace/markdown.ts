import type { Page, WorkspaceState } from './types'

const inline = (html: string): string => {
  const div = document.createElement('div')
  div.innerHTML = html
  const walk = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return (n.textContent ?? '').replace(/​/g, '')
    if (!(n instanceof HTMLElement)) return ''
    const inner = Array.from(n.childNodes).map(walk).join('')
    switch (n.tagName) {
      case 'B':
      case 'STRONG':
        return `**${inner}**`
      case 'I':
      case 'EM':
        return `*${inner}*`
      case 'S':
      case 'STRIKE':
        return `~~${inner}~~`
      case 'CODE':
        return `\`${inner}\``
      case 'A':
        return `[${inner}](${n.getAttribute('href') ?? ''})`
      case 'BR':
        return '\n'
      default:
        return inner
    }
  }
  return walk(div)
}

export function pageToMarkdown(page: Page, state: WorkspaceState): string {
  const out: string[] = [`# ${page.icon ? `${page.icon} ` : ''}${page.title || 'Sin título'}`, '']
  let num = 0
  for (const b of page.blocks) {
    const pad = '  '.repeat(b.indent)
    const text = inline(b.html)
    num = b.type === 'numbered' ? num + 1 : 0
    switch (b.type) {
      case 'h1':
        out.push(`## ${text}`)
        break
      case 'h2':
        out.push(`### ${text}`)
        break
      case 'h3':
        out.push(`#### ${text}`)
        break
      case 'bullet':
      case 'toggle':
        out.push(`${pad}- ${text}`)
        break
      case 'numbered':
        out.push(`${pad}${num}. ${text}`)
        break
      case 'todo':
        out.push(`${pad}- [${b.checked ? 'x' : ' '}] ${text}`)
        break
      case 'quote':
        out.push(`> ${text}`)
        break
      case 'callout':
        out.push(`> ${b.icon ?? '💡'} ${text}`)
        break
      case 'divider':
        out.push('---')
        break
      case 'code':
        out.push('```', text, '```')
        break
      case 'meeting': {
        const m = b.meeting
        if (!m) break
        out.push(`## 🎙️ ${m.title || 'Reunión'}`)
        if (m.summary) {
          out.push('', m.summary.overview)
          if (m.summary.keyPoints.length) out.push('', '### Puntos clave', ...m.summary.keyPoints.map((k) => `- ${k}`))
          if (m.summary.decisions.length) out.push('', '### Decisiones', ...m.summary.decisions.map((k) => `- ${k}`))
          if (m.summary.actionItems.length)
            out.push(
              '',
              '### Acciones',
              ...m.summary.actionItems.map(
                (a) => `- [${a.done ? 'x' : ' '}] ${a.task}${a.owner ? ` (${a.owner})` : ''}${a.due ? ` — ${a.due}` : ''}`,
              ),
            )
        }
        if (m.transcript.length) {
          out.push('', '### Transcripción')
          for (const l of m.transcript) {
            const s = Math.floor(l.at / 1000)
            out.push(`- \`${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}\` **${l.speaker}:** ${l.text}`)
          }
        }
        break
      }
      case 'page': {
        const child = b.pageId ? state.pages[b.pageId] : undefined
        if (child) out.push(`${pad}📄 ${child.title || 'Sin título'}`)
        break
      }
      default:
        out.push(`${pad}${text}`)
    }
  }
  return out.join('\n')
}

export function download(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
