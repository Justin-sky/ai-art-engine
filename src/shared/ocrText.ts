export interface LocalOcrTextBox {
  /** 识别出的文本内容 */
  text: string
  /** 文本行/词组在画布上的像素左边界 */
  left: number
  /** 文本行/词组在画布上的像素上边界 */
  top: number
  /** 像素宽度 */
  width: number
  /** 像素高度 */
  height: number
  /** 可选置信度 (0..1) */
  confidence?: number
}

/**
 * 规范化本地 OCR 引擎（如 Windows.Media.Ocr）识别出的文本：
 * 自动剔除中文字符之间、中文与数字/加减号之间被分词器插入的多余空格，同时保留英文单词间的正常空格。
 */
export function normalizeOcrDetectedText(rawText: string): string {
  return rawText
    .replace(/\r?\n+/g, ' ')
    .replace(/([\u3000-\u9fff\uff00-\uffef])\s+(?=[\u3000-\u9fff\uff00-\uffef])/g, '$1')
    .replace(/([\u3000-\u9fff\uff00-\uffef])\s+(?=[+\-0-9%])/g, '$1')
    .replace(/([+\-0-9%])\s+(?=[\u3000-\u9fff\uff00-\uffef])/g, '$1')
    .replace(/([+\-])\s+(?=[0-9])/g, '$1')
    .replace(/([0-9])\s*,\s*(?=[0-9])/g, '$1,')
    .replace(/([0-9])\s*[·•]\s*(?=[0-9])/g, '$1.')
    .replace(/([0-9])\s*．\s*(?=[\u4e00-\u9fff])/g, '$1.')
    .replace(/([0-9]{1,2})\s*[：:]\s*(?=[0-9]{2})/g, '$1:')
    .replace(/([$¥€£])\s+(?=[0-9])/g, '$1')
    .replace(/(?:^|\b)[×xX]\s*[lI|](?=[0-9]+)/g, 'x1')
    .replace(/(?:^|\b)[×xX]\s*(?=[0-9]+)/g, 'x')
    .replace(/^(?:[\u4e00\u4e28|•·~_+-]+)\s+(?=[\u4e00-\u9fff]{2,})/g, '')
    .replace(/(?<=[\u4e00-\u9fff]{2,})\s+(?:[\u4e00\u4e28|•·~_+-]+)$/g, '')
    .replace(/(?<=[$¥€£][0-9]+(?:\.[0-9]+)?)\s+[0-9]$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}
