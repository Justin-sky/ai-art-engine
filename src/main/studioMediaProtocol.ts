import { createReadStream, existsSync, realpathSync, statSync, type ReadStream } from 'fs'
import { extname, resolve, sep } from 'path'
import { Readable } from 'stream'

/** Chromium 媒体元素依赖正确 MIME；file:// 经 net.fetch 时常为 octet-stream，导致 mp3 等无法播放。 */
function mimeForPath(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case '.mp3':
      return 'audio/mpeg'
    case '.wav':
      return 'audio/wav'
    case '.ogg':
      return 'audio/ogg'
    case '.m4a':
    case '.aac':
      return 'audio/mp4'
    case '.mp4':
    case '.m4v':
      return 'video/mp4'
    case '.mov':
      return 'video/quicktime'
    case '.webm':
      return 'video/webm'
    case '.mkv':
      return 'video/x-matroska'
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.webp':
      return 'image/webp'
    case '.gif':
      return 'image/gif'
    case '.svg':
      return 'image/svg+xml'
    case '.bmp':
      return 'image/bmp'
    case '.glb':
      return 'model/gltf-binary'
    case '.gltf':
      return 'model/gltf+json'
    case '.fbx':
      return 'application/octet-stream'
    case '.txt':
      return 'text/plain; charset=utf-8'
    case '.md':
    case '.markdown':
      return 'text/markdown; charset=utf-8'
    default:
      return 'application/octet-stream'
  }
}

/**
 * 在途文件读流登记表。
 *
 * Windows 上只要目录里还有打开的文件句柄，这个目录就改不了名也删不掉。资产库的
 * 缩略图与预览全走本协议，而 Chromium 取消请求（切 `src`、组件卸载、视频 seek 放弃
 * range 请求）时读流不保证立刻回收，于是搬移文件夹会撞上 EPERM。搬移前按目录前缀
 * 强制关掉，见 `closeMediaStreamsUnder`。
 */
interface TrackedStream {
  key: string
  stream: ReadStream
}
const activeStreams = new Set<TrackedStream>()

/** Windows 路径大小写不敏感，比较前统一 */
function pathKey(filePath: string): string {
  const abs = resolve(filePath)
  return process.platform === 'win32' ? abs.toLowerCase() : abs
}

function openTrackedStream(
  filePath: string,
  range?: { start: number; end: number }
): ReadableStream {
  const stream = range ? createReadStream(filePath, range) : createReadStream(filePath)
  const entry: TrackedStream = { key: pathKey(filePath), stream }
  activeStreams.add(entry)
  const forget = (): void => {
    activeStreams.delete(entry)
  }
  stream.once('close', forget)
  stream.once('error', forget)
  return Readable.toWeb(stream) as unknown as ReadableStream
}

/**
 * 关掉某个目录（含子目录）下所有在途读流，返回关闭数量。
 *
 * `destroy()` 只是安排关闭，真正的 `close` 回调要等事件循环，所以调用方必须
 * 之后让出一次事件循环，再去动磁盘。
 */
export function closeMediaStreamsUnder(dirAbs: string): number {
  const dirKey = pathKey(dirAbs)
  const prefix = dirKey.endsWith(sep) ? dirKey : `${dirKey}${sep}`
  let closed = 0
  for (const entry of [...activeStreams]) {
    if (entry.key !== dirKey && !entry.key.startsWith(prefix)) continue
    activeStreams.delete(entry)
    entry.stream.destroy()
    closed += 1
  }
  return closed
}

/**
 * 协议已注册 corsEnabled，仍需在响应侧放行 CORS：
 * 渲染层用 <video crossOrigin="anonymous"> 抽帧到 canvas（时间线帧条）时，
 * 缺 ACAO 头会把 canvas 标记为被污染，toDataURL 抛 SecurityError 导致帧条生成失败。
 */
const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range'
}

/** 为 studio-media:// 提供本地文件，带 Content-Type 与 Range（音视频预览必需）。 */
export function handleStudioMediaRequest(request: Request): Response {
  try {
    const url = new URL(request.url)
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    }
    const preview = url.searchParams.get('preview') === '1'
    const path = url.searchParams.get('path') ?? ''
    // Preview URLs contain an already validated canonical path. Do not decode it twice
    // or follow a replacement symlink on a later range request.
    const filePath = preview ? path : decodeURIComponent(path)
    if (
      !filePath ||
      !existsSync(filePath) ||
      (preview && realpathSync.native(filePath) !== filePath)
    ) {
      return new Response('Not Found', { status: 404, headers: CORS_HEADERS })
    }

    const { size } = statSync(filePath)
    const mime = mimeForPath(filePath)
    const rangeHeader = request.headers.get('Range')

    // HEAD 不读 body：开了读流也没人消费，白占一个文件句柄
    if (request.method === 'HEAD') {
      return new Response(null, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': mime,
          'Content-Length': String(size),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-cache'
        }
      })
    }

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
      if (match) {
        const start = match[1] ? Number(match[1]) : 0
        const end = match[2] ? Number(match[2]) : size - 1
        if (
          Number.isFinite(start) &&
          Number.isFinite(end) &&
          start >= 0 &&
          start < size &&
          start <= end
        ) {
          const safeEnd = Math.min(end, size - 1)
          const chunkSize = safeEnd - start + 1
          return new Response(openTrackedStream(filePath, { start, end: safeEnd }), {
            status: 206,
            headers: {
              ...CORS_HEADERS,
              'Content-Type': mime,
              'Content-Length': String(chunkSize),
              'Content-Range': `bytes ${start}-${safeEnd}/${size}`,
              'Accept-Ranges': 'bytes',
              'Cache-Control': 'no-cache'
            }
          })
        }
      }
    }

    return new Response(openTrackedStream(filePath), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': mime,
        'Content-Length': String(size),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache'
      }
    })
  } catch (error) {
    console.error('[studio-media]', error)
    return new Response('Bad Request', { status: 400, headers: CORS_HEADERS })
  }
}
