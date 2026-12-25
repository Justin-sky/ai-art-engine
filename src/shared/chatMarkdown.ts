/**
 * 对话气泡 Markdown 渲染。
 *
 * 纯字符串进出、不依赖 DOM，因此可以在 node 环境的单测里直接跑；渲染层只负责把结果塞进气泡，
 * 解析与安全策略都收敛在这里。
 *
 * 几条必须守住的约定：
 * - **各 renderer 拿到的 token 文本都是未转义的原文**（text / code / codespan / image 皆如此），
 *   所以每个 renderer 都要自己转义，漏一处就等于把模型输出的 `<` 当标签用；
 * - 原始 HTML 一律丢弃：marked 默认会把 `<script>` / `<img onerror=…>` 原样透传；
 * - 链接只放行 http(s) / mailto，且**先做实体解码再判协议**（挡 `java&#115;cript:` 这类写法）；
 * - 图片一律走 `img[data-src]` 管线，真实 URL 由渲染层解析，不接受模型给定的 src；
 * - 内联 `@路径` / `@image:路径` 沿用既有语义：图片出卡片，其它出文本 chip。
 */
import { Marked, type Tokens } from 'marked'
import { chatFileSpans, chatFileTarget, type ChatFileReference } from './chatFileReferences'

/** 代码块复制按钮图标：默认复制，`.copied` 时由 CSS 换成对勾 */
const COPY_ICON =
  '<svg class="md-icon-copy" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">' +
  '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor"></rect>' +
  '<path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" fill="none" stroke="currentColor"></path>' +
  '</svg>'
const DONE_ICON =
  '<svg class="md-icon-done" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">' +
  '<path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path>' +
  '</svg>'

export interface ChatMarkdownLabels {
  /** 代码块复制按钮的 title / aria-label；渲染器不含界面文案，由调用方按当前语言传入 */
  copyCode: string
  /** Turn local references into actions when the host provides a file preview. */
  previewFiles?: boolean
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|avif|svg|ico)$/i
/**
 * 内联引用写法：`@路径` / `@image: 路径`（与输入区 @ 选择器一致）。
 * 相对路径不含空白；本地绝对路径（盘符 / 根路径开头）允许空白，到第一个后面紧跟边界的扩展名即止，
 * 以便会话工程与媒体所在工程不一致时写入的 `@C:/Users/John Doe/x.png` 仍能识别为图片卡片。
 * 字符类里的引号用 \x22 / \x27 书写，避免硬编码中文巡检脚本把正则里的引号误判为字符串起点。
 */
const INLINE_REF =
  /@(?:(image:)\s*)?((?:[A-Za-z]:[\\/]|\/)[^\r\n\x22\x27<>|]*?\.[A-Za-z0-9]{1,8}(?=$|[\s）)】\]”\x22\x27，、。；：,;:!?#])|[^\s@]+)/g
/** Markdown 里出现 `<` 时，只有这些协议允许生成可点击链接 */
const SAFE_HREF = /^(https?:\/\/|mailto:)/i
/** 属性值统一用双引号包裹，转义只需补 `"` */
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'"
}

export function escapeChatText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 属性值：先 HTML 转义再补引号，避免路径里的引号越出属性边界 */
function attrValue(value: string): string {
  return escapeChatText(value).replace(/"/g, '&quot;')
}

/** 扩展名判断是否为图片（内联引用与 md 图片都据此决定是否出卡片） */
export function isImageLikePath(path: string): boolean {
  return IMAGE_EXT.test(path)
}

/** 带协议的远端地址：图片卡片只认工程内 / 本地文件路径，远端地址留给文本形态 */
function isRemoteUrl(path: string): boolean {
  if (/^[A-Za-z]:[\\/]/.test(path)) return false // Windows 盘符不是协议
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(path) || /^data:/i.test(path)
}

/** 图片卡片：src 交给渲染层的 data-src 管线解析，失败时由指令回退成文本 chip */
function imageCard(path: string, name: string): string {
  const label = name.trim() || (path.split('/').pop() ?? path)
  return (
    `<span class="chat-msg-card">` +
    `<img data-src="${attrValue(path)}" alt="${attrValue(label)}">` +
    `<span class="chat-msg-card-name">${escapeChatText(label)}</span>` +
    `</span>`
  )
}

/** 把未转义文本里的内联 `@路径` 换成卡片 / chip，其余部分照常转义 */
function substituteInlineRefs(text: string): string {
  let out = ''
  let last = 0
  INLINE_REF.lastIndex = 0
  for (let match = INLINE_REF.exec(text); match; match = INLINE_REF.exec(text)) {
    const [full, prefix, raw] = match
    const path = (raw ?? '').replace(/\\/g, '/')
    out += escapeChatText(text.slice(last, match.index))
    out += isImageLikePath(path)
      ? imageCard(path, path.split('/').pop() ?? path)
      : `<span class="inline-ref">@${escapeChatText(prefix ?? '')}${escapeChatText(raw ?? '')}</span>`
    last = match.index + full.length
  }
  return out + escapeChatText(text.slice(last))
}

/** 数字 / 命名实体解码：只用于链接协议判定，解码结果不会进入输出 */
function decodeHrefEntities(href: string): string {
  return href
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => codePointToString(parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_m, dec: string) => codePointToString(Number(dec)))
    .replace(/&([a-z]+);?/gi, (_m, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? '')
}

function codePointToString(codePoint: number): string {
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return ''
  try {
    return String.fromCodePoint(codePoint)
  } catch {
    return ''
  }
}

/**
 * 是否允许生成为可点击链接：先实体解码、再去掉空白与控制字符，
 * 然后只认 http(s) / mailto —— 挡 `JaVaScRiPt:`、`java&#115;cript:`、`java\nscript:` 等写法。
 */
function isSafeHref(href: string): boolean {
  const decoded = decodeHrefEntities(href).replace(/[\s\u0000-\u001f]/g, '')
  return SAFE_HREF.test(decoded)
}

/** 解析器按文案缓存：renderer 闭包捕获 labels，语言切换时才重建 */
let cachedParser: (ChatMarkdownLabels & { parser: Marked }) | null = null

function previewButton({ path, range }: ChatFileReference, label: string, inline = false): string {
  const lines = range ? ` data-line-start="${range.start}" data-line-end="${range.end}"` : ''
  const location = range ? `:${range.start}${range.end !== range.start ? '-' + range.end : ''}` : ''
  const attrs = `class="md-file-ref" data-chat-file="${attrValue(path)}"${lines} title="${attrValue(path + location)}"`
  // A button is an atomic box. Long source paths must be able to wrap along with
  // the surrounding text so the next comma and line range stay on the same line.
  return inline
    ? `<span role="button" tabindex="0" ${attrs}>${label}</span>`
    : `<button type="button" ${attrs}>${label}</button>`
}

function renderFileSpans(text: string, inlineCode: boolean): string {
  const render = inlineCode ? escapeChatText : substituteInlineRefs
  let out = ''
  let last = 0
  for (const span of chatFileSpans(text, inlineCode)) {
    out += render(text.slice(last, span.from))
    const label = escapeChatText(text.slice(span.from, span.to)).replace(/[/\\]/g, '$&<wbr>')
    out += previewButton(span, label, true)
    last = span.to
  }
  return out + render(text.slice(last))
}

function parserFor(labels: ChatMarkdownLabels): Marked {
  if (
    cachedParser?.copyCode === labels.copyCode &&
    cachedParser.previewFiles === labels.previewFiles
  )
    return cachedParser.parser
  let inLink = false
  const parser = new Marked({
    gfm: true,
    // 对话场景按「单个换行即换行」更贴近模型的书写习惯
    breaks: true,
    renderer: {
      // 原始 HTML 一律丢弃：气泡里不需要内联 HTML，而模型输出不可信
      html: () => '',
      text(token: Tokens.Text | Tokens.Escape) {
        // 紧凑列表的 text 包含行内子节点。只对叶文本做转义和 @ 引用替换。
        if (token.type === 'text' && token.tokens) return this.parser.parseInline(token.tokens)
        return labels.previewFiles && !inLink
          ? renderFileSpans(token.text, false)
          : substituteInlineRefs(token.text)
      },
      codespan({ text }: Tokens.Codespan) {
        const content =
          labels.previewFiles && !inLink ? renderFileSpans(text, true) : escapeChatText(text)
        return `<code class="md-code-inline">${content}</code>`
      },
      code({ text, lang }: Tokens.Code) {
        const language = (lang ?? '').trim().split(/\s+/)[0] ?? ''
        const label = attrValue(labels.copyCode)
        return (
          '<div class="md-code">' +
          '<div class="md-code-bar">' +
          `<span class="md-code-lang">${escapeChatText(language)}</span>` +
          `<button type="button" class="md-code-copy" data-copy-code title="${label}" aria-label="${label}">` +
          COPY_ICON +
          DONE_ICON +
          '</button>' +
          '</div>' +
          `<pre class="md-pre"><code>${escapeChatText(text)}</code></pre>` +
          '</div>'
        )
      },
      link({ href, tokens }: Tokens.Link) {
        // 子 token 走本实例的 renderer，因此文本照常转义（this.parser 由 marked 注入）
        let label: string
        inLink = true
        try {
          label = this.parser.parseInline(tokens)
        } finally {
          inLink = false
        }
        if (!isSafeHref(href)) {
          const file = labels.previewFiles && chatFileTarget(href)
          return file ? previewButton(file, label) : label
        }
        return (
          `<a class="md-link" href="${attrValue(href)}" target="_blank" rel="noopener noreferrer">` +
          `${label}</a>`
        )
      },
      image({ href, text }: Tokens.Image) {
        const path = href.replace(/\\/g, '/')
        if (isImageLikePath(path) && !isRemoteUrl(path)) return imageCard(path, text ?? '')
        return escapeChatText(text || path)
      }
    }
  })
  cachedParser = { ...labels, parser }
  return parser
}

/**
 * 过滤 DeepSeek / OpenAI 兼容网关偶发漏入文本流的原始 DSML 工具调用标签
 *（含全角 `｜` 与半角 `|`、带空格的 `< | DSML | calls>` / `<｜DSML｜function_calls>` 及未闭合流式尾部）。
 */
const CHAT_DSML_BLOCK_RE =
  /<\s*[\uff5c|]\s*DSML\s*[\uff5c|]\s*(?:function_calls|calls)\b[^>]*>[\s\S]*?<\s*\/\s*[\uff5c|]\s*DSML\s*[\uff5c|]\s*(?:function_calls|calls)\s*>/gi
const CHAT_DSML_TAIL_RE =
  /<\s*[\uff5c|]\s*DSML\s*[\uff5c|]\s*(?:function_calls|calls|invoke|parameter)\b[\s\S]*$/i
const CHAT_DSML_TAG_RE = /<\s*\/?\s*[\uff5c|]\s*DSML\s*[\uff5c|][^>]*>/gi
const CHAT_DSML_PARTIAL_END_RE =
  /<\s*(?:[\uff5c|]\s*(?:D(?:S(?:M(?:L(?:\s*[\uff5c|]\s*[a-z_]*)?)?)?)?)?)?$/i

export function stripChatDsmlMarkup(text: string): string {
  if (!text) return ''
  if (!/DSML/i.test(text) && !CHAT_DSML_PARTIAL_END_RE.test(text)) return text
  const cleaned = text
    .replace(CHAT_DSML_BLOCK_RE, '')
    .replace(CHAT_DSML_TAIL_RE, '')
    .replace(CHAT_DSML_TAG_RE, '')
    .replace(CHAT_DSML_PARTIAL_END_RE, '')
    .trimEnd()
  if (cleaned.trim() !== '') return cleaned
  // 若历史旧消息整条只有 DSML 工具调用（无前置正文），折叠为简洁内联工具标签，避免露出原始 XML 或空泡
  const invokeNames: string[] = []
  const invokeNameRe =
    /<\s*[\uff5c|]\s*DSML\s*[\uff5c|]\s*invoke\b[^>]*?\bname\s*=\s*(?:\x22([^\x22]+)\x22|\x27([^\x27]+)\x27|([^\s>]+))/gi
  for (let m = invokeNameRe.exec(text); m; m = invokeNameRe.exec(text)) {
    const raw = (m[1] ?? m[2] ?? m[3] ?? '').trim()
    if (!raw) continue
    const shortName = raw.replace(/^mcp__(?:studio|blender|ext-[^_]+)__/, '')
    if (!invokeNames.includes(shortName)) invokeNames.push(shortName)
  }
  if (invokeNames.length > 0) {
    return invokeNames.map((n) => `\`⚡ ${n}\``).join(' ')
  }
  return ''
}

/** 结果缓存：同一段文本会被多次渲染（状态变化、切会话重挂载），流式期间每帧文本都不同，不做长时间留存 */
let cachedHtml: { key: string; html: string } | null = null

/** 助手气泡：完整 Markdown 渲染（自动剥离原始 DSML 工具标记） */
export function renderChatMarkdown(
  text: string,
  labels: ChatMarkdownLabels = { copyCode: 'Copy' }
): string {
  const sanitized = stripChatDsmlMarkup(text)
  if (!sanitized) return ''
  const key = `${labels.previewFiles ? 1 : 0}\u0000${labels.copyCode}\u0000${sanitized}`
  if (cachedHtml?.key === key) return cachedHtml.html
  const html = parserFor(labels).parse(sanitized) as string
  cachedHtml = { key, html }
  return html
}

/** 纯文本气泡（用户输入 / 状态行 / 提问卡）：只转义 + 高亮内联引用，不做 Markdown 解析 */
export function renderInlineChatRefs(text: string): string {
  return substituteInlineRefs(text)
}
