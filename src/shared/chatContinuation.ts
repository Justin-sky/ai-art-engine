// Match user input in either language, independently of the application's display locale.
const chineseContinuation =
  /^(?:请|麻烦)?(?:继续(?:吧|执行|完成|做|下去)?|接着(?:做|执行)?|把剩下的做完)$/u // cjk-ok
const englishContinuation = /^(?:please\s+)?(?:continue|go\s+on|resume|keep\s+going)$/i

/** Only an unqualified follow-up depends on the previous task. "继续修改菜单" is a new instruction. */
export function isBareContinuation(text: string): boolean {
  const command = text
    .trim()
    .replace(/[。.!！…]+$/u, '')
    .trimEnd()
  return chineseContinuation.test(command) || englishContinuation.test(command)
}

/** A bounded excerpt from the visible conversation, never tool output or a live draft. */
export interface ChatContinuation {
  sessionId: string
  task: string
  progress?: string
}
