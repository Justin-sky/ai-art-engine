import { BrowserWindow, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { sanitizeToolCardText } from '@shared/piToolCard'
import {
  evaluateGamePlaytest,
  normalizeGamePlaytestPlan,
  requiresGameInputV2,
  type GamePlaytestPlan
} from '@shared/gameRuntime'
import type {
  GameAgentPlayInput,
  GameAgentPlayRun,
  GameAgentPlayReport
} from '@shared/gameAgentPlay'

type Plan = Required<GamePlaytestPlan>
type Options = Required<Omit<GameAgentPlayInput, 'plan' | 'seeds'>>
const MAX_STATE = 16384
const SCHEME = 'studio-gameplay'
const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': [
    'sandbox allow-scripts',
    "default-src 'none'",
    "script-src 'unsafe-inline' 'wasm-unsafe-eval'",
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'media-src data: blob:',
    'font-src data:',
    "frame-src 'none'",
    "worker-src 'none'",
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; '),
  'X-DNS-Prefetch-Control': 'off',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer'
}

// These snippets execute only in the disposable Chromium renderer. The player gets
// its own HTML and input. Assertions, other seeds and the project path stay outside.
const stateScript = `(() => {
  const game = window.__AIART_GAME_STATE__ ?? window.__OHMYGAME_PLAYTEST__
  const state = typeof game === 'function' ? game() : game?.snapshot?.()
  if (state == null) return ''
  const json = JSON.stringify(state)
  return json?.length <= ${MAX_STATE} ? json : ''
})()`

async function readState(wc: WebContents) {
  const raw: unknown = await wc.executeJavaScript(stateScript)
  if (typeof raw !== 'string' || !raw || raw.length > MAX_STATE) return ''
  JSON.parse(raw)
  return raw
}

function observations(after: string) {
  const state = after ? JSON.parse(after) : null
  const collisions: GameAgentPlayRun['collisions'] = []
  if (Array.isArray(state?.collisions)) {
    for (const item of state.collisions.slice(-32)) {
      if (
        !item ||
        !Number.isSafeInteger(item.frame) ||
        item.frame < 0 ||
        typeof item.a !== 'string' ||
        typeof item.b !== 'string'
      )
        continue
      collisions.push({ frame: item.frame, a: item.a.slice(0, 80), b: item.b.slice(0, 80) })
    }
  }
  return {
    collisions,
    frame: Number.isSafeInteger(state?.frame) && state.frame >= 0 ? state.frame : undefined
  }
}

// The isolated world sees the same DOM without letting the page replace event
// constructors or the sampling clock. Synthetic input is observation only.
const browserInput = `async steps => {
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
  const first = await frame()
  let elapsed = first
  let count = 0
  let pressed = new Set()
  function keys(next) {
    function emit(type,code) {
      const key = code === 'Space' ? ' ' : code.startsWith('Key') ? code.slice(3).toLowerCase() : code
      const target = document.activeElement || document.body || document
      target.dispatchEvent(new KeyboardEvent(type,{code,key,bubbles:true,cancelable:true}))
    }
    for (const code of pressed) if (!next.has(code)) emit('keyup',code)
    for (const code of next) if (!pressed.has(code)) emit('keydown',code)
    pressed = next
  }
  let last, origin
  function point(p) {
    if(!p && !last) return
    if (!p) p = {...last,down:false}
    const canvas = document.querySelector('canvas')
    const r = canvas?.getBoundingClientRect() ?? {left:0,top:0,width:innerWidth,height:innerHeight}
    const clientX = r.left + Math.min(Math.max(0,r.width-1), p.x*r.width)
    const clientY = r.top + Math.min(Math.max(0,r.height-1), p.y*r.height)
    const target = document.elementFromPoint(clientX,clientY) || canvas || document.body
    const stage = p.down && !last ? 'down' : !p.down && last ? 'up' : 'move'
    const event = {clientX,clientY,button:0,buttons:p.down?1:0,bubbles:true,cancelable:true}
    if(stage==='down') origin = target
    const recipient = origin || target
    recipient.dispatchEvent(new PointerEvent('pointer'+stage,{...event,pointerId:1,pointerType:p.kind,isPrimary:true}))
    if (p.kind === 'touch' && (p.down || last)) {
      const touch = new Touch({identifier:1,target:recipient,clientX,clientY})
      const touches = p.down?[touch]:[]
      recipient.dispatchEvent(new TouchEvent(stage==='down'?'touchstart':stage==='up'?'touchend':'touchmove',
          {bubbles:true,cancelable:true,touches,targetTouches:touches,changedTouches:[touch]}))
    } else if (p.kind !== 'touch') {
      recipient.dispatchEvent(new MouseEvent('mouse'+stage,event))
    }
    if(stage==='up') {
      if (origin === target && !target.closest('input,button[type=submit],a,form')) {
        target.dispatchEvent(new MouseEvent('click',event))
      }
      origin = null
    }
    last = p.down?p:null
  }
  for(const step of steps){
    const next = new Set(step.held || [])
    if(step.code!=='Wait') next.add(step.code==='Restart'?'KeyR':step.code)
    keys(next)
    if (last && step.pointer && step.pointer.kind !== last.kind) point(null)
    point(step.pointer)
    for(let i=0;i<step.frames;i++) { elapsed = await frame(); count++ }
  }
  keys(new Set())
  point(null)
  return {fps:Math.round(count*1000 / Math.max(1,elapsed-first)),frames:count}
}`

async function animate(wc: WebContents, steps: Plan['steps']) {
  return wc.executeJavaScriptInIsolatedWorld(1001, [
    { code: `(${browserInput})(${JSON.stringify(steps)})` }
  ]) as Promise<{ fps: number; frames: number }>
}

async function capture(wc: WebContents, screenshot: boolean) {
  const image = await wc.capturePage(undefined, { stayHidden: true })
  if (image.isEmpty()) throw Error('GAME_PLAY_NO_FRAME')
  const pixels = image.resize({ width: 64, height: 36 }).toBitmap()
  if (!pixels.length) throw Error('GAME_PLAY_NO_FRAME')
  const blank = !pixels.some((value, index) => index % 4 !== 3 && value > 5)
  return {
    pixels,
    blank,
    screenshot: screenshot
      ? 'data:image/jpeg;base64,' +
        image.resize({ width: 640, height: 360 }).toJPEG(74).toString('base64')
      : undefined
  }
}

async function sample(wc: WebContents, { mode, trusted, screenshot }: Options, plan: Plan) {
  const observe = mode === 'observe'
  const bridge =
    trusted &&
    !observe &&
    (await wc.executeJavaScript(`(() => {
    const api=window.__AIART_STUDIO__
    if(api?.version!==1 || typeof api.reset!=='function' || typeof api.step!=='function')return false
    if(${requiresGameInputV2(plan.steps)} && api.inputVersion!==2)return false
    // The original bridge keeps advancing on requestAnimationFrame even after
    // reset. Pause its live loop before stepping this disposable instance.
    if(api.inputVersion!==2 && typeof api.configure==='function'){
      api.configure({active:false,editing:false,debug:false,selected:''})
    }
    api.reset(${JSON.stringify(plan.seed)})
    return true
  })()`)) === true
  const wait = (frames: number) => animate(wc, [{ code: 'Wait', frames }])
  await wait(2)
  const before = await readState(wc)
  const start = await capture(wc, false)
  if (bridge) {
    await wc.executeJavaScript(`(() => {
      const api=window.__AIART_STUDIO__
      const steps=${JSON.stringify(plan.steps)}
      if(typeof api.run==='function') api.run(steps)
      else for(const step of steps) api.step(step.code,step.frames,step)
    })()`)
  }
  const timing = bridge || observe ? await wait(8) : await animate(wc, plan.steps)
  const after = await readState(wc)
  const end = await capture(wc, screenshot)
  const { collisions, frame } = observations(after)
  return {
    deterministic: bridge,
    before,
    after,
    collisions,
    input: bridge ? ('bridge' as const) : observe ? ('observe' as const) : ('browser' as const),
    frames: frame ?? (bridge ? 0 : timing.frames),
    fps: timing.fps,
    changed: !start.pixels.equals(end.pixels),
    blank: end.blank,
    screenshot: end.screenshot
  }
}

function append(lines: string[], raw: string) {
  if (lines.length >= 20) return
  const text = sanitizeToolCardText(raw.slice(0, 512)).trim()
  if (text && !lines.includes(text)) lines.push(text)
}

async function runSeed(options: Options, plan: Plan, heldOut: boolean, signal?: AbortSignal) {
  const start = Date.now()
  const diagnostics: string[] = []
  const logs: string[] = []
  const id = randomUUID()
  const entry = SCHEME + '://' + id + '/'
  const win = new BrowserWindow({
    show: false,
    focusable: false,
    skipTaskbar: true,
    width: 960,
    height: 540,
    useContentSize: true,
    frame: false,
    backgroundColor: '#000000',
    webPreferences: {
      partition: 'agent-play-' + (options.trusted ? 'studio-' : 'html-') + id,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      devTools: false,
      disableDialogs: true,
      backgroundThrottling: false
    }
  })
  const wc = win.webContents
  const session = wc.session
  let timer: ReturnType<typeof setTimeout> | undefined
  let rejectRun: (error: Error) => void
  const stop = new Promise<never>((_, reject) => {
    rejectRun = reject
  })
  const cancel = () => rejectRun(Error('GAME_PLAY_CANCELLED'))
  const block = (event: Electron.Event) => {
    event.preventDefault()
    append(diagnostics, 'GAME_PLAY_BLOCKED')
  }
  let view: Awaited<ReturnType<typeof sample>> | undefined
  try {
    wc.setAudioMuted(true)
    wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
    wc.setWindowOpenHandler(() => {
      append(diagnostics, 'GAME_PLAY_POPUP')
      return { action: 'deny' }
    })
    wc.on('will-frame-navigate', block)
    wc.on('will-attach-webview', block)
    wc.on('console-message', ({ level, message }) => {
      append(logs, level + ' ' + message)
      if (level === 'error') append(diagnostics, message || 'GAME_PLAY_SCRIPT_ERROR')
    })
    wc.on('render-process-gone', () => rejectRun(Error('GAME_PLAY_RENDERER_GONE')))
    wc.on('unresponsive', () => rejectRun(Error('GAME_PLAY_UNRESPONSIVE')))
    session.setPermissionCheckHandler(() => false)
    session.setDevicePermissionHandler(() => false)
    session.setPermissionRequestHandler((_wc, _p, respond) => respond(false))
    session.setDisplayMediaRequestHandler((_request, respond) => respond({}))
    session.on('will-download', block)
    // The partition never registers the workspace media protocol or shares the
    // renderer's document registry. Even a second main-frame request is denied.
    let served = false
    session.protocol.handle(SCHEME, (request) => {
      if (served || request.method !== 'GET' || request.url !== entry)
        return new Response(null, { status: 403 })
      served = true
      return new Response(options.html, { headers })
    })
    session.webRequest.onBeforeRequest(({ url, resourceType }, respond) => {
      const main = resourceType === 'mainFrame' && url === entry && !served
      const media = ['image', 'font', 'media'].includes(resourceType) && /^(?:data|blob):/.test(url)
      if (!main && !media) append(diagnostics, 'GAME_PLAY_EXTERNAL_' + resourceType)
      respond({ cancel: !main && !media })
    })
    if (signal?.aborted) throw Error('GAME_PLAY_CANCELLED')
    signal?.addEventListener('abort', cancel, { once: true })
    // A renderer stuck before the first paint cannot service a JS timeout. This
    // watchdog runs outside Chromium and allows for the entire realtime sequence.
    const frames = plan.steps.reduce((sum, s) => sum + s.frames, 0)
    timer = setTimeout(() => rejectRun(Error('GAME_PLAY_STALLED')), 15000 + frames * 40)
    view = await Promise.race([stop, win.loadURL(entry).then(() => sample(wc, options, plan))])
    if (view.blank) append(diagnostics, 'GAME_PLAY_BLACK_FRAME')
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    append(diagnostics, /^GAME_PLAY_[A-Z_]+$/.test(message) ? message : 'GAME_PLAY_RUNTIME_ERROR')
    append(logs, message)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
    if (!win.isDestroyed()) win.destroy()
    session.webRequest.onBeforeRequest(null)
    session.protocol.unhandle(SCHEME)
    session.off('will-download', block)
  }
  const result = evaluateGamePlaytest(plan, {
    before: view?.before ?? '',
    after: view?.after ?? '',
    changed: view?.changed ?? null,
    errors: diagnostics.length,
    deterministic: view?.deterministic ?? false,
    fps: view?.fps
  })
  if (options.mode !== 'test') {
    result.status = result.errors ? 'fail' : 'manual'
    result.checks = []
  }
  if (heldOut) {
    // The candidate can echo its seed via *any* output channel. Only return
    // host-generated checks and bounded metrics for the private runs.
    result.seed = ''
    result.before = ''
    result.after = ''
    result.steps = []
  }
  const run: GameAgentPlayRun = {
    ...result,
    heldOut,
    input: view?.input ?? 'observe',
    frames: view?.frames ?? 0,
    collisions: heldOut ? [] : (view?.collisions ?? []),
    logs: heldOut ? [] : logs,
    diagnostics: heldOut ? [] : diagnostics,
    durationMs: Date.now() - start
  }
  return { run, screenshot: heldOut ? undefined : view?.screenshot }
}

function prepare(input: GameAgentPlayInput) {
  if (
    !input ||
    typeof input.html !== 'string' ||
    !input.html.trim() ||
    Buffer.byteLength(input.html, 'utf8') > 8 * 1024 * 1024
  )
    throw Error('GAME_PLAY_INVALID_HTML')
  const plan = normalizeGamePlaytestPlan(input.plan)
  if (!plan) throw Error('GAME_PLAY_INVALID_PLAN')
  const mode = input.mode ?? 'test'
  if (!['observe', 'play', 'test'].includes(mode)) throw Error('GAME_PLAY_INVALID_MODE')
  const seeds = input.seeds ?? [plan.seed]
  if (
    !Array.isArray(seeds) ||
    !seeds.length ||
    seeds.length > 12 ||
    new Set(seeds).size !== seeds.length ||
    [...seeds].some((seed) => typeof seed !== 'string' || !seed.trim() || seed.length > 80)
  )
    throw Error('GAME_PLAY_INVALID_SEEDS')
  const options: Options = {
    html: input.html,
    trusted: input.trusted === true,
    screenshot: input.screenshot !== false,
    mode
  }
  return { options, plan, seeds: [...seeds] }
}

/** One in-memory origin and one process-isolated player per sample. No filesystem
 * entry point, preload, IPC or privileges are granted to either kind of game. */
export async function runGameAgentPlay(
  input: GameAgentPlayInput,
  signal?: AbortSignal
): Promise<GameAgentPlayReport> {
  const start = Date.now()
  const report: GameAgentPlayReport = {
    status: 'fail',
    deterministic: false,
    errors: [],
    runs: [],
    durationMs: 0
  }
  try {
    if (signal?.aborted) return report
    // Normalize and copy every input before the first await. Never let a trial
    // rewrite the scenario used to judge itself or the following seeds.
    const { options, plan, seeds } = prepare(input)
    for (const [index, seed] of seeds.entries()) {
      if (signal?.aborted) break
      const heldOut = index > 0
      const { run, screenshot } = await runSeed(
        { ...options, screenshot: !heldOut && options.screenshot },
        { ...plan, seed },
        heldOut,
        signal
      )
      if (screenshot) report.screenshot = screenshot
      report.runs.push(run)
      if (run.status === 'fail') {
        if (heldOut) report.errors.push('GAME_PLAY_HELD_OUT_FAILED')
        else
          report.errors.push(
            ...(run.diagnostics.length ? run.diagnostics : ['GAME_PLAY_ASSERTION_FAILED'])
          )
      }
      if (!run.deterministic || options.mode !== 'test') break
    }
    report.deterministic =
      report.runs.length === seeds.length && report.runs.every((r) => r.deterministic)
    report.status = report.errors.length
      ? 'fail'
      : report.deterministic && report.runs.every((r) => r.status === 'pass')
        ? 'pass'
        : 'manual'
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    report.errors.push(
      /^GAME_PLAY_INVALID_[A-Z]+$/.test(message) ? message : 'GAME_PLAY_UNAVAILABLE'
    )
  } finally {
    report.durationMs = Date.now() - start
    if (signal?.aborted) {
      report.status = 'cancelled'
      report.deterministic = false
      report.errors = ['GAME_PLAY_CANCELLED']
    }
  }
  return report
}
