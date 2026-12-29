import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BOT_BIND_MESSAGE, type BotConnectionStatus, type RemoteBot } from '@shared/bots'
import type { BotBindEvent } from '../src/main/bots/connection'
import { BotBinding } from '../src/main/bots/botBinding'

const draft: RemoteBot = {
  platform: 'feishu',
  mode: 'long',
  appId: 'cli_app',
  ownerId: '',
  enabled: true,
  secret: 'example'
}

function harness(status: BotConnectionStatus = 'connected') {
  const socket = { status, close: vi.fn() }
  const listeners: ((event: BotBindEvent) => void)[] = []
  const save = vi.fn(async (_bot: RemoteBot, _active: () => boolean) => {})
  const binding = new BotBinding((_, accept) => {
    listeners.push(accept)
    return socket
  }, save)
  const start = binding.start(draft)
  const event = {
    platform: draft.platform,
    message: start.message!,
    ownerId: 'ou_member',
    appId: draft.appId!,
    createdAt: Date.now()
  }
  return { binding, start, socket, save, listeners, event }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('Private chat account linking', () => {
  it('only reveals a challenge on a ready connection and keeps it out of terminal states', () => {
    const { binding, start, socket } = harness('connecting')
    expect(start).not.toHaveProperty('message')
    socket.status = 'connected'
    expect(binding.get(start.id).message).toMatch(BOT_BIND_MESSAGE)
    socket.status = 'error'
    expect(binding.get(start.id)).toEqual({
      id: start.id,
      status: 'error',
      expiresAt: start.expiresAt
    })
    expect(socket.close).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('expires independently of polling and ignores expired and superseded attempts', () => {
    const { binding, start, socket, listeners, event, save } = harness()
    expect(start.expiresAt - Date.now()).toBe(300000)
    vi.advanceTimersByTime(300000)
    expect(socket.close).toHaveBeenCalledOnce()
    expect(binding.get(start.id).status).toBe('expired')
    expect(binding.get(start.id)).not.toHaveProperty('message')
    listeners[0](event)
    const second = binding.start(draft)
    const third = binding.start(draft)
    expect(third.message).not.toBe(second.message)
    expect(binding.cancel(second.id).status).toBe('cancelled')
    expect(binding.get(third.id)).toEqual(third)
    listeners[1]({ ...event, createdAt: Date.now(), message: third.message! })
    listeners[2]({ ...event, createdAt: Date.now(), message: second.message! })
    expect(save).not.toHaveBeenCalled()
    binding.close()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('checks wall clock expiry after the desktop wakes even if the timer has not fired', () => {
    const { binding, start, listeners, event, save } = harness()
    vi.setSystemTime(start.expiresAt + 1)
    listeners[0](event)
    expect(binding.get(start.id).status).toBe('expired')
    expect(save).not.toHaveBeenCalled()
  })

  it('claims the code once, validates the sender and app, and reports success only after commit', async () => {
    const { binding, start, listeners, event, save } = harness()
    const commit = Promise.withResolvers<void>()
    save.mockReturnValueOnce(commit.promise)
    for (const patch of [
      { platform: 'wecom' as const },
      { appId: 'cli_other' },
      { ownerId: 'other' },
      { createdAt: Date.now() - 120000 },
      { createdAt: NaN },
      { message: event.message + ' more' }
    ])
      listeners[0]({ ...event, ...patch })
    expect(save).not.toHaveBeenCalled()
    listeners[0]({ ...event, message: '  ' + event.message.toLowerCase() + ' ' })
    listeners[0]({ ...event, ownerId: 'ou_other' })
    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0][0]).toEqual({ ...draft, ownerId: event.ownerId })
    expect(binding.get(start.id).status).toBe('saving')
    expect(binding.get(start.id)).not.toHaveProperty('message')
    commit.resolve()
    await commit.promise
    expect(binding.cancel(start.id)).toMatchObject({ status: 'bound', ownerId: event.ownerId })
    expect(vi.getTimerCount()).toBe(0)
  })
})
