// Bundled as text, installed before any game script inside the opaque-origin iframe.
// The only command accepted on this private port is a fixed, user-initiated input probe.
;(() => {
  const script = document.currentScript
  // The injected monitor ends with a newline. Report positions in the source game.
  const lineOffset = script.textContent.split('\n').length
  const { port1: port, port2 } = new MessageChannel()
  parent.postMessage({ type: 'studio-game-player', id: script.dataset.run }, '*', [port2])
  script.remove()
  const send = port.postMessage.bind(port)
  let errors = 0
  let lines = 0
  let errorLines = 0
  function printable(value) {
    try {
      if (value instanceof Error) return value.message
      if (typeof value === 'object') return JSON.stringify(value) ?? ''
      return String(value)
    } catch {
      return '[object]'
    }
  }
  function log(level, ...args) {
    if (level === 'error') {
      errors++
      if (errorLines++ >= 5) return
    } else if (lines++ >= 25) return
    const text = args.slice(0, 10).map(printable).join(' ').slice(0, 800)
    send({ type: 'log', level, text })
  }
  for (const level of ['log', 'info', 'warn', 'error']) {
    const original = console[level].bind(console)
    console[level] = (...args) => {
      original(...args)
      log(level, ...args)
    }
  }
  window.addEventListener(
    'error',
    (e) => {
      if (e.message) {
        const line =
          e.filename === location.href && e.lineno > lineOffset ? e.lineno - lineOffset : e.lineno
        log('error', e.message, '@', line + ':' + e.colno)
      } else if (e.target?.tagName)
        log(
          'error',
          'Load failed',
          e.target.tagName,
          (e.target.src || e.target.href || '').slice(0, 150)
        )
    },
    true
  )
  window.addEventListener('unhandledrejection', (e) => log('error', e.reason))
  document.addEventListener('securitypolicyviolation', (e) =>
    log('warn', 'CSP', e.violatedDirective, e.blockedURI)
  )
  let frames = 0
  let start = performance.now()
  function tick(now) {
    frames++
    if (now - start >= 1000) {
      send({ type: 'fps', value: Math.round((frames * 1000) / (now - start)) })
      frames = 0
      start = now
      lines = 0
      errorLines = 0
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  window.addEventListener('load', () => send({ type: 'ready' }), { once: true })

  function state() {
    try {
      const game = window.__AIART_GAME_STATE__ ?? window.__OHMYGAME_PLAYTEST__
      const result = typeof game === 'function' ? game() : game?.snapshot?.()
      return result == null ? '' : printable(result).slice(0, 800)
    } catch (error) {
      log('warn', error)
      return ''
    }
  }
  // Sample a thumbnail only during a probe. Never send pixels or capture the host window.
  function sample() {
    try {
      const canvas = document.querySelector('canvas')
      if (!canvas?.width || !canvas.height) return null
      const thumb = document.createElement('canvas')
      thumb.width = 32
      thumb.height = 18
      const ctx = thumb.getContext('2d')
      ctx.drawImage(canvas, 0, 0, 32, 18)
      return ctx.getImageData(0, 0, 32, 18).data
    } catch {
      return null
    }
  }
  // Read after the game's pending draw, before the compositor clears WebGL's
  // non-preserved drawing buffer. Do not change the game's renderer settings.
  const sampleFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(sample())))
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  async function press(key, code, ms) {
    const target = document.activeElement || document.body
    const options = { key, code, bubbles: true, cancelable: true }
    target.dispatchEvent(new KeyboardEvent('keydown', options))
    // A low frame rate can otherwise miss a held key entirely.
    await Promise.all([delay(ms), new Promise(requestAnimationFrame)])
    target.dispatchEvent(new KeyboardEvent('keyup', options))
  }
  async function play() {
    const before = state()
    const pixels = await sampleFrame()
    await press('Enter', 'Enter', 100)
    const pos = {
      clientX: innerWidth / 2,
      clientY: innerHeight / 2,
      bubbles: true,
      cancelable: true
    }
    const target = document.elementFromPoint(pos.clientX, pos.clientY)
    if (target) {
      target.dispatchEvent(new PointerEvent('pointerdown', { ...pos, buttons: 1 }))
      target.dispatchEvent(new MouseEvent('mousedown', { ...pos, buttons: 1 }))
      if (target instanceof HTMLElement && target.tabIndex >= 0)
        target.focus({ preventScroll: true })
      target.dispatchEvent(new PointerEvent('pointerup', pos))
      target.dispatchEvent(new MouseEvent('mouseup', pos))
      target.dispatchEvent(new MouseEvent('click', pos))
    }
    await press('ArrowRight', 'ArrowRight', 700)
    await press(' ', 'Space', 200)
    await delay(500)
    const after = state()
    const last = await sampleFrame()
    const changed = pixels && last ? pixels.some((p, i) => p !== last[i]) : null
    send({ type: 'probe', before, after, changed, errors })
  }
  let busy = false
  port.onmessage = async (event) => {
    if (event.data !== 'probe' || busy) return
    busy = true
    try {
      await play()
    } catch (error) {
      log('error', error)
      send({ type: 'probe', before: '', after: '', changed: null, errors })
    } finally {
      busy = false
    }
  }
})()
