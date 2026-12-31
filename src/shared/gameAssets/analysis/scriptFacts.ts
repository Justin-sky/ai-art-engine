type Put = (path: string, field: string, raw: unknown, line?: number, candidate?: boolean) => void
interface Token {
  v: string
  kind: 'id' | 'number' | 'quote' | 'op'
  line: number
  col: number
}
const decimal = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?%?$/
const tick = String.fromCharCode(96)

/** Only literal names, punctuation and numbers are consumed by the reader. Quoted text is
 * opaque except for object keys and numeric config strings. Keep newlines for provenance. */
function tokenize(input: string, ext: string, source: boolean) {
  const lua = ext === 'lua'
  const py = ext === 'py' || ext === 'gd'
  const js = /^(?:[cm]?js|[jt]sx?|ts)$/.test(ext)
  const text = input.replace(/\r\n?/g, '\n')
  const tokens: Token[] = []
  const identifier = source ? /[\p{L}_$][\p{L}\p{N}_$]*/uy : /[\p{L}_$][\p{L}\p{N}_$.-]*/uy
  const literal =
    /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|(?:[\d_]+(?:\.[\d_]*)?|\.[\d_]+)(?:[eE][+-]?[\d_]+)?)(?:[uUlL]{1,2}|[fFdDmM])?%?/y
  const longOpen = /\[(={0,32})\[/y
  let pos = 0,
    line = 1,
    start = 0,
    unresolved = 0
  function advance(end: number) {
    for (; pos < end; pos++)
      if (text[pos] === '\n') {
        line++
        start = pos + 1
      }
  }
  function skip(end: string, at: number) {
    const close = text.indexOf(end, at)
    if (close < 0) unresolved++
    advance(close < 0 ? text.length : close + end.length)
  }
  while (pos < text.length) {
    if (tokens.length >= 500000) {
      unresolved++
      break
    }
    const ch = text[pos]!,
      next = text[pos + 1]
    if (/\s/.test(ch)) {
      advance(pos + 1)
      continue
    }
    const loc = { line, col: pos - start }
    if (source && !lua && !py && text.startsWith('/*', pos)) {
      skip('*/', pos + 2)
      continue
    }
    const comment = lua && ch === '-' && next === '-'
    if (lua && (ch === '[' || comment)) {
      longOpen.lastIndex = comment ? pos + 2 : pos
      const match = longOpen.exec(text)
      if (match) {
        if (!comment) tokens.push({ ...loc, v: '', kind: 'quote' })
        skip(']' + match[1] + ']', longOpen.lastIndex)
        continue
      }
    }
    if (
      ch === '#' &&
      !py &&
      !lua &&
      source &&
      text.startsWith('#define', pos) &&
      /\s/.test(text[pos + 7] ?? '')
    ) {
      tokens.push({ ...loc, v: '#define', kind: 'op' })
      pos += 7
      continue
    }
    if (
      comment ||
      (ch === '#' && !lua) ||
      (ch === '/' && next === '/' && !py && !lua) ||
      (!source && ch === ';' && ext !== 'toml')
    ) {
      const end = text.indexOf('\n', pos)
      advance(end < 0 ? text.length : end)
      continue
    }
    if (ch === '"' || ch === "'" || ch === tick) {
      const triple = (py || ext === 'toml' || ext === 'cs') && text.startsWith(ch.repeat(3), pos)
      const closer = triple ? ch.repeat(3) : ch
      const verbatim = ext === 'cs' && text[pos - 1] === '@'
      const begin = pos + closer.length
      let end = begin
      while (end < text.length) {
        if (verbatim && text.startsWith('""', end)) {
          end += 2
          continue
        }
        if (text.startsWith(closer, end)) break
        if (text[end] === '\\' && !verbatim) end += 2
        else end++
      }
      if (end >= text.length) {
        unresolved++
        break
      }
      const v = end - begin > 160 || triple || ch === tick ? '' : text.slice(begin, end)
      tokens.push({ ...loc, v, kind: 'quote' })
      advance(end + closer.length)
      continue
    }
    const previous = tokens.at(-1)?.v
    if (
      js &&
      ch === '/' &&
      (!previous || ['=', ':', '(', ',', 'return', '=>'].includes(previous))
    ) {
      tokens.push({ ...loc, v: '', kind: 'quote' })
      let end = pos + 1,
        inClass = false
      while (end < text.length && text[end] !== '\n') {
        const c = text[end++]
        if (c === '\\') end++
        else if (c === '[') inClass = true
        else if (c === ']') inClass = false
        else if (c === '/' && !inClass) break
      }
      advance(end)
      continue
    }
    identifier.lastIndex = literal.lastIndex = pos
    const word = identifier.exec(text)
    if (word) {
      tokens.push({ ...loc, v: word[0], kind: 'id' })
      pos = identifier.lastIndex
      continue
    }
    const num = literal.exec(text)
    if (num) {
      tokens.push({ ...loc, v: num[0], kind: 'number' })
      pos = literal.lastIndex
      continue
    }
    const pair = text.slice(pos, pos + 2)
    const v = ['==', '!=', '<=', '>=', '=>', ':=', '+=', '-=', '*=', '/=', '::'].includes(pair)
      ? pair
      : ch
    tokens.push({ ...loc, v, kind: 'op' })
    pos += v.length
  }
  return { tokens, unresolved }
}

function numericLiteral(t: Token, source: boolean) {
  if (t.kind === 'quote' && !source) return decimal.test(t.v.replace(/^[+-]/, '')) ? t.v : undefined
  if (t.kind !== 'number' || t.v.length > 96 || /__|^_|_$/.test(t.v)) return
  const text = t.v.replaceAll('_', '')
  if (/^0[xb]/i.test(text)) {
    const n = Number(text.replace(/[ul]{1,2}$/i, ''))
    if (Number.isSafeInteger(n)) return String(n)
    return
  }
  const n = text.replace(/(?:[ul]{1,2}|[fdm])$/i, '')
  return decimal.test(n) && !(source && n.endsWith('%')) ? n : undefined
}

const closing: Record<string, string> = { '[': ']', '{': '}', '(': ')' }
const escapeKey = (s: string) => s.replace(/~/g, '~0').replace(/\//g, '~1')

/** Collect literal candidates only. No evaluation, imports, macro expansion or plugin execution. */
export function scanAssignments(text: string, ext: string, source: boolean, put: Put): number {
  ext = ext.toLowerCase()
  const lex = tokenize(text, ext, source)
  const ts = lex.tokens
  let unresolved = lex.unresolved,
    section = '',
    work = 0
  const op = (i: number) => (ts[i]?.kind === 'op' ? ts[i]!.v : '')
  const key = (i: number) => (ts[i]?.kind === 'id' || ts[i]?.kind === 'quote' ? ts[i]!.v : '')
  const same = (i: number, j: number) => ts[i]?.line === ts[j]?.line
  const boundary = (i: number) =>
    !ts[i] ||
    [',', ';', ')', '}', ']'].includes(op(i)) ||
    (!same(i - 1, i) && !['+', '-', '*', '/', '%', '?', '.'].includes(op(i)))
  function skipExpression(i: number) {
    let level = 0
    for (let j = i; j < ts.length; j++) {
      if (!level && j > i && boundary(j)) return j
      const v = op(j)
      if (closing[v]) level++
      else if (['}', ')', ']'].includes(v)) {
        if (!level) return j
        level--
      }
    }
    return ts.length
  }
  function value(i: number, path: string, field: string, depth: number): number {
    if (++work > 500000 || depth > 48 || path.length > 512) {
      unresolved++
      return skipExpression(i)
    }
    if (ts[i + 1]?.kind === 'quote' && /^(?:@|\$|f|r|u|b|fr|rf)$/i.test(ts[i]?.v ?? '')) i++
    if ([',', ';'].includes(op(i))) {
      unresolved++
      return i
    }
    // C# collection and object initializers, including new int[] { ... }.
    if (ts[i]?.kind === 'id' && ts[i]?.v === 'new') {
      let j = i + 1
      while (
        j < ts.length &&
        j < i + 48 &&
        (ts[j]?.kind === 'id' ||
          ts[j]?.kind === 'number' ||
          ['<', '>', ',', '[', ']', '.'].includes(op(j)))
      )
        j++
      if (op(j) === '(' && op(j + 1) === ')') j += 2
      if (op(j) === '{') i = j
    }
    const close = closing[op(i)]
    if (close) {
      if (close === ')' && ext !== 'py') {
        // A parenthesized expression or argument list is not a constant array.
        const at = ['+', '-'].includes(op(i + 1)) ? i + 2 : i + 1
        if (ts[at]?.kind === 'number' && op(at + 1) === ')' && boundary(at + 2)) {
          value(i + 1, path, field, depth + 1)
          return at + 2
        }
        unresolved++
        return skipExpression(i)
      }
      let j = i + 1,
        index = 0
      while (j < ts.length && op(j) !== close) {
        if ([',', ';'].includes(op(j))) {
          j++
          continue
        }
        if ([')', ']', '}'].includes(op(j))) {
          unresolved++
          return j
        }
        let name = '',
          next = j,
          dictionaryPair = false,
          subscript = ''
        if (key(j) && [':', '=', ':='].includes(op(j + 1))) {
          name = key(j)
          next = j + 2
        } else if (op(j) === '[' && key(j + 1) && op(j + 2) === ']' && op(j + 3) === '=') {
          name = key(j + 1)
          next = j + 4
        } else if (
          op(j) === '[' &&
          ts[j + 1]?.kind === 'number' &&
          op(j + 2) === ']' &&
          op(j + 3) === '='
        ) {
          subscript = '[' + ts[j + 1]!.v + ']'
          next = j + 4
        } else if (ts[j]?.kind === 'number' && op(j + 1) === ':') {
          subscript = '[' + ts[j]!.v + ']'
          next = j + 2
        } else if (
          ext === 'cs' &&
          op(j) === '{' &&
          ts[j + 1]?.kind === 'quote' &&
          op(j + 2) === ','
        ) {
          name = key(j + 1)
          next = j + 3
          dictionaryPair = true
        }
        const child = name
          ? path + '/' + escapeKey(name)
          : path + (subscript || '[' + index++ + ']')
        const end = value(next, child, name || field, depth + 1)
        j = Math.max(j + 1, end)
        if (dictionaryPair && op(j) === '}') j++
      }
      if (j >= ts.length) unresolved++
      return j + 1
    }
    const signed = ['+', '-'].includes(op(i))
    const at = signed ? i + 1 : i,
      token = ts[at]
    if (!token) {
      unresolved++
      return at
    }
    const raw = numericLiteral(token, source)
    if (raw !== undefined && boundary(at + 1)) {
      put(path, field, (signed ? op(i) : '') + raw, token.line, source)
      return at + 1
    }
    if (token.kind !== 'quote' && (source || token.kind === 'number')) unresolved++
    return skipExpression(i)
  }

  for (let i = 0; i < ts.length; i++) {
    const t = ts[i]!,
      first = !i || !same(i - 1, i)
    if (!source && first && op(i) === '[') {
      let j = i + 1
      while (same(j, i)) j++
      section =
        ts
          .slice(i, j)
          .map((v) => v.v)
          .join('') + '/'
      i = j - 1
      continue
    }
    if (
      source &&
      ['return', 'default'].includes(t.v) &&
      t.kind === 'id' &&
      ['{', '['].includes(op(i + 1))
    ) {
      i = value(i + 1, t.v + '@' + t.line, t.v, 0) - 1
      continue
    }
    if (!key(i)) continue
    const names = [t]
    let j = i + 1
    if (['py', 'lua', 'gd'].includes(ext)) {
      while (names.length < 128 && op(j) === ',' && ts[j + 1]?.kind === 'id' && same(i, j + 1)) {
        names.push(ts[j + 1]!)
        j += 2
      }
    }
    if (source && op(j) === ':') {
      // A typed local declaration (TS, GDScript or Python). Do not read type literals.
      let k = j + 1
      while (
        k < j + 40 &&
        same(i, k) &&
        (ts[k]?.kind === 'id' || ['.', '[', ']', '<', '>', ',', '|', '?'].includes(op(k)))
      )
        k++
      if (op(k) === '=' || op(k) === ':=') j = k
    }
    if (ext === 'cs' && op(j) === '{' && ts[j + 1]?.v === 'get') {
      let k = j + 1
      while (k < j + 16 && k < ts.length && op(k) !== '}') k++
      if (op(k) === '}' && op(k + 1) === '=') j = k + 1
    }
    if (op(i - 1) === '#define') j = i + 1
    else if (op(j) === '=' || op(j) === ':=' || (!source && op(j) === ':')) j++
    else continue
    for (const [k, name] of names.entries()) {
      if (k > 0 && op(j) !== ',') {
        unresolved++
        continue
      }
      if (k > 0) j++
      let prefix = ''
      if (source)
        for (let n = i - 2; n >= 0 && op(n + 1) === '.' && key(n) && prefix.length < 512; n -= 2)
          prefix = escapeKey(key(n)) + '/' + prefix
      const path = section + prefix + escapeKey(name.v) + '@' + name.line + '.' + name.col
      if (!ts[j] || (!source && !same(i, j))) {
        unresolved++
        break
      }
      j = value(j, path, name.v, 0)
    }
    i = Math.max(i, j - 1)
  }
  return unresolved
}
