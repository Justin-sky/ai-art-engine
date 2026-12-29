import type { Readable } from 'node:stream'
import { MARTLLM_DEFAULT_BASE_URL, type ModelProviderInstance } from '@shared/modelProvider'
import { defErrSimple, fail } from '@shared/errors/appError'
import { createProviderHttpClient, trimBaseUrl } from '../http'

const E_BASE_URL = defErrSimple(
  'provider.martllm.base-url',
  `MartLLM 的 Base URL 只能是 ${MARTLLM_DEFAULT_BASE_URL}，API Key 不会发往其他地址`,
  `The MartLLM Base URL must be ${MARTLLM_DEFAULT_BASE_URL}; the API key is not sent anywhere else`
)
const E_VIDEO_URL = defErrSimple(
  'provider.martllm.video-url',
  'MartLLM 视频下载地址不可信，已阻止下载',
  'Blocked an untrusted MartLLM video download URL'
)

export function assertMartLlmBaseUrl(provider: ModelProviderInstance): void {
  if (trimBaseUrl(provider.baseUrl) !== MARTLLM_DEFAULT_BASE_URL) throw fail(E_BASE_URL)
}

export function createMartLlmHttpClient(provider: ModelProviderInstance, timeoutMs?: number) {
  assertMartLlmBaseUrl(provider)
  return createProviderHttpClient(provider, timeoutMs)
}

const api = new URL(`${MARTLLM_DEFAULT_BASE_URL}/`)
const artifactPath = `${api.pathname}media/artifacts/`

function requireHttps(url: URL | null): URL {
  if (url?.protocol !== 'https:' || url.username || url.password) throw fail(E_VIDEO_URL)
  return url
}

export async function downloadMartLlmVideo(
  provider: ModelProviderInstance,
  downloadUrl: string
): Promise<Readable> {
  // 轮询结果来自上游。只把校验后的绝对地址交给 Axios，避免相对路径被二次解析。
  // 兼容 Axios 原来相对 Base URL 的 /media/... 写法，同时保留 /v1/media/... 根路径。
  const path = downloadUrl.startsWith('/media/') ? downloadUrl.slice(1) : downloadUrl
  const target = requireHttps(URL.parse(path, api.href))
  if (target.origin !== api.origin || !target.pathname.startsWith(artifactPath)) {
    throw fail(E_VIDEO_URL)
  }
  const client = createMartLlmHttpClient(provider, 300_000)
  const { data } = await client.get<Readable>(target.href, {
    responseType: 'stream',
    fetchOptions: { redirect: 'error' },
    beforeRedirect(options) {
      // 产物可能跳转到签名 CDN。即使只换了子域或端口，也必须在发出请求前移除密钥。
      if (requireHttps(URL.parse(options.href)).origin === api.origin) return
      for (const key of Object.keys(options.headers)) {
        if (key.toLowerCase() === 'authorization') delete options.headers[key]
      }
    }
  })
  return data
}
