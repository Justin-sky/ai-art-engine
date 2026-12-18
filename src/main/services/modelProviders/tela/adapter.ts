import { randomUUID } from 'crypto'
import axios from 'axios'
import type {
  CatalogModel,
  GenerateImageInput,
  GenerateImageResult,
  GenerateSpeechInput,
  GenerateSpeechResult,
  GenerateTextInput,
  GenerateTextResult,
  GenerateVideoInput,
  GenerateVideoJob,
  GenerateVideoInputReference,
  ModelModality,
  ModelProviderInstance
} from '@shared/modelProvider'
import {
  minimaxH3NativeSize,
  sizeFromAspectRatio
} from '@shared/modelProviders/comfyui/injectWorkflow'
import type { ModelProviderAdapter, VideoPollResult } from '../types'
import { PROVIDER_ERRORS } from '../catalog'
import { fail, defErr, defErrSimple, formatBi } from '@shared/errors/appError'
import { createProviderHttpClient, readHttpError, sleep, trimBaseUrl } from '../http'

/**
 * Tela Studio 算力节点适配器（MiniMax H3 生图 / 生视频）。
 *
 * 协议：Tela Studio 内置的局域网 MCP 服务（FastAPI，默认 `http://127.0.0.1:17890`）：
 * - `POST /mcp`：JSON-RPC 2.0 `tools/call`，Bearer token 鉴权（就是设置里的 API Key），
 *   无需 initialize / session 握手，直接 tools/call 即可（实测 HTTP 200）。
 * - `GET /artifacts/{kind}/{rel}`：产物下载，同样要 Bearer（所以图片结果必须适配器
 *   自己带鉴权下载回 data URL——门面 generateImageAsset 对远程 URL 是裸 axios 无鉴权）。
 *
 * 工具面（studio/mcp_server.py）：
 * - `get_capabilities` → { checkpoints: string[]（含 .safetensors 后缀的文件名）,
 *   has_h3_image_dit, ready_for_image, ready_for_video, ... }
 * - `upload_media` { filename, content_base64 } → { media_id: 'upload:<name>' }（≤64MB）
 * - `submit_image` / `submit_video` → { ok, queued, task_ids: string[] }（批量每任务一个 id）
 * - `get_task_status` { task_id } → { status: done|failed|canceled|..., artifact_path, error, ... }
 *
 * checkpoint 参数必须传**完整文件名**（solver_guards 按扫描文件名匹配），目录 id 直接用
 * get_capabilities 返回的文件名，不做截断。
 */

// ── 常量 ──────────────────────────────────────────────────────────────
const TELA_NAME = { zh: 'Tela', en: 'Tela' }
const TELA_MCP_PATH = '/mcp'
const TELA_RPC_TIMEOUT_MS = 120_000
/** 上传参考图：64MB base64 走本地回环，给足余量 */
const TELA_UPLOAD_TIMEOUT_MS = 180_000
const TELA_IMAGE_POLL_INTERVAL_MS = 4_000
const TELA_IMAGE_TIMEOUT_MS = 30 * 60_000
/** submit_image 的 ref_media_ids 服务端截前 9（model_env_ops.py） */
const TELA_IMAGE_MAX_REFS = 9
/** submit_video 的 ref_media_ids 服务端截前 26（16 视频 + 9 图 + 1 音） */
const TELA_VIDEO_MAX_REFS = 26
/** Tela 原生支持的画幅（其余走 aspect=custom + size） */
const TELA_STANDARD_ASPECTS = new Set(['1:1', '9:16', '16:9', '21:9', '3:4'])

// ── 本文件错误条目 ────────────────────────────────────────────────────
const E_TELA_RPC = defErr<{ detail: string }>(
  'provider.tela.rpcFailed',
  ({ detail }) => `Tela 算力节点调用失败：${detail}`,
  ({ detail }) => `Tela compute node call failed: ${detail}`
)
const E_TELA_EMPTY_REF = defErrSimple(
  'provider.tela.emptyRef',
  '参考图为空',
  'Reference image is empty'
)
const E_TELA_REF_DOWNLOAD = defErr<{ detail: string }>(
  'provider.tela.refDownloadFailed',
  ({ detail }) => `下载参考图失败：${detail}`,
  ({ detail }) => `Failed to download reference image: ${detail}`
)
const E_TELA_BAD_REF = defErr<{ url: string }>(
  'provider.tela.badRef',
  ({ url }) => `参考图必须是 data URL 或 http(s) 链接，收到：${url}`,
  ({ url }) => `Reference must be a data URL or http(s) link, got: ${url}`
)
const E_TELA_NO_MEDIA_ID = defErrSimple(
  'provider.tela.noMediaId',
  'upload_media 未返回 media_id',
  'upload_media did not return a media_id'
)
const E_TELA_NO_ARTIFACT = defErrSimple(
  'provider.tela.noArtifact',
  '任务完成但没有 artifact_path',
  'Task finished without an artifact_path'
)
const E_TELA_ARTIFACT_DOWNLOAD = defErr<{ detail: string }>(
  'provider.tela.artifactDownloadFailed',
  ({ detail }) => `下载产物失败：${detail}`,
  ({ detail }) => `Failed to download artifact: ${detail}`
)
const E_TELA_TASK_FAILED = defErr<{ detail: string }>(
  'provider.tela.taskFailed',
  ({ detail }) => (detail ? `Tela 任务失败：${detail}` : 'Tela 任务失败'),
  ({ detail }) => (detail ? `Tela task failed: ${detail}` : 'Tela task failed')
)
const E_TELA_CANCELED = defErrSimple(
  'provider.tela.canceled',
  'Tela 任务已被取消',
  'Tela task was canceled'
)
const E_TELA_TIMEOUT = defErr<{ taskId: string; minutes: number }>(
  'provider.tela.timeout',
  ({ taskId, minutes }) => `等待任务 ${taskId} 超时（${minutes} 分钟）`,
  ({ taskId, minutes }) => `Timed out waiting for task ${taskId} (${minutes} min)`
)
const E_TELA_ALL_FAILED = defErr<{ count: number; errors: string }>(
  'provider.tela.allFailed',
  ({ count, errors }) => `${count} 个生图任务全部失败 —— ${errors}`,
  ({ count, errors }) => `All ${count} image tasks failed — ${errors}`
)

// ── MIME / 扩展名 ─────────────────────────────────────────────────────
const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'audio/wav': 'wav',
  'audio/mpeg': 'mp3'
}
const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  wav: 'audio/wav',
  mp3: 'audio/mpeg'
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** data URL → { mime, base64 }（不带 data: 前缀的纯 base64 也兼容） */
function parseDataUrl(url: string): { mime: string; base64: string } | null {
  if (!url.startsWith('data:')) return null
  const comma = url.indexOf(',')
  if (comma < 0) return null
  const header = url.slice(5, comma)
  const mime = (header.split(';')[0] || 'image/png').trim() || 'image/png'
  return { mime, base64: url.slice(comma + 1) }
}

function extFromMime(mime: string): string {
  if (MIME_TO_EXT[mime]) return MIME_TO_EXT[mime]
  if (mime.startsWith('image/')) return 'png'
  if (mime.startsWith('video/')) return 'mp4'
  if (mime.startsWith('audio/')) return 'wav'
  return 'png'
}

function extFromPath(pathname: string): string | null {
  const ext = (pathname.split('.').pop() || '').toLowerCase()
  return EXT_TO_MIME[ext] ? ext : null
}

// ── MCP JSON-RPC 调用 ─────────────────────────────────────────────────
interface TelaToolEnvelope {
  result?: {
    isError?: boolean
    content?: Array<{ type?: string; text?: string }>
  }
  error?: { code?: number; message?: string }
}

async function callTelaTool(
  provider: ModelProviderInstance,
  name: string,
  args: Record<string, unknown>,
  timeoutMs = TELA_RPC_TIMEOUT_MS
): Promise<Record<string, unknown>> {
  const client = createProviderHttpClient(provider, timeoutMs)
  let data: TelaToolEnvelope
  try {
    const resp = await client.post(TELA_MCP_PATH, {
      jsonrpc: '2.0',
      id: randomUUID(),
      method: 'tools/call',
      params: { name, arguments: args }
    })
    data = resp.data as TelaToolEnvelope
  } catch (err) {
    throw fail(E_TELA_RPC, { detail: await readHttpError(err) })
  }
  if (data?.error) {
    throw fail(E_TELA_RPC, {
      detail: data.error.message || `JSON-RPC error ${data.error.code ?? ''}`.trim()
    })
  }
  const result = data?.result
  const text = result?.content?.find((c) => typeof c?.text === 'string')?.text ?? ''
  if (result?.isError) {
    throw fail(E_TELA_RPC, { detail: text.trim() || 'tool returned isError without detail' })
  }
  if (!text.trim()) return {}
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : { raw: text }
  } catch {
    return { raw: text }
  }
}

function extractTaskIds(res: Record<string, unknown>): string[] {
  return Array.isArray(res.task_ids)
    ? res.task_ids.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : []
}

/** checkpoint 必须是完整文件名（含 .safetensors）；空 / auto 交给服务端自选 */
function resolveCheckpoint(modelId?: string): string | undefined {
  const id = (modelId ?? '').trim()
  if (!id || id.toLowerCase() === 'auto') return undefined
  return id
}

// ── 参考图上传 ────────────────────────────────────────────────────────
async function uploadRefMedia(provider: ModelProviderInstance, url: string): Promise<string> {
  const trimmed = (url ?? '').trim()
  if (!trimmed) throw fail(E_TELA_EMPTY_REF)
  let filename: string
  let contentBase64: string
  const parsed = parseDataUrl(trimmed)
  if (parsed) {
    filename = `ref-${Date.now()}.${extFromMime(parsed.mime)}`
    contentBase64 = parsed.base64
  } else if (/^https?:\/\//i.test(trimmed)) {
    let resp
    try {
      resp = await axios.get(trimmed, {
        responseType: 'arraybuffer',
        timeout: 60_000,
        maxContentLength: 64 * 1024 * 1024
      })
    } catch (err) {
      throw fail(E_TELA_REF_DOWNLOAD, { detail: await readHttpError(err) })
    }
    const ct = String(resp.headers?.['content-type'] ?? '')
      .split(';')[0]
      .trim()
    let ext: string | null = ct ? (MIME_TO_EXT[ct] ?? null) : null
    if (!ext) {
      try {
        ext = extFromPath(new URL(trimmed).pathname)
      } catch {
        ext = null
      }
    }
    filename = `ref-${Date.now()}.${ext ?? 'png'}`
    contentBase64 = Buffer.from(resp.data as ArrayBuffer).toString('base64')
  } else {
    throw fail(E_TELA_BAD_REF, {
      url: `${trimmed.slice(0, 60)}${trimmed.length > 60 ? '…' : ''}`
    })
  }
  const res = await callTelaTool(
    provider,
    'upload_media',
    { filename, content_base64: contentBase64 },
    TELA_UPLOAD_TIMEOUT_MS
  )
  const mediaId = typeof res.media_id === 'string' ? res.media_id : ''
  if (!mediaId) throw fail(E_TELA_NO_MEDIA_ID)
  return mediaId
}

async function uploadAll(provider: ModelProviderInstance, urls: string[]): Promise<string[]> {
  const out: string[] = []
  for (const url of urls) out.push(await uploadRefMedia(provider, url))
  return out
}

// ── 画幅 / 分辨率 ─────────────────────────────────────────────────────
function isHiRes(resolution?: string): boolean {
  return /1080|2k|4k/i.test((resolution ?? '').toLowerCase())
}

function align32(v: number): number {
  return Math.max(32, Math.round(v / 32) * 32)
}

/**
 * 生图画幅：标准画幅走 aspect + megapixels 档位；其余画幅算出像素后 32 对齐走 custom size。
 * 高分辨率（1080p / 2k / 4k）→ 8mp 档。
 */
function applyImageGeometry(args: Record<string, unknown>, input: GenerateImageInput): void {
  const aspect = (input.aspectRatio ?? '').trim()
  if (!aspect || TELA_STANDARD_ASPECTS.has(aspect)) {
    if (aspect) args.aspect = aspect
    args.megapixels = isHiRes(input.resolution) ? '8mp' : '4mp'
    return
  }
  const { width, height } = sizeFromAspectRatio(aspect, input.resolution)
  args.aspect = 'custom'
  args.size = `${align32(width)}x${align32(height)}`
}

/**
 * 视频画幅：标准画幅走 aspect + megapixels（0.98 / 1.5 档，服务端映射 H3 原生分辨率）；
 * 其余画幅按 H3 原生画布规则（768 短边 + 面积上限 + 32 对齐）算 custom size。
 */
function applyVideoGeometry(args: Record<string, unknown>, input: GenerateVideoInput): void {
  const aspect = (input.aspectRatio ?? '').trim()
  if (!aspect || TELA_STANDARD_ASPECTS.has(aspect)) {
    if (aspect) args.aspect = aspect
    args.megapixels = isHiRes(input.resolution) ? '1.5' : '0.98'
    return
  }
  const { width, height } = sizeFromAspectRatio(aspect, input.resolution)
  const native = minimaxH3NativeSize(width, height)
  args.aspect = 'custom'
  args.size = `${native.width}x${native.height}`
}

// ── 产物下载 ──────────────────────────────────────────────────────────
/** get_task_status 记录里取产物下载地址（/artifacts 路由同样要 Bearer，必须走鉴权客户端） */
function artifactUrl(provider: ModelProviderInstance, rec: Record<string, unknown>): string {
  const artifact = typeof rec.artifact_path === 'string' ? rec.artifact_path : ''
  if (!artifact.startsWith('/artifacts/')) return ''
  // 图片和视频均携带节点密钥。只接受节点产物目录内的路径，保留反向代理前缀。
  const base = new URL(`${trimBaseUrl(provider.baseUrl)}/`)
  const url = new URL(artifact.slice(1), base)
  if (
    url.origin !== base.origin ||
    url.username ||
    url.password ||
    !url.pathname.startsWith(`${base.pathname}artifacts/`)
  ) {
    return ''
  }
  return url.href
}

async function downloadArtifactAsDataUrl(
  provider: ModelProviderInstance,
  rec: Record<string, unknown>
): Promise<string> {
  const url = artifactUrl(provider, rec)
  if (!url) throw fail(E_TELA_NO_ARTIFACT)
  const client = createProviderHttpClient(provider, 300_000)
  let resp
  try {
    resp = await client.get(url, {
      responseType: 'arraybuffer',
      maxRedirects: 0
    })
  } catch (err) {
    throw fail(E_TELA_ARTIFACT_DOWNLOAD, { detail: await readHttpError(err) })
  }
  const buf = Buffer.from(resp.data as ArrayBuffer)
  const ext = (url.split('?')[0].split('.').pop() || 'png').toLowerCase()
  const mime = EXT_TO_MIME[ext] ?? 'application/octet-stream'
  return `data:${mime};base64,${buf.toString('base64')}`
}

// ── 任务轮询 ──────────────────────────────────────────────────────────
async function fetchTelaTask(
  provider: ModelProviderInstance,
  taskId: string
): Promise<Record<string, unknown>> {
  return callTelaTool(provider, 'get_task_status', { task_id: taskId })
}

/** 生图是同步语义：轮询到 done 拿产物；failed / canceled / 超时都抛出 */
async function waitForTelaTask(
  provider: ModelProviderInstance,
  taskId: string,
  timeoutMs: number
): Promise<Record<string, unknown>> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const rec = await fetchTelaTask(provider, taskId)
    const status = String(rec.status ?? '')
    if (status === 'done') return rec
    if (status === 'failed')
      throw fail(E_TELA_TASK_FAILED, { detail: String(rec.error ?? '').trim() })
    if (status === 'canceled') throw fail(E_TELA_CANCELED)
    if (Date.now() > deadline) {
      throw fail(E_TELA_TIMEOUT, { taskId, minutes: Math.round(timeoutMs / 60_000) })
    }
    await sleep(TELA_IMAGE_POLL_INTERVAL_MS)
  }
}

/** 参考条目归一化：字符串视为 image_url */
function normalizeVideoRefs(
  refs: GenerateVideoInputReference[] | undefined
): Array<{ kind: string; url: string }> {
  return (refs ?? [])
    .map((r) => {
      if (typeof r === 'string') return { kind: 'image_url', url: r.trim() }
      return { kind: r.kind, url: String(r.url ?? '').trim() }
    })
    .filter((r) => r.url)
}

// ── 适配器 ────────────────────────────────────────────────────────────
function toCatalogEntry(file: string, modality: ModelModality): CatalogModel {
  return {
    id: file,
    name: file,
    modality,
    description: 'Tela · MiniMax H3'
  }
}

export const telaAdapter: ModelProviderAdapter = {
  kind: 'tela',

  async assertAuth(provider: ModelProviderInstance): Promise<void> {
    try {
      await callTelaTool(provider, 'get_capabilities', {})
    } catch (err) {
      throw fail(PROVIDER_ERRORS.connectionTestFailed, { detail: errMessage(err) })
    }
  },

  async fetchCatalog(
    provider: ModelProviderInstance,
    modality: ModelModality
  ): Promise<CatalogModel[]> {
    if (modality !== 'image' && modality !== 'video') return []
    const caps = await callTelaTool(provider, 'get_capabilities', {})
    const checkpoints = Array.isArray(caps.checkpoints)
      ? caps.checkpoints.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : []
    const isImageFile = (f: string) => /image/i.test(f)
    if (modality === 'image') {
      if (!caps.has_h3_image_dit || !caps.ready_for_image) return []
      return checkpoints.filter(isImageFile).map((f) => toCatalogEntry(f, 'image'))
    }
    if (!caps.ready_for_video) return []
    return checkpoints.filter((f) => !isImageFile(f)).map((f) => toCatalogEntry(f, 'video'))
  },

  async generateText(
    _provider: ModelProviderInstance,
    _modelId: string,
    _input: GenerateTextInput
  ): Promise<GenerateTextResult> {
    throw fail(PROVIDER_ERRORS.unsupportedModality, { kind: 'text', name: TELA_NAME })
  },

  async generateImage(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateImageInput
  ): Promise<GenerateImageResult> {
    const args: Record<string, unknown> = { prompt: input.prompt }
    applyImageGeometry(args, input)

    const refs = (input.inputReferences ?? []).map((r) => String(r).trim()).filter(Boolean)
    if (input.mask && refs.length > 0) {
      // 局部重绘：refs[0] 是底图，mask 是黑白蒙版（白=重绘），其余参考图附带
      args.submode = 'inpaint'
      args.canvas_media_id = await uploadRefMedia(provider, refs[0])
      args.mask_media_id = await uploadRefMedia(provider, input.mask)
      const extra = refs.slice(1, TELA_IMAGE_MAX_REFS)
      if (extra.length > 0) args.ref_media_ids = await uploadAll(provider, extra)
    } else if (refs.length > 0) {
      args.ref_media_ids = await uploadAll(provider, refs.slice(0, TELA_IMAGE_MAX_REFS))
    }

    const n = Math.min(Math.max(Math.round(input.n ?? 1) || 1, 1), 10)
    args.count = n
    if (input.seed != null && Number.isFinite(input.seed)) {
      args.seed = Math.trunc(input.seed)
      // 显式种子 → 批量同种子（复现）；不给种子时服务端每任务随机
      args.seed_mode = 'same'
    }
    const ckpt = resolveCheckpoint(modelId)
    if (ckpt) args.checkpoint = ckpt

    const res = await callTelaTool(provider, 'submit_image', args)
    const taskIds = extractTaskIds(res)
    if (taskIds.length === 0) throw fail(PROVIDER_ERRORS.noImageTaskId)

    // 抽卡语义：部分成功也返回已成功的，全失败才报错
    const images: string[] = []
    const errors: string[] = []
    for (const taskId of taskIds) {
      try {
        const rec = await waitForTelaTask(provider, taskId, TELA_IMAGE_TIMEOUT_MS)
        images.push(await downloadArtifactAsDataUrl(provider, rec))
      } catch (err) {
        errors.push(`${taskId}: ${errMessage(err)}`)
      }
    }
    if (images.length === 0) {
      throw fail(E_TELA_ALL_FAILED, { count: taskIds.length, errors: errors.join('; ') })
    }
    return { images, model: modelId || 'auto' }
  },

  async submitVideo(
    provider: ModelProviderInstance,
    modelId: string,
    input: GenerateVideoInput
  ): Promise<GenerateVideoJob> {
    const args: Record<string, unknown> = { prompt: input.prompt }
    applyVideoGeometry(args, input)

    if (input.duration != null && Number.isFinite(input.duration)) {
      args.seconds = Math.min(Math.max(Number(input.duration), 1), 600)
    }
    if (input.seed != null && Number.isFinite(input.seed)) {
      args.seed = Math.trunc(input.seed)
      args.seed_mode = 'same'
    }
    const ckpt = resolveCheckpoint(modelId)
    if (ckpt) args.checkpoint = ckpt

    // 首 / 尾帧 → fl2va；其余参考资源 → multiref（两者同给时首尾帧优先）
    const first = (input.firstFrameImageUrl ?? '').trim()
    const last = (input.lastFrameImageUrl ?? '').trim()
    if (first || last) {
      args.submode = 'fl2va'
      if (first) args.first_media_id = await uploadRefMedia(provider, first)
      if (last) args.last_media_id = await uploadRefMedia(provider, last)
    }
    const refs = normalizeVideoRefs(input.inputReferences)
    if (refs.length > 0) {
      if (!args.submode) args.submode = 'multiref'
      args.ref_media_ids = await uploadAll(
        provider,
        refs.slice(0, TELA_VIDEO_MAX_REFS).map((r) => r.url)
      )
    }

    const res = await callTelaTool(provider, 'submit_video', args)
    const taskIds = extractTaskIds(res)
    if (taskIds.length === 0) throw fail(PROVIDER_ERRORS.noVideoTaskId)
    const taskId = taskIds[0]
    return { jobId: taskId, pollingUrl: taskId, status: 'queued', model: modelId || 'auto' }
  },

  async pollVideo(
    provider: ModelProviderInstance,
    job: { jobId: string; pollingUrl: string }
  ): Promise<VideoPollResult> {
    const taskId = (job.pollingUrl || job.jobId || '').trim()
    if (!taskId) throw fail(PROVIDER_ERRORS.noVideoTaskId)
    const rec = await fetchTelaTask(provider, taskId)
    const status = String(rec.status ?? '')
    if (status === 'done') {
      const url = artifactUrl(provider, rec)
      if (!url) throw fail(PROVIDER_ERRORS.videoResultNoUrl)
      return { status: 'completed', progress: 100, downloadUrl: url, pollingUrl: taskId }
    }
    if (status === 'failed') {
      return {
        status: 'failed',
        progress: 0,
        error: String(rec.error ?? '').trim() || formatBi(E_TELA_TASK_FAILED, { detail: '' }),
        pollingUrl: taskId
      }
    }
    if (status === 'canceled') {
      return { status: 'failed', progress: 0, error: formatBi(E_TELA_CANCELED), pollingUrl: taskId }
    }
    // queued / running / 其它中间态
    return {
      status: status === 'running' ? 'in_progress' : 'pending',
      progress: status === 'running' ? 50 : 10,
      pollingUrl: taskId
    }
  },

  async generateSpeech(
    _provider: ModelProviderInstance,
    _modelId: string,
    _input: GenerateSpeechInput
  ): Promise<GenerateSpeechResult> {
    throw fail(PROVIDER_ERRORS.unsupportedModality, { kind: 'speech', name: TELA_NAME })
  },

  async submitModel3d(): Promise<never> {
    throw fail(PROVIDER_ERRORS.unsupported3d)
  },

  async pollModel3d(): Promise<never> {
    throw fail(PROVIDER_ERRORS.unsupported3d)
  }
}
