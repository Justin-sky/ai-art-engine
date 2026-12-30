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

export function isNativeLayerDecompositionModel(
  model?: string,
  displayName?: string,
  providerKind?: string
): boolean {
  // loopling 的 Seedream 只返回整张图片。
  if (providerKind === 'loopling') return false
  const m = model?.trim().toLowerCase() ?? ''
  if (!m) return true
  const combined = `${m} ${displayName?.trim().toLowerCase() ?? ''}`.trim()
  if (/(?:^|[-_.\s/])(?:lite|flash)(?:\b|[-_.\s]|$)/i.test(combined)) {
    return false
  }
  if (/^(?:ep[-_]|.*\/ep[-_])[a-z0-9]/i.test(m)) {
    return true
  }
  if (
    /seedream.*(?:^|[-_.\s])pro(?:\b|[-_.\s]|$)/i.test(combined) ||
    /seedream[-_.\s]*v?(?:[5-9]|\d{2,})(?:\b|[-_.\s]|$)/i.test(combined)
  ) {
    return true
  }
  return false
}
