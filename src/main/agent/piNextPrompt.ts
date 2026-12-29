import { isBareContinuation } from '@shared/chatContinuation'
import { sanitizeToolCardText } from '@shared/piToolCard'
import { createPiPublicTextStream } from './piPublicText'

export const nextPromptInstruction = [
  'Optional chat composer suggestion: only after your final answer, if a specific follow-up is likely, append one separate line in this format: <!--studio-next: Suggested user message -->',
  'Predict a concrete follow-up question or edit from the recent conversation and the result. Write it in the user’s voice and language, at most 80 characters. Never act on it.',
  'Omit this line for strict output formats, tool calls, unclear intent, requests for user input, or if it would imply consent, disclose secrets, run commands or perform destructive actions.'
].join('\n')

const marker = '<!--studio-next:'
const opening = /<!--[ \t]*studio-next:/i

/** Only a trailing Studio comment is metadata. Keep ordinary HTML and quoted examples intact. */
export function splitNextPrompt(text: string): { text: string; nextPrompt?: string } {
  const start = text.lastIndexOf('<!--')
  if (start < 0) return { text }
  const tail = text.slice(start).trimEnd()
  if (!opening.test(tail)) return { text }
  const end = tail.indexOf('-->')
  if (end >= 0 && end + 3 !== tail.length) return { text }
  const answer = text.slice(0, start).trimEnd()
  if (end < 0) return { text: answer }
  const prompt = tail.slice(0, end).replace(opening, '').trim()
  if (
    !prompt ||
    prompt.length > 80 ||
    /^(?:suggested user message|none|null)$/i.test(prompt) ||
    /^[/#!-]|[@<>\x60\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|https?:\/\//iu.test(prompt) ||
    isBareContinuation(prompt) ||
    sanitizeToolCardText(prompt) !== prompt
  ) {
    return { text: answer }
  }
  return { text: answer, nextPrompt: prompt }
}

/** Keep the possible suffix out of streamed Markdown, including across arbitrary SSE splits. */
export function createChatTextStream(suggest: boolean) {
  const visible = createPiPublicTextStream()
  if (!suggest) return visible
  let pending = ''
  return (delta: string, end = false): string => {
    const text = pending + visible(delta, end)
    pending = ''
    if (end) return splitNextPrompt(text).text
    let start = text.search(opening)
    if (start < 0) {
      start = text.lastIndexOf('<')
      if (start < 0) return text
      const tail = text
        .slice(start)
        .replace(/^<!--[ \t]*/, '<!--')
        .toLowerCase()
      if (!marker.startsWith(tail)) return text
    }
    pending = text.slice(start)
    return text.slice(0, start)
  }
}
