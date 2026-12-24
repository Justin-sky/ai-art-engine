// Bundled as text, installed before any game script inside the opaque-origin iframe.
// Only bounded game state, selection, edits and a user-initiated canvas preview
// leave this document. The host never exposes its APIs to a game script.
;(() => {
  const script = document.currentScript
  if (script.dataset.seed) window.__GAME_SEED__ = decodeURIComponent(script.dataset.seed)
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
  let studio
  let active = true
  const playingMedia = new Set()
  function setActive(next) {
    if (active === next) return
    active = next
    if (!active) {
      for (const media of document.querySelectorAll('audio,video')) {
        if (!media.paused) {
          playingMedia.add(media)
          media.pause()
        }
      }
    } else {
      for (const media of playingMedia) if (media.isConnected) media.play().catch(() => {})
      playingMedia.clear()
    }
  }
  window.addEventListener(
    'load',
    () => {
      send({ type: 'ready' })
      try {
        const api = window.__AIART_STUDIO__
        if (
          api?.version === 1 &&
          ['connect', 'configure', 'apply', 'scene'].every((key) => typeof api[key] === 'function')
        ) {
          api.connect({
            select: (id) => send({ type: 'select', id }),
            drag: (id, x, y, z) => send({ type: 'drag', id, x, y, z })
          })
          if (
            api.inputVersion === 2 &&
            typeof api.perform === 'function' &&
            typeof api.finish === 'function'
          )
            send({ type: 'recorder' })
          send({ type: 'scene', scene: api.scene() })
          studio = api
          return
        }
      } catch (error) {
        log('warn', error)
      }
      send({ type: 'scene', scene: null })
    },
    { once: true }
  )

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
  // Fingerprints are compared locally. A separate capture request can only
  // serialize a small JPEG of the sandboxed game canvas, never the host window.
  function thumbnail(point, detail = false) {
    try {
      const canvas = document.querySelector('canvas')
      if (!canvas?.width || !canvas.height) return null
      const thumb = document.createElement('canvas')
      const scale = Math.min(
        (detail ? 960 : 384) / canvas.width,
        (detail ? 540 : 216) / canvas.height,
        1
      )
      thumb.width = Math.max(1, Math.round(canvas.width * scale))
      thumb.height = Math.max(1, Math.round(canvas.height * scale))
      const ctx = thumb.getContext('2d')
      ctx.drawImage(canvas, 0, 0, thumb.width, thumb.height)
      if (point) {
        const x = point.x * thumb.width
        const y = point.y * thumb.height
        for (const [width, color] of [
          [5, '#fff'],
          [3, '#df2441']
        ]) {
          ctx.lineWidth = width
          ctx.strokeStyle = color
          ctx.beginPath()
          ctx.arc(x, y, Math.max(11, thumb.width / 42), 0, Math.PI * 2)
          ctx.stroke()
        }
      }
      const image = thumb.toDataURL('image/jpeg', detail ? 0.86 : 0.76)
      if (detail && image.length > 700000) return thumbnail(point)
      return image.length <= (detail ? 700000 : 128000) ? image : null
    } catch {
      return null
    }
  }
  function feedback(cmd) {
    const canvas = document.querySelector('canvas')
    let point = cmd.point
    let object
    try {
      studio?.draw?.()
      if (point && canvas) {
        const rect = canvas.getBoundingClientRect()
        const scale = Math.min(rect.width / canvas.width, rect.height / canvas.height)
        const contain = getComputedStyle(canvas).objectFit === 'contain'
        const x =
          (point.x * innerWidth - rect.left - rect.width / 2) /
            (contain ? canvas.width * scale : rect.width) +
          0.5
        const y =
          (point.y * innerHeight - rect.top - rect.height / 2) /
            (contain ? canvas.height * scale : rect.height) +
          0.5
        if (!(x >= 0 && y >= 0 && x <= 1 && y <= 1)) {
          send({ type: 'outside', request: cmd.request })
          return
        }
        point = { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) }
      }
      const item = studio?.inspect?.(point, cmd.selected)
      if (item)
        object = {
          id: item.id,
          label: item.label,
          x: item.x,
          y: item.y,
          z: item.z,
          size: item.size,
          range: item.range,
          color: item.color
        }
    } catch (error) {
      log('warn', error)
    }
    const current = state()
    const capture = studio?.inputs?.()
    send({
      type: 'feedback',
      request: cmd.request,
      state: current,
      point,
      object,
      image: thumbnail(point, true),
      recording: capture ? { ...capture, after: current } : undefined
    })
  }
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
  let lastFrame = null
  function replay(plan, request) {
    const saved = studio.save()
    let sampleResult
    try {
      studio.reset(plan.seed)
      const before = state()
      const pixels = sample()
      if (studio.inputVersion === 2 && typeof studio.run === 'function') studio.run(plan.steps)
      else for (const step of plan.steps) studio.step(step.code, step.frames, step)
      const after = state()
      const last = sample()
      // Preserve evidence before restoring the user's previous live position.
      lastFrame = thumbnail()
      const changed = pixels && last ? pixels.some((p, i) => p !== last[i]) : null
      sampleResult = { type: 'probe', before, after, changed, request, deterministic: true }
    } finally {
      studio.restore(saved)
    }
    send({ ...sampleResult, errors })
  }
  async function play(request) {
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
    const last = await new Promise((resolve) =>
      requestAnimationFrame(() => {
        lastFrame = thumbnail()
        resolve(sample())
      })
    )
    const changed = pixels && last ? pixels.some((p, i) => p !== last[i]) : null
    send({ type: 'probe', before, after, changed, errors, ...(request ? { request } : {}) })
  }
  let busy = false
  let performing = 0
  port.onmessage = async (event) => {
    const cmd = event.data
    const request = cmd?.request
    try {
      if (cmd?.type === 'configure') {
        setActive(cmd.active !== false)
        studio?.configure(cmd)
        return
      }
      if (cmd?.type === 'apply') {
        if (!performing) studio?.apply(cmd.object)
        return
      }
      if (cmd?.type === 'feedback') {
        if (studio) feedback(cmd)
        else requestAnimationFrame(() => feedback(cmd))
        return
      }
      if (cmd?.type === 'perform') {
        if (!active || busy || performing || studio?.inputVersion !== 2) {
          send({ type: 'finished', request })
          return
        }
        performing = request
        const progress = (frames) => send({ type: 'progress', request, frames })
        const done = (data, complete) => {
          performing = 0
          const after = state()
          lastFrame = thumbnail()
          send({
            type: 'finished',
            request,
            after,
            complete,
            recording: !cmd.steps && data.frames ? { ...data, after } : undefined
          })
        }
        if (!studio.perform(cmd, progress, done)) {
          performing = 0
          send({ type: 'finished', request })
        }
        return
      }
      if (cmd?.type === 'restartInput') {
        if (performing === request) studio?.restartInput?.()
        return
      }
      if (cmd?.type === 'finish') {
        if (performing === request) studio?.finish()
        return
      }
      if (cmd?.type === 'capture') {
        if (cmd.source === 'replay') {
          send({ type: 'capture', request, image: lastFrame })
          return
        }
        requestAnimationFrame(() => {
          try {
            studio?.draw?.()
            send({ type: 'capture', request, image: thumbnail() })
          } catch (error) {
            log('warn', error)
            send({ type: 'capture', request, image: null })
          }
        })
        return
      }
      if ((cmd !== 'probe' && cmd?.type !== 'probe') || busy || !active || performing) return
      busy = true
      lastFrame = null
      try {
        if (cmd.extended && studio?.inputVersion !== 2) {
          send({ type: 'probe', before: '', after: '', changed: null, errors, request })
        } else if (
          cmd.plan &&
          studio &&
          ['save', 'reset', 'step', 'restore'].every((key) => typeof studio[key] === 'function')
        )
          replay(cmd.plan, request)
        else await play(request)
      } finally {
        busy = false
      }
    } catch (error) {
      log('error', error)
      if (performing === request && (cmd?.type === 'perform' || cmd?.type === 'finish')) {
        performing = 0
        send({ type: 'finished', request })
      }
      if (cmd === 'probe' || cmd?.type === 'probe')
        send({
          type: 'probe',
          before: '',
          after: '',
          changed: null,
          errors,
          ...(request ? { request } : {})
        })
    }
  }
})()
