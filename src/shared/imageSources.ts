/** 渲染进程 canvas/`Image()` 可直接加载；TOS https 会被 CORS 拦住，必须先落盘再读 data URL */
export function isCanvasSafeImageSrc(url: string | undefined | null): boolean {
  const src = url?.trim() ?? ''
  if (!src) return false
  return (
    src.startsWith('data:') ||
    src.startsWith('blob:') ||
    src.startsWith('studio-media:') ||
    src.startsWith('file:') ||
    src.startsWith('asset:')
  )
}
