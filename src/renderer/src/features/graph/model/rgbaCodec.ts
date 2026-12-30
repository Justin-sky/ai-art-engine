import { isCanvasSafeImageSrc } from '@shared/imageSources'

function loadImage(src: string): Promise<HTMLImageElement> {
  const url = src.trim()
  if (!isCanvasSafeImageSrc(url)) {
    return Promise.reject(new Error('IMAGE_SOURCE_LOAD_FAILED'))
  }
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (!url.startsWith('data:') && !url.startsWith('blob:') && !url.startsWith('file:')) {
      img.crossOrigin = 'anonymous'
    }
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('IMAGE_SOURCE_LOAD_FAILED'))
    img.src = url
  })
}

function rgbaBufferToPngDataUrl(rgba: Uint8ClampedArray, width: number, height: number): string {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, width)
  canvas.height = Math.max(1, height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('IMAGE_CANVAS_UNAVAILABLE')
  const imageData = ctx.createImageData(canvas.width, canvas.height)
  imageData.data.set(rgba)
  ctx.putImageData(imageData, 0, 0)
  return canvas.toDataURL('image/png')
}

export const uiRgbaCodec = {
  async decodeImageRgba(
    url: string
  ): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
    const img = await loadImage(url)
    const width = Math.max(1, img.naturalWidth || img.width || 1)
    const height = Math.max(1, img.naturalHeight || img.height || 1)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('IMAGE_CANVAS_UNAVAILABLE')
    ctx.drawImage(img, 0, 0, width, height)
    return {
      width,
      height,
      data: new Uint8ClampedArray(ctx.getImageData(0, 0, width, height).data)
    }
  },
  async encodeRgbaPng(img: {
    width: number
    height: number
    data: Uint8ClampedArray
  }): Promise<string> {
    return rgbaBufferToPngDataUrl(img.data, img.width, img.height)
  }
}
