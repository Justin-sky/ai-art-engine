import type { BotChannelInput, BotEvent } from '../../src/shared/bots'

export interface BotNotification {
  event: BotEvent
  jobId: string
  project: string
  url?: string
  preview?: string
}
export type BotDestination =
  | BotChannelInput
  | (Pick<BotChannelInput, 'id' | 'name' | 'platform' | 'enabled' | 'events' | 'includePreview'> & {
      deliver: (text: string, signal: AbortSignal) => Promise<void>
    })
export function validateChannels(channels: unknown): asserts channels is BotChannelInput[]
export function splitPlatformEndpoint(channel: BotChannelInput): { endpoint: string; key: string }
export function createBotHub(options?: {
  fetch?: typeof fetch
  onSend?: (
    platform: BotChannelInput['platform'],
    name: string,
    text: string,
    test: boolean
  ) => (success: boolean) => void
}): {
  publish(channels: BotDestination[], info: BotNotification): void
  test(channel: BotDestination): Promise<void>
  close(): Promise<void>
}
