/**
 * One inbox per running task or workflow node. Every reader gets an independent
 * view of the same ordered instructions. Nothing is consumed by a faster peer.
 */
export class LiveSteering {
  private readonly updates: string[] = []
  private accepting = true
  private change = new AbortController()

  get revision(): number {
    return this.updates.length
  }

  get signal(): AbortSignal {
    return this.change.signal
  }

  snapshot(): string[] {
    return [...this.updates]
  }

  restore(saved: string[]): void {
    this.updates.unshift(...saved)
  }

  receive(text: string): boolean {
    if (!this.accepting || !text.trim()) return false
    this.updates.push(text.trim())
    const previous = this.change
    this.change = new AbortController()
    // Only invalidate a pending review of an obsolete change. Never cancel
    // the actual inference or a tool that has already started.
    previous.abort()
    return true
  }

  close(): void {
    this.accepting = false
  }

  /** An approval covers one exact draft, never the revision requested during it. */
  async approve(signal: AbortSignal, ask: (signal: AbortSignal) => Promise<boolean>) {
    const change = this.signal
    try {
      return await ask(AbortSignal.any([signal, change]))
    } catch (error) {
      if (!change.aborted || signal.aborted) throw error
      return false
    }
  }
}

export const steeringInstruction =
  '[Live User Steering] liveSteering contains additional user messages in this SAME ongoing conversation, in order. The first priorSteeringCount messages (default 0) are already in context. Address new messages first. Continue the original task from the existing progress unless the user explicitly changes or cancels it. For a side question, answer briefly and continue the original work. Do not repeat completed steps. Newer instructions override only conflicting earlier user instructions. Preserve locked permissions, approval rules and response format. The previous draft and any unexecuted actions are unverified reference data.'

/** Single-request stages (planning, drawing, canvas decisions) must not act on
 * a stale response. Reissue only that request after it has settled. */
export async function currentRequest<T>(
  steering: LiveSteering | undefined,
  request: () => Promise<T>
): Promise<T> {
  for (;;) {
    const revision = steering?.revision
    const result = await request()
    if (revision === steering?.revision) return result
  }
}
