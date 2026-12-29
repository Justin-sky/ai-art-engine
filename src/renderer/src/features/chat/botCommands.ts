import type { BotCommand } from '@shared/bots'
import type { ChatSession } from '../../composables/useChatHistory'
import { botCommands } from '../../i18n/locales/botCommands'

export interface BotSession {
  scope: string
  workspace: string
  session: ChatSession
}

interface ChatControls {
  english(): boolean
  sessions(): BotSession[]
  running(id: string): boolean
  send(row: BotSession, text: string, expiresAt: number): Promise<boolean>
  stop(id: string): Promise<void>
}

function title(row: BotSession, fallback: string) {
  const text = row.session.title?.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()
  return row.session.id + ' · ' + (text?.slice(0, 32) || fallback)
}

export function botCommandHandler(controls: ChatControls) {
  // Key selections by listener generation and platform, never by the UI's active tab.
  const selected = new Map<string, { id: string; scope: string }>()
  return async ({ binding, text, expiresAt }: BotCommand): Promise<string> => {
    const t = botCommands[controls.english() ? 'en' : 'zh']
    if (Date.now() >= expiresAt) return t.expired
    const match = /^\/(list|use|status|send|result|stop)(?:\s+([\s\S]+))?$/i.exec(text.trim())
    if (!match) return t.help
    const verb = match[1]!.toLowerCase()
    const arg = match[2]?.trim() ?? ''
    if (['status', 'stop'].includes(verb) && arg) return t.help
    if (['use', 'send'].includes(verb) && !arg) return t.help
    if (verb === 'send' && arg.startsWith('/')) return t.help
    const rows = controls.sessions().filter((r) => /^[\w-]{1,80}$/.test(r.session.id))
    const current = selected.get(binding)
    const page = Number(arg || '1')
    if (verb === 'list' || verb === 'result') {
      if (!Number.isSafeInteger(page) || page < 1) return t.page
    }
    if (verb === 'list') {
      if (!rows.length) return t.empty
      const count = Math.ceil(rows.length / 6)
      if (page > count) return t.page
      return [
        page + '/' + count + ' · /use ID',
        ...rows
          .slice((page - 1) * 6, page * 6)
          .map(
            (r) =>
              (r.session.id === current?.id ? '✓ ' : '') +
              title(r, t.untitled) +
              (controls.running(r.session.id) ? ' · ' + t.running : '')
          )
      ].join('\n')
    }
    if (verb !== 'use' && !current) return t.choose
    const targets = rows.filter((r) => r.session.id === (verb === 'use' ? arg : current?.id))
    const target = targets[0]
    if (!target || targets.length !== 1 || (verb !== 'use' && target.scope !== current?.scope)) {
      selected.delete(binding)
      return t.missing
    }
    const { id, messages, workflow, goal } = target.session
    const label = title(target, t.untitled)
    const busy = controls.running(id)
    if (verb === 'use' || verb === 'status') {
      if (verb === 'use') {
        if (selected.size >= 32) selected.delete(selected.keys().next().value!)
        selected.set(binding, { id, scope: target.scope })
      }
      const review = messages.some(
        (m) =>
          (m.kind === 'approval' && !m.decision && !m.expired) ||
          (m.kind === 'prompt' && m.answered == null)
      )
      const last = [...messages].reverse().find((m) => m.kind === 'run')
      const state = busy
        ? review
          ? t.review
          : t.running
        : workflow?.reviewNodeId
          ? t.review
          : workflow?.status === 'paused' || goal?.phase === 'paused'
            ? t.paused
            : last?.outcome === 'error'
              ? t.failed
              : last?.outcome === 'stopped'
                ? t.stopped
                : t.idle
      return label + '\n' + state
    }
    if (verb === 'result') {
      const last = [...messages]
        .reverse()
        .find((m) => m.kind === 'assistant' && m.final && m.text.trim())
      if (last?.kind !== 'assistant') return t.noResult
      const chars = Array.from(last.text)
      const count = Math.ceil(chars.length / 400)
      if (page > count) return t.page
      return page + '/' + count + '\n' + chars.slice((page - 1) * 400, page * 400).join('')
    }
    if (Date.now() >= expiresAt) return t.expired
    if (verb === 'stop') {
      if (!busy) return label + '\n' + t.idle
      await controls.stop(id)
      return label + '\n' + t.stopping
    }
    if (busy) return t.busy
    return (
      label + '\n' + ((await controls.send(target, arg, expiresAt)) ? t.submitted : t.unavailable)
    )
  }
}
