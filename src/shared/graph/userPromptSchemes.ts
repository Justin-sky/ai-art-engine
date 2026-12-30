/**
 * 各生成/工具节点的默认用户提示词方案（指令为空时的 fallback）。
 * 改文案只改本文件；执行与预览通过 build*Prompt 读取。
 */

function isEnglishLocale(locale?: string): boolean {
  return locale === 'en-US' || (locale?.startsWith('en') ?? false)
}

function pickByLocale(locale: string | undefined, en: string, zh: string): string {
  return isEnglishLocale(locale) ? en : zh
}

function buildOrDefault(
  instruction: string,
  locale: string | undefined,
  fallback: (locale?: string) => string
): string {
  const trimmed = instruction.trim()
  return trimmed || fallback(locale)
}

// ——— 剧本 ———

export const DEFAULT_SCREENPLAY_USER_PROMPT_EN =
  'Please write a complete, readable story screenplay in plain text (no Markdown). Start with a Title: line, then the body.'

export const DEFAULT_SCREENPLAY_USER_PROMPT_ZH =
  '请用纯文本创作一个完整、可读的故事剧本（不要使用 Markdown）。第一行写「剧本名：…」，空一行后再写正文。'

export function defaultScreenplayUserPrompt(locale?: string): string {
  return pickByLocale(locale, DEFAULT_SCREENPLAY_USER_PROMPT_EN, DEFAULT_SCREENPLAY_USER_PROMPT_ZH)
}

/** 最终用户提示词：仅生成指令（已展开 @），不自动拼接上游/本节点正文 */
export function buildScreenplayPrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultScreenplayUserPrompt)
}

// ——— 小说大纲 ———

export const DEFAULT_NOVEL_OUTLINE_USER_PROMPT_EN =
  'Based on the connected numerical progression system, worldbuilding, and plot premise, design a comprehensive Novel World Bible, Character Roster, Volume Architecture, and Chapter-by-Chapter Detailed Outline (with per-chapter plot beats, realm/resource anchors, and cliffhanger hooks) to guide downstream chapter nodes.'

export const DEFAULT_NOVEL_OUTLINE_USER_PROMPT_ZH =
  '请根据上游连接的数值成长体系、世界观构想与核心梗概，创作一份结构严密的【小说总纲与分章细纲】（含小说名、核心世界观宪法、主要人物档案、分卷架构及逐章细纲：每章核心冲突、爽点卡点、境界/底牌锚点与章末断章钩子），供下游各章小说节点按马尔可夫链逐章扩写正文。' // cjk-ok

export function defaultNovelOutlineUserPrompt(locale?: string): string {
  return pickByLocale(
    locale,
    DEFAULT_NOVEL_OUTLINE_USER_PROMPT_EN,
    DEFAULT_NOVEL_OUTLINE_USER_PROMPT_ZH
  )
}

export function buildNovelOutlinePrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultNovelOutlineUserPrompt)
}

// ——— 创建小说 ———

export const DEFAULT_NOVEL_USER_PROMPT_EN =
  'Based on the connected novel outline, character progression numerical system, and previous chapter Markov state, write the current chapter full narrative prose (3000+ words) with vivid scene beats and a sharp cliffhanger hook.'

export const DEFAULT_NOVEL_USER_PROMPT_ZH =
  '请结合上游接入的【小说大纲】、【数值成长体系】与【上一章马尔可夫状态锚点】，严格按本章细纲与单章数值配额锁，创作本章 3000+ 字跌宕饱满的小说正文（含四拍场景细节与章末强悬念钩子）。' // cjk-ok

export function defaultNovelUserPrompt(locale?: string): string {
  return pickByLocale(locale, DEFAULT_NOVEL_USER_PROMPT_EN, DEFAULT_NOVEL_USER_PROMPT_ZH)
}

export function buildNovelPrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultNovelUserPrompt)
}

// ——— 图片 ———

export const DEFAULT_IMAGE_USER_PROMPT_EN =
  'Please generate the image according to the creative brief.'

export const DEFAULT_IMAGE_USER_PROMPT_ZH = '请根据创作意图生成图片。'

export function defaultImageUserPrompt(locale?: string): string {
  return pickByLocale(locale, DEFAULT_IMAGE_USER_PROMPT_EN, DEFAULT_IMAGE_USER_PROMPT_ZH)
}

export function buildImagePrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultImageUserPrompt)
}

export const IMAGE_TRANSPARENT_BG_PROMPT_EN =
  'Isolated subject centered on a flat, uniform solid-color background with clean margins around the edges, no background clutter, no cast shadows, no ambient gradients, and strictly no checkerboard pattern.'

export const IMAGE_TRANSPARENT_BG_PROMPT_ZH =
  '主体独立居中，纯色均匀平涂背景，四周留出干净边缘，无背景杂物、无地面投影、无环境渐变、严禁绘制灰白棋盘格纹理。' // cjk-ok

export const IMAGE_NATIVE_TRANSPARENT_BG_PROMPT_EN =
  'Isolated subject centered on a true transparent background (RGBA alpha channel) with clean edges, no background clutter, no cast shadows, no ambient gradients, and strictly no drawn checkerboard pattern.'

export const IMAGE_NATIVE_TRANSPARENT_BG_PROMPT_ZH =
  '主体独立居中，原生透明背景（RGBA 透明通道），四周留出干净边缘，无背景杂物、无地面投影、无环境渐变、严禁绘制灰白棋盘格纹理。' // cjk-ok

const NATIVE_TRANSPARENT_IMAGE_MODEL_RE =
  /gpt-image|chatgpt-image|recraft[-_]?v?[34]|layer[-_]?diffuse|transparent/i

/**
 * 判断生图模型是否原生支持直接生成带透明通道（RGBA）的透明图：
 * - 命中原生透明生图模型族（如 `gpt-image-1` / `gpt-image-2` / `chatgpt-image` / `recraft-v3` 等）；
 * - 或模型能力表中显式声明 `transparent_background: true` / `supported_parameters.background.values` 含 `'transparent'`。
 * 原生透明生图模型由模型直接输出透明 PNG，严禁在出图后再用本地 YOLO 实例分割做二次抠图处理。
 */
export function supportsNativeTransparentImageModel(
  modelId?: string | null,
  capabilities?: unknown
): boolean {
  const id = (modelId ?? '').trim()
  if (id && NATIVE_TRANSPARENT_IMAGE_MODEL_RE.test(id)) {
    return true
  }
  if (capabilities && typeof capabilities === 'object') {
    const rec = capabilities as Record<string, unknown>
    if (rec.transparent_background === true || rec.transparentBackground === true) {
      return true
    }
    const params = rec.supported_parameters as Record<string, unknown> | undefined
    const bgParam = params?.background as { values?: unknown } | undefined
    if (Array.isArray(bgParam?.values) && bgParam.values.includes('transparent')) {
      return true
    }
  }
  return false
}

const EXPLICIT_OPAQUE_BG_RE =
  /非透明背景|不透明背景|不要透明背景|不抠除背景|带完整背景|保留原背景|保留背景|实景背景|场景背景|环境背景|360\s*全景|全景氛围|\b(?:non-transparent\s+background|opaque\s+background|no\s+transparent\s+background|keep\s+(?:the\s+)?background|with\s+(?:a\s+)?full\s+background|detailed\s+(?:scene|environment)\s+background|360\s*panorama|equirectangular)\b/i // cjk-ok

/**
 * 判断提示词是否明确要求「非透明/带完整场景背景」：
 * 生图与 UI 生成默认开启透明背景，仅当节点显式设置 `generateTransparentBg: false` 或提示词明确要求非透明背景时跳过透明抠底。
 */
export function isExplicitOpaqueBgPrompt(prompt: string): boolean {
  const trimmed = prompt.trim()
  if (!trimmed) return false
  return EXPLICIT_OPAQUE_BG_RE.test(trimmed)
}

export function appendImageTransparentBgPrompt(
  prompt: string,
  locale?: string,
  options?: { nativeTransparentModel?: boolean }
): string {
  const suffix = options?.nativeTransparentModel
    ? pickByLocale(
        locale,
        IMAGE_NATIVE_TRANSPARENT_BG_PROMPT_EN,
        IMAGE_NATIVE_TRANSPARENT_BG_PROMPT_ZH
      )
    : pickByLocale(locale, IMAGE_TRANSPARENT_BG_PROMPT_EN, IMAGE_TRANSPARENT_BG_PROMPT_ZH)
  const base = prompt.trim()
  if (!base) return suffix
  if (isExplicitOpaqueBgPrompt(base)) return base
  if (
    base.includes(IMAGE_TRANSPARENT_BG_PROMPT_ZH) ||
    base.includes(IMAGE_TRANSPARENT_BG_PROMPT_EN) ||
    base.includes(IMAGE_NATIVE_TRANSPARENT_BG_PROMPT_ZH) ||
    base.includes(IMAGE_NATIVE_TRANSPARENT_BG_PROMPT_EN) ||
    base.includes('单一均匀纯色平涂背景') || // cjk-ok
    base.includes('flat uniform solid-color exterior background') ||
    base.includes('RGBA 透明通道') || // cjk-ok
    base.includes('RGBA alpha channel')
  ) {
    return options?.nativeTransparentModel ? rewriteTransparentBgPromptForNativeModel(base) : base
  }
  return `${base}\n\n${suffix}`
}

/**
 * 当节点未显式指定模型、执行期由 facade 解析到原生支持透明图的模型（如默认模型为 gpt-image-1）时，
 * 将此前附加的「纯色均匀平涂背景」提示词自动替换为「原生透明背景（RGBA 透明通道）」。
 */
export function rewriteTransparentBgPromptForNativeModel(prompt: string): string {
  return prompt
    .replace(IMAGE_TRANSPARENT_BG_PROMPT_ZH, IMAGE_NATIVE_TRANSPARENT_BG_PROMPT_ZH)
    .replace(IMAGE_TRANSPARENT_BG_PROMPT_EN, IMAGE_NATIVE_TRANSPARENT_BG_PROMPT_EN)
}

// ——— 视频 ———

export const DEFAULT_VIDEO_USER_PROMPT_EN =
  'Please generate the video according to the creative brief.'

export const DEFAULT_VIDEO_USER_PROMPT_ZH = '请根据创作意图生成视频。'

export function defaultVideoUserPrompt(locale?: string): string {
  return pickByLocale(locale, DEFAULT_VIDEO_USER_PROMPT_EN, DEFAULT_VIDEO_USER_PROMPT_ZH)
}

export function buildVideoPrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultVideoUserPrompt)
}

// ——— 声音 ———

export const DEFAULT_TIMBRE_USER_PROMPT_EN =
  'Please generate the audio / speech audio according to the brief.'

export const DEFAULT_TIMBRE_USER_PROMPT_ZH = '请根据创作意图生成声音。'

export function defaultTimbreUserPrompt(locale?: string): string {
  return pickByLocale(locale, DEFAULT_TIMBRE_USER_PROMPT_EN, DEFAULT_TIMBRE_USER_PROMPT_ZH)
}

export function buildVoicePrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultTimbreUserPrompt)
}

// ——— 音效 ———

/**
 * 音效的用户提示词兜底。
 *
 * 与「声音」分开写：音效端点要的是**非人声的声音描述**，而『请根据创作意图生成声音』
 * 在音效场景下会被读成「生成一段人声」。有指令时仍以指令为准（见 `buildSoundEffectPrompt`）。
 */
export const DEFAULT_SOUND_EFFECT_USER_PROMPT_EN =
  'Generate the described non-speech sound effect (material, action, space, duration).'

export const DEFAULT_SOUND_EFFECT_USER_PROMPT_ZH =
  '生成所描述的音效（材质、动作、空间、时长），不要人声。' // cjk-ok（提示词模板：双语数据，随技能/SKILL 快照进入模型提示词）

export function defaultSoundEffectUserPrompt(locale?: string): string {
  return pickByLocale(
    locale,
    DEFAULT_SOUND_EFFECT_USER_PROMPT_EN,
    DEFAULT_SOUND_EFFECT_USER_PROMPT_ZH
  )
}

export function buildSoundEffectPrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultSoundEffectUserPrompt)
}

// ——— 提示词优化 ———

export const DEFAULT_OPTIMIZE_USER_PROMPT_EN =
  'Please optimize the prompt for clarity and model readiness.'

export const DEFAULT_OPTIMIZE_USER_PROMPT_ZH = '请优化提示词，使其更清晰、更适合模型执行。'

export function defaultOptimizeUserPrompt(locale?: string): string {
  return pickByLocale(locale, DEFAULT_OPTIMIZE_USER_PROMPT_EN, DEFAULT_OPTIMIZE_USER_PROMPT_ZH)
}

export function buildOptimizePrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultOptimizeUserPrompt)
}

// ——— 图片反推提示词 ———

export const DEFAULT_TO_PROMPT_USER_PROMPT_EN =
  'Generate a structured Chinese prompt from the image, covering subject, environment, lighting, camera language, and style keywords.'

export const DEFAULT_TO_PROMPT_USER_PROMPT_ZH =
  '根据图片生成结构化中文提示词，包括主体描述、环境、光影、镜头语言、风格关键词。'

export function defaultToPromptUserPrompt(locale?: string): string {
  return pickByLocale(locale, DEFAULT_TO_PROMPT_USER_PROMPT_EN, DEFAULT_TO_PROMPT_USER_PROMPT_ZH)
}

export function buildToPromptUserPrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultToPromptUserPrompt)
}

// ——— 世界元素提取 ———

export const DEFAULT_WORLD_EXTRACT_USER_PROMPT_EN =
  'Extract a reusable visual catalog from the text and output ONLY the JSON object required by the system prompt (characters / scenes / props / weapons). First distill a detailed visual-style brief from the screenplay (genre, era, medium, palette, lighting, texture)—do NOT force UE5 / photoreal defaults. Hard framing rules: characters = front design sheet on plain background (no environment); scenes = empty of people; props/weapons = object-only product shots on plain background (no scenery). Appearance + materials + lighting + script-derived style—not plot summaries.'

export const DEFAULT_WORLD_EXTRACT_USER_PROMPT_ZH =
  '请从文本提取可复用的视觉元素目录，并仅输出系统提示词要求的 JSON 对象（characters / scenes / props / weapons）。先根据剧本提炼详细视觉风格简报（类型、时代、媒介、色板、光影、纹理）——禁止强制套用 UE5 / 真人写实默认。硬性构图：角色=正面设定照+纯色背景（无环境）；场景=空无一人；道具/武器=纯色底产品照（无场景）。写外观、材质、光影与剧本风格——不要写成剧情摘要。'

export function defaultWorldExtractUserPrompt(locale?: string): string {
  return pickByLocale(
    locale,
    DEFAULT_WORLD_EXTRACT_USER_PROMPT_EN,
    DEFAULT_WORLD_EXTRACT_USER_PROMPT_ZH
  )
}

export function buildWorldExtractPrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultWorldExtractUserPrompt)
}

// ——— 场拆解 ———

export const DEFAULT_BEAT_SPLIT_USER_PROMPT_EN =
  'Decompose the screenplay into beats and output ONLY the JSON array required by the system prompt. Work at scene/beat level, cover the whole story in order, use beat- ids, fill the new time/location/action/conflict/atmosphere fields, and keep 已审核 beats unchanged.'

export const DEFAULT_BEAT_SPLIT_USER_PROMPT_ZH =
  '请将剧本拆解为场，并仅输出系统提示词要求的 JSON 数组。按故事顺序覆盖全文，使用 beat- id，完整填写时间、地点、核心动作、冲突与目标、氛围与声音等新字段；已审核场原样保留。'

export function defaultBeatSplitUserPrompt(locale?: string): string {
  return pickByLocale(locale, DEFAULT_BEAT_SPLIT_USER_PROMPT_EN, DEFAULT_BEAT_SPLIT_USER_PROMPT_ZH)
}

export function buildBeatSplitPrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultBeatSplitUserPrompt)
}

// ——— 帧动画序列图 ———

export const DEFAULT_FRAME_ANIM_GEN_USER_PROMPT_EN =
  'Based on the existing content (upstream inputs and @ references), expand and organize it into a complete 2D frame-animation sequence description: a character/subject performs one continuous action; frames are ordered left to right then top to bottom in equal cells, identical look and art style across all frames, only the pose changes; clean output, no extra decoration.'

export const DEFAULT_FRAME_ANIM_GEN_USER_PROMPT_ZH =
  '根据现有内容（上游输入与 @ 引用）扩写、整理为完整的 2D 帧动画序列描述：角色/主体执行一个连贯动作，帧序从左到右、从上到下排布成等尺寸格子，所有帧外观与画风完全一致、仅动作变化；画面干净，不加多余装饰。'

export function defaultFrameAnimGenUserPrompt(locale?: string): string {
  return pickByLocale(
    locale,
    DEFAULT_FRAME_ANIM_GEN_USER_PROMPT_EN,
    DEFAULT_FRAME_ANIM_GEN_USER_PROMPT_ZH
  )
}

export function buildFrameAnimGenPrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultFrameAnimGenUserPrompt)
}

// ——— 3D 模型生成 ———

export const DEFAULT_MODEL3D_USER_PROMPT_EN =
  'Generate a 3D model according to the brief (text and/or reference images).'

export const DEFAULT_MODEL3D_USER_PROMPT_ZH = '根据创作意图（文本和/或参考图）生成 3D 模型。'

export function defaultModel3dUserPrompt(locale?: string): string {
  return pickByLocale(locale, DEFAULT_MODEL3D_USER_PROMPT_EN, DEFAULT_MODEL3D_USER_PROMPT_ZH)
}

export function buildModel3dPrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultModel3dUserPrompt)
}

// ——— 空间世界生成（World Labs Marble）———

export const DEFAULT_WORLD_MODEL_USER_PROMPT_EN =
  'Generate an explorable 3D world according to the brief (text and/or reference images).'

export const DEFAULT_WORLD_MODEL_USER_PROMPT_ZH =
  '根据创作意图（文本和/或参考图）生成可漫游的 3D 世界。'

export function defaultSpatialWorldUserPrompt(locale?: string): string {
  return pickByLocale(
    locale,
    DEFAULT_WORLD_MODEL_USER_PROMPT_EN,
    DEFAULT_WORLD_MODEL_USER_PROMPT_ZH
  )
}

export function buildSpatialWorldPrompt(instruction: string, locale?: string): string {
  return buildOrDefault(instruction, locale, defaultSpatialWorldUserPrompt)
}
