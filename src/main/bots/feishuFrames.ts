import protobuf from 'protobufjs/light.js'

// Feishu pbbp2 wire format. Preserve both uint64 IDs as Long values in the ACK.
// https://github.com/larksuite/oapi-sdk-go/blob/v3_main/ws/pbbp2.pb.go
const frameType = protobuf.Root.fromJSON({
  nested: {
    Header: {
      fields: {
        key: { id: 1, type: 'string', rule: 'required' },
        value: { id: 2, type: 'string', rule: 'required' }
      }
    },
    Frame: {
      fields: {
        seqId: { id: 1, type: 'uint64', rule: 'required' },
        logId: { id: 2, type: 'uint64', rule: 'required' },
        service: { id: 3, type: 'int32', rule: 'required' },
        method: { id: 4, type: 'int32', rule: 'required' },
        headers: { id: 5, type: 'Header', rule: 'repeated' },
        payloadEncoding: { id: 6, type: 'string' },
        payloadType: { id: 7, type: 'string' },
        payload: { id: 8, type: 'bytes' },
        logIdNew: { id: 9, type: 'string' }
      }
    }
  }
}).lookupType('Frame')

interface Frame {
  method: number
  headers: { key: string; value: string }[]
  payload: Uint8Array
}

export function feishuPing(service: number) {
  return frameType
    .encode({
      seqId: 0,
      logId: 0,
      service,
      method: 0,
      headers: [{ key: 'type', value: 'ping' }]
    })
    .finish()
}

interface Parts {
  expires: number
  count: number
  size: number
  buffers: Map<number, Uint8Array>
}

const limit = 128 * 1024

/** One decoder per socket. Bound partial messages and discard them on reconnect. */
export function feishuDecoder() {
  const partial = new Map<string, Parts>()
  return (data: ArrayBuffer | Uint8Array) => {
    if (data.byteLength > limit + 8192) return
    const frame = frameType.decode(new Uint8Array(data)) as unknown as Frame
    const headers = new Map(frame.headers.map((h) => [h.key, h.value]))
    const type = headers.get('type')
    if (frame.method === 0 && type === 'pong') {
      const config = frame.payload.length ? JSON.parse(Buffer.from(frame.payload).toString()) : {}
      return { type, interval: config.PingInterval } as const
    }
    if (frame.method !== 1 || type !== 'event' || !frame.payload.length) return
    const count = Number(headers.get('sum') ?? 1)
    if (!Number.isInteger(count) || count < 1 || count > 32 || frame.payload.length > limit) return
    let payload = frame.payload
    if (count > 1) {
      const now = Date.now()
      for (const [id, item] of partial) if (now >= item.expires) partial.delete(id)
      const id = headers.get('message_id')
      const seq = Number(headers.get('seq'))
      if (!id || !Number.isInteger(seq) || seq < 0 || seq >= count) return
      if (!partial.has(id)) {
        if (partial.size >= 8) return
        partial.set(id, { expires: now + 5000, count, size: 0, buffers: new Map() })
      }
      const item = partial.get(id)!
      if (count !== item.count || item.buffers.has(seq) || item.size + payload.length > limit)
        return
      item.size += payload.length
      item.buffers.set(seq, payload)
      if (item.buffers.size < count) return
      partial.delete(id)
      payload = Buffer.concat(Array.from({ length: count }, (_, i) => item.buffers.get(i)!))
    }
    const event = JSON.parse(Buffer.from(payload).toString())
    frame.headers.push({ key: 'biz_rt', value: '0' })
    frame.payload = Buffer.from('{"code":200}')
    return { type, event, ack: frameType.encode(frame).finish() } as const
  }
}
