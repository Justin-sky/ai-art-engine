import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript'
import {
  clampMaxTokensToContext,
  thinkingBudgetForLevel
} from '@earendil-works/pi-ai/api/simple-options'
import { piMultiApiStreamFn, type ResolvedPiChatModel } from './piModelResolver'

import type { RsiInfer } from './rsiQuery'
export * from './rsiQuery'

/** Every call gets a fresh transcript, no native tools, hooks, secrets or previous judge messages. */
export function rsiInference(
  resolved: ResolvedPiChatModel,
  onOutput?: (chars: number) => void,
  gameImage?: () => string | undefined
): RsiInfer {
  const { model, apiKey, thinkingLevel } = resolved
  const context = (system: string, prompt: string) => {
    const image =
      gameImage && model.input?.includes('image')
        ? gameImage?.()?.match(/^data:(image\/(?:jpeg|png|webp));base64,([a-zA-Z0-9+/=]+)$/)
        : undefined
    return normalizeContext({
      systemPrompt: system,
      messages: [
        {
          role: 'user',
          content: image
            ? [
                { type: 'text', text: prompt },
                { type: 'image', mimeType: image[1], data: image[2] }
              ]
            : prompt,
          timestamp: Date.now()
        }
      ]
    })
  }
  const infer: RsiInfer = async ({ system, prompt, maxTokens, signal }) => {
    const requestContext = context(system, prompt)
    const ceiling = clampMaxTokensToContext(
      model,
      requestContext,
      Math.min(maxTokens, model.maxTokens || maxTokens)
    )
    const stream = await piMultiApiStreamFn(
      // Some providers add a thinking allowance on top of options.maxTokens.
      // Bound the model copy as well, without mutating the selected model.
      { ...model, maxTokens: ceiling },
      requestContext,
      {
        apiKey,
        signal,
        maxRetries: 0,
        maxTokens: ceiling,
        ...(thinkingLevel === 'off' ? {} : { reasoning: thinkingLevel })
      }
    )
    // Only report the amount of generated JSON, never private reasoning or partial edits.
    let chars = 0
    let nextUpdate = 0
    for await (const event of stream) {
      signal.throwIfAborted()
      if (event.type !== 'text_delta' || !event.delta || !onOutput) continue
      chars += Array.from(event.delta).length
      if (Date.now() >= nextUpdate) {
        nextUpdate = Date.now() + 400
        onOutput(chars)
      }
    }
    const result = await stream.result()
    return {
      text: result.content
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join(''),
      input: result.usage.input + result.usage.cacheRead + result.usage.cacheWrite,
      output: result.usage.output,
      error:
        result.stopReason === 'length'
          ? 'length'
          : result.stopReason !== 'stop'
            ? result.errorMessage || result.stopReason
            : undefined
    }
  }
  infer.outputLimit = (system, prompt) =>
    clampMaxTokensToContext(model, context(system, prompt), model.maxTokens || Infinity)
  if (gameImage && model.input?.includes('image')) {
    // Bounded game screenshots are up to 960×540. Providers report actual usage after inference.
    infer.mediaInputTokens = () => (gameImage() ? 1024 : 0)
  }
  infer.reasoningTokens = thinkingLevel === 'off' ? 0 : thinkingBudgetForLevel(thinkingLevel)
  infer.modelMaxTokens = model.maxTokens || undefined
  if (model.api === 'anthropic-messages' && infer.reasoningTokens) infer.minimumOutput = 2048
  return infer
}
