import type { IncomingHttpHeaders } from 'node:http'

export interface BotRequest {
  method: string
  url: URL
  headers: IncomingHttpHeaders
  raw: Buffer
  fetch: typeof fetch
}

export interface BotReply {
  status?: number
  body?: string | object
  type?: 'text/plain' | 'application/xml' | 'application/json'
}

export type BotCallback =
  | { handshake: BotReply }
  | {
      id: string
      text: string
      ack?: BotReply
      reply: (text: string) => Promise<BotReply>
    }
