// Run with: node tests/gameAgentPlay.electron.mjs
// Uses the project's actual Electron binary with its sandbox enabled.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'

const load = createRequire(import.meta.url)
if (!process.versions.electron) {
  const { buildSync } = await import('esbuild')
  const root = mkdtempSync(join(tmpdir(), 'agent-play-electron-'))
  try {
    for (const name of ['gameAgentPlayService', 'gamePlayScaffold']) {
      buildSync({
        entryPoints: ['src/main/services/' + name + '.ts'],
        bundle: true,
        platform: 'node',
        format: 'cjs',
        external: ['electron'],
        alias: { '@shared': resolve('src/shared') },
        outfile: join(root, name + '.cjs')
      })
    }
    const folder = join(root, 'sample')
    load(join(root, 'gamePlayScaffold.cjs')).writeNodeGamePlayScaffold(folder, '2d')
    const script = buildSync({
      entryPoints: [join(folder, 'src/main.js')],
      bundle: true,
      write: false,
      platform: 'browser'
    }).outputFiles[0].text
    const html = readFileSync(join(folder, 'index.template.html'), 'utf8').replace(
      '/*APP_JS*/',
      () => script
    )
    writeFileSync(join(root, 'sample.html'), html)
    const env = { ...process.env, AGENT_PLAY_FIXTURE: root }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawnSync(electron, [fileURLToPath(import.meta.url)], {
      env,
      windowsHide: true,
      timeout: 60000,
      stdio: 'inherit'
    })
    if (child.error) throw child.error
    process.exitCode = child.status ?? 1
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
} else {
  const { app, protocol, BrowserWindow } = electron
  const root = process.env.AGENT_PLAY_FIXTURE
  app.setPath('userData', root)
  protocol.registerSchemesAsPrivileged([
    { scheme: 'studio-gameplay', privileges: { standard: true, secure: true } }
  ])
  app.on('window-all-closed', () => {})
  app.whenReady().then(async () => {
    const { runGameAgentPlay: run } = load(join(root, 'gameAgentPlayService.cjs'))
    try {
      const sample = readFileSync(join(root, 'sample.html'), 'utf8')
      const seeds = ['public', 'private-holdout']
      const replay = await run({ html: sample, trusted: true, seeds })
      console.log(
        'Managed replay',
        replay.status,
        replay.runs.map((r) => [r.frames, r.fps, r.checks.length, r.changed]),
        replay.errors
      )
      if (replay.status !== 'pass') console.log(replay.runs[0]?.logs, replay.runs[0]?.checks)
      assert.equal(replay.status, 'pass')
      assert.equal(replay.runs.length, 2)
      assert.ok(
        replay.runs.every(
          (r) => r.deterministic && r.frames === 48 && r.checks.every((c) => c.passed)
        )
      )
      assert.ok(replay.screenshot.startsWith('data:image/jpeg;base64,'))
      assert.ok(!JSON.stringify(replay).includes(seeds[1]))
      assert.ok(replay.runs[0].collisions.some((hit) => hit.a === 'player' && hit.b === 'target'))
      const recorded = {
        seed: 'repeated',
        steps: [
          { code: 'KeyW', held: ['ArrowRight'], frames: 5 },
          { code: 'Restart', frames: 1 },
          { code: 'Wait', frames: 18, pointer: { kind: 'touch', down: true, x: 0.8, y: 0.2 } },
          { code: 'ArrowDown', held: ['KeyD'], frames: 2 }
        ],
        assertions: [
          { path: 'player.x', op: 'changed' },
          { path: 'player.y', op: 'changed' }
        ]
      }
      const repeat = () => run({ html: sample, trusted: true, plan: recorded, screenshot: false })
      const first = await repeat()
      const second = await repeat()
      assert.equal(first.status, 'pass')
      assert.equal(second.status, 'pass')
      assert.equal(first.runs[0].frames, 21)
      assert.equal(first.runs[0].after, second.runs[0].after)
      const impossible = await run({
        html: sample,
        trusted: true,
        plan: {
          ...recorded,
          assertions: [{ path: 'score', op: 'gte', value: 99999 }]
        }
      })
      assert.equal(impossible.status, 'fail')
      const legacy = `<body style="background:#246"><script>
        let seed,frame=0,active=true
        const loop=()=>{if(active)frame++; requestAnimationFrame(loop)}
        requestAnimationFrame(loop)
        window.__AIART_GAME_STATE__ = ()=>({seed,frame,x:frame})
        window.__AIART_STUDIO__={
          version:1,
          configure(input){active=input.active},
          reset(value){seed=value;frame=0},
          step(code,n){frame+=n}
        }
      </script>`
      const legacyRun = await run({
        html: legacy,
        trusted: true,
        plan: {
          steps: [{ code: 'ArrowRight', frames: 12 }],
          assertions: [{ path: 'x', op: 'eq', value: 12 }]
        }
      })
      assert.equal(legacyRun.status, 'pass', JSON.stringify(legacyRun.runs[0]?.checks))
      const incompatible = await run({
        html: legacy,
        trusted: true,
        plan: {
          steps: [{ code: 'KeyW', held: ['Space'], frames: 1 }],
          assertions: [{ path: 'x', op: 'gte', value: 0 }]
        }
      })
      assert.equal(incompatible.status, 'manual')
      assert.equal(incompatible.deterministic, false)
      console.log(
        'Collision observed. Replay matched across restarts, held keys and touchscreen inputs. Impossible assertion rejected.'
      )

      const html = `<body style="margin:0;background:#246">
      <canvas width="640" height="360" style="width:100%;height:100%"></canvas><script>
        const events=[]
        for (const name of ['keydown','keyup','pointerdown','pointerup','touchstart','touchend','mousedown','mouseup'])
          window.addEventListener(name,e=>events.push(e.type+':'+(e.code||e.pointerType||'')))
        window.__AIART_GAME_STATE__ = ()=>({events,require:typeof require,node:typeof process})
        window.__AIART_STUDIO__={version:1,reset(){throw Error('unexpected reset')},step(){}}
        console.info('input-ready')
      </script>`
      const point = { x: 0.5, y: 0.5, down: true }
      const input = await run({
        html,
        mode: 'play',
        plan: {
          steps: [
            { code: 'KeyW', held: ['Space'], frames: 2, pointer: { ...point, kind: 'mouse' } },
            { code: 'Wait', frames: 2, pointer: { ...point, kind: 'touch' } },
            { code: 'Wait', frames: 1 }
          ]
        }
      })
      if (input.status !== 'manual') console.log(input.errors, input.runs[0]?.logs)
      assert.equal(input.status, 'manual')
      assert.equal(input.deterministic, false)
      const state = JSON.parse(input.runs[0].after)
      assert.equal(state.node, 'undefined')
      assert.equal(state.require, 'undefined')
      for (const event of [
        'keydown:KeyW',
        'keyup:Space',
        'pointerdown:mouse',
        'mouseup:',
        'touchstart:',
        'touchend:'
      ])
        assert.ok(state.events.includes(event), event + JSON.stringify(state.events))
      assert.ok(input.runs[0].logs.some((line) => line.includes('input-ready')))
      console.log('Browser input', state.events)

      const blocked = await run({
        mode: 'observe',
        html: `<body style="background:#484">
      <script>
        fetch("https://example.invalid/").catch(()=>{})
        const popup=window.open("about:blank")
        let denied=false
        navigator.permissions.query({name:'geolocation'}).then(permission=>denied=permission.state==='denied')
        window.__AIART_GAME_STATE__=()=>({blocked:!popup,denied})
      </script><img src="file:///unavailable.png">`
      })
      assert.equal(blocked.status, 'fail')
      assert.equal(JSON.parse(blocked.runs[0].after).blocked, true)
      assert.equal(JSON.parse(blocked.runs[0].after).denied, true)
      assert.ok(blocked.errors.some((e) => /security policy|blocked|external/i.test(e)))
      console.log('Blocked network and local resources', blocked.errors.length)

      const controller = new AbortController()
      const pending = run({ html: '<script>while (true) {}</script>' }, controller.signal)
      setTimeout(() => controller.abort(), 350)
      assert.equal((await pending).status, 'cancelled')
      assert.equal(BrowserWindow.getAllWindows().length, 0)
      console.log('Cancelled blocked renderer. No open game window.')
      app.exit(0)
    } catch (error) {
      console.error(error)
      app.exit(1)
    }
  })
}
