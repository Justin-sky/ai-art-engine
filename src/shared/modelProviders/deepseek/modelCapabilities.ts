export function normalizeDeepSeekOfficialModelId(modelId: string): string {
  const trimmed = modelId.trim()
  if (
    /^(?:deepseek\/)?deepseek-?(?:v4(?:\.1)?-flash(?:-vision(?:-exp)?)?|flash-latest)$/i.test(
      trimmed
    )
  ) {
    return 'deepseek-flash'
  }
  if (/^deepseek\//i.test(trimmed)) {
    return trimmed.replace(/^deepseek\//i, '')
  }
  return trimmed
}
