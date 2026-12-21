// Some OpenAI-compatible endpoints send private reasoning inline with public
// text instead of using the SDK thinking blocks. Never buffer the hidden body.
const markers = ['think', 'thinking', 'analysis', 'reasoning'].flatMap((name) => [
  '<' + name + '>',
  '</' + name + '>'
])

export function createPiPublicTextStream() {
  let pending = ''
  let depth = 0
  return (chunk: string, end = false): string => {
    let text = pending + chunk
    pending = ''
    // Hold a possible opening or closing tag across arbitrary SSE boundaries.
    const lt = text.lastIndexOf('<')
    if (!end && lt >= 0 && text.length - lt <= 32) {
      const tail = text.slice(lt).toLowerCase().trimEnd()
      if (!tail.endsWith('>') && markers.some((tag) => tag.startsWith(tail))) {
        pending = text.slice(lt)
        text = text.slice(0, lt)
      }
    }
    let from = 0
    let visible = ''
    for (const match of text.matchAll(/<(\/?)(?:think(?:ing)?|analysis|reasoning)\s*>/gi)) {
      if (!depth) visible += text.slice(from, match.index)
      depth = match[1] ? Math.max(0, depth - 1) : depth + 1
      from = match.index + match[0].length
    }
    return depth ? visible : visible + text.slice(from)
  }
}

export function publicPiText(text: string): string {
  return createPiPublicTextStream()(text, true)
}
