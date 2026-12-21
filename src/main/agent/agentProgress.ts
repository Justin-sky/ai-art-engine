import { sanitizeToolCardText } from '@shared/piToolCard'

// Progress is an optional, user-facing sentence. Drop malformed payloads instead of
// turning partial JSON, provider markup, tool excerpts or credentials into chat text.
export function publicProgress(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 320) return
  const text = value.trim()
  if (
    !text ||
    /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029<>{}\[\]`]|\b(?:reasoning|chain[\s-]of[\s-]thought|thinking|analysis)\s*[:=]|:\/\/|aiart-agent-/iu.test(
      text
    ) ||
    sanitizeToolCardText(text) !== text
  )
    return
  return text
}

/** Share the recent-note window across the lead's rounds and synthesis. */
export function progressNotes(signal: AbortSignal, emit: (text: string) => void) {
  const recent: string[] = []
  return (text: string) => {
    if (signal.aborted || recent.includes(text)) return
    recent.push(text)
    if (recent.length > 16) recent.shift()
    emit(text)
  }
}
