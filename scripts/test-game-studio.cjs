/** Run with npm run test:game-studio [-- --xddq | --analysis]. Uses a fresh in-memory partition. */
const { app, BrowserWindow } = require('electron')
const { readFileSync, mkdirSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { createServer } = require('node:http')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')

const output = resolve(__dirname, '../.aiartengine-tmp/game-studio-test')
const profile = join(output, 'profile')
mkdirSync(profile, { recursive: true })
app.setPath('userData', profile)
app.disableHardwareAcceleration()

function largeCatalog() {
  // Use the exact same fixture as the Node stress suite, including its 50,000-row curve.
  const outfile = join(output, 'fixture.cjs')
  require('esbuild').buildSync({
    entryPoints: [resolve(__dirname, 'lib/gameStudioFixture.ts')],
    format: 'cjs',
    platform: 'node',
    outfile
  })
  const { largeFixture } = require(outfile)
  return largeFixture(
    require('../examples/game-build/arena.build.json'),
    require('../examples/game-build/arena.numerical.json')
  )
}

// Only serve the build and its asset hashes, on a local ephemeral port.
const server = createServer((req, res) => {
  const uri = req.url.split('?')[0]
  if (uri === '/assets/logo-mark.png') {
    res.setHeader('Content-Type', 'image/png')
    return res.end(readFileSync(resolve(__dirname, '../website/assets/logo-mark.png')))
  }
  const asset = /^\/assets\/([\w.-]+\.(js|css))$/.exec(uri)
  if (uri !== '/' && !asset) return res.writeHead(404).end()
  res.setHeader(
    'Content-Type',
    !asset ? 'text/html; charset=utf-8' : asset[2] === 'css' ? 'text/css' : 'text/javascript'
  )
  try {
    res.end(readFileSync(join(output, 'dist', asset ? 'assets/' + asset[1] : 'index.html')))
  } catch {
    res.writeHead(404).end()
  }
})

async function verifyXddq({ win, url, runInPage, check, click, change, tab, installModels }) {
  const started = performance.now()
  const doc = require('../examples/game-build/xddq.build.json')
  const numerical = require('../examples/game-build/xddq.numerical.json')
  const directory = join(output, 'xddq')
  mkdirSync(directory, { recursive: true })
  async function capture(name) {
    await runInPage(async () => {
      await document.fonts.ready
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    })
    const screenshot = await win.webContents.capturePage()
    assert(!screenshot.isEmpty(), 'Empty capture for ' + name)
    writeFileSync(join(directory, name + '.png'), screenshot.toPNG())
  }
  async function matchup() {
    await check('[data-impact-rate]')
    const ui = await runInPage(() => {
      const text = (selector) => document.querySelector(selector)?.innerText
      return {
        own: document.querySelector('[data-impact-own]').value,
        opponent: document.querySelector('[data-impact-opponent]').value,
        rate: text('[data-impact-rate]'),
        delta: text('[data-impact-delta]'),
        record: text('.performance .legend'),
        inputs: Array.from(document.querySelectorAll('.input-path .sim-value'), (v) =>
          Number(v.innerText.replaceAll(',', ''))
        ),
        tiers: Array.from(document.querySelectorAll('.pipeline .b-row'), (v) => v.innerText)
      }
    })
    assert.equal(ui.own, 'burst1')
    assert.equal(ui.opponent, 'evade1')
    const bindings = { ...doc.bindings.self, ...doc.bindings.other }
    const mapped = numerical.inputs.filter((input) => bindings[input.id])
    assert.equal(ui.inputs.length, mapped.length)
    ui.inputs = Object.fromEntries(mapped.map(({ id }, i) => [id, ui.inputs[i]]))
    return ui
  }

  async function alignLoadout() {
    await runInPage(() => {
      const slots = document.querySelectorAll('.pipeline .slot-input')
      slots[0].parentElement.scrollTop = slots[3].offsetTop - slots[0].offsetTop
      const inputs = document.querySelectorAll('.pipeline .input-path')
      inputs[0].parentElement.scrollTop = inputs[3].offsetTop - inputs[0].offsetTop
    })
  }
  win.setContentSize(1480, 890)
  await installModels(doc, numerical)
  await win.loadURL(url + '?lang=zh')
  await tab('impact')
  await check('[data-formula-dependencies] [data-dependency]')
  const before = await matchup()
  const blood = '[data-impact-slot="blood"]:nth-of-type(4)'
  const mount = '[data-impact-slot="mount"]'
  await check(blood, (el) => el?.value === 'tiger')
  await check(mount, (el) => el?.value === 'resistCounter')
  await alignLoadout()
  await capture('before')
  await click('[data-impact-pin]')
  await change(blood, 'azure')
  await check('[data-impact-rate]', (el) => !el)
  const withBlood = await matchup()
  await change(mount, 'resistEvade')
  await check('[data-impact-rate]', (el) => !el)
  const tuned = await matchup()
  assert(tuned.delta)
  assert.equal(withBlood.inputs.critA - before.inputs.critA, 9)
  assert.equal(withBlood.inputs.comboA - before.inputs.comboA, 7)
  assert.equal(tuned.inputs.antiEvadeA - withBlood.inputs.antiEvadeA, 32)
  assert.equal(tuned.inputs.antiCounterA - withBlood.inputs.antiCounterA, -32)
  assert(tuned.tiers.some((text) => text.includes('2 → 4')))
  const summary = [before, withBlood, tuned].map(({ rate, record, inputs, delta }) => ({
    rate: Number.parseFloat(rate.replace(',', '.')),
    record,
    delta,
    crit: inputs.critA,
    combo: inputs.comboA,
    antiEvade: inputs.antiEvadeA
  }))
  console.log('[xddq]', JSON.stringify(summary))
  assert.deepEqual(
    summary.map((row) => row.rate),
    [0.78, 1.56, 48.83]
  )
  await alignLoadout()
  await capture('impact')

  win.setContentSize(1480, 845)
  await change('[data-formula-dependencies] select', 'pEvadeB')
  await check('[data-formula-dependencies] .sim-value', (el) => el?.innerText.trim() === '14')
  await change('.replay-controls input[type=range]', 13, 'input')
  await check('.replay-strip .active small', (el) => el?.innerText.includes('3 · 2'))
  await click('[data-process-replay] input[type=checkbox]')
  await check('.replay-values tbody tr.changed code')
  const pets = await runInPage(() =>
    Array.from(document.querySelectorAll('.replay-values tbody tr'))
      .filter((tr) => tr.cells[0].innerText.includes('petHit'))
      .map((tr) => Number(tr.cells[3].innerText))
  )
  assert.deepEqual(pets, [82, 41])
  await runInPage(() => {
    const pane = document.querySelector('[data-build-impact]')
    pane.scrollTop = pane.scrollHeight
  })
  await capture('replay')

  win.setContentSize(1480, 905)
  await tab('network')
  const query = '[data-synergy-map] input[type=search]'
  await change(query, 'azureLine', 'input')
  await click('[data-map-rule="azureLine"]')
  await check('[data-map-rule="azureLine"].active.lit small', (el) =>
    el?.innerText.includes('4 / 4')
  )
  await change(query, '', 'input')
  await check('[data-map-rule="azureLine"].active.lit')
  await check('[data-effect-edge="azureLine/crit"].applied')
  await check('[data-effect-edge="azureLine/combo"].applied')
  await check('[data-impact-bar] .accent')
  await capture('network')

  await tab('archetypes')
  await click('[data-archetypes] .b-content > .b-line > button.sim-primary')
  await check('[data-archetype-network] .network', (el) => !!el, 120000)
  for (const id of ['burst', 'evade', 'counter', 'stun']) {
    await check('[data-archetype="' + id + '"]', (el) =>
      el?.closest('tr').querySelector('.bar').innerText.includes('2 · 25%')
    )
  }
  await click('[data-archetype="burst"]')
  await runInPage(() => {
    const pane = document.querySelector('[data-archetypes]')
    const rules = document.querySelector('[data-archetype-network]').previousElementSibling
    pane.scrollTop += rules.getBoundingClientRect().top - pane.getBoundingClientRect().top - 14
  })
  await capture('archetypes')

  await tab('matrix')
  await check('[data-build-matrix]', (el) => el?.querySelectorAll('button').length === 56)
  const pairRate = await runInPage(
    () => document.querySelector('[data-build-matrix] tbody tr td:nth-of-type(2) strong').innerText
  )
  assert.equal(pairRate, tuned.rate, 'The full matrix and the same live matchup must agree')
  console.log('[xddq] Screenshots:', directory)
  console.log('[xddq] Scenario time (ms):', Math.round(performance.now() - started))
}

async function run() {
  await app.whenReady()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const win = new BrowserWindow({
    show: false,
    width: 1440,
    height: 920,
    webPreferences: {
      partition: 'studio-test',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  })
  const errors = []
  win.webContents.on('render-process-gone', (_, details) => errors.push(details.reason))
  win.webContents.on('console-message', (event) => {
    if (event.level === 'error') errors.push(event.message)
  })
  const runInPage = (fn, ...args) =>
    win.webContents.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  async function check(selector, predicate = (el) => !!el, timeout = 15000) {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      const matches = await win.webContents.executeJavaScript(
        '(' + predicate.toString() + ')(document.querySelector(' + JSON.stringify(selector) + '))'
      )
      if (matches) return
      await wait(50)
    }
    throw new Error('Timeout waiting for ' + selector + ' ' + predicate + ' ' + errors.join(' '))
  }
  async function click(selector) {
    await check(selector, (el) => el && !el.disabled)
    await runInPage((s) => document.querySelector(s).click(), selector)
  }
  const change = (selector, value, type = 'change') =>
    runInPage(
      (s, v, t) => {
        const el = document.querySelector(s)
        el.value = v
        el.dispatchEvent(new Event(t, { bubbles: true }))
      },
      selector,
      value,
      type
    )
  const tab = (id) => click('[data-build-tab="' + id + '"]')
  const installModels = (doc, numerical) =>
    runInPage(
      (build, numbers) => {
        for (const [suffix, value] of [
          ['.build@1', build],
          ['.numerical@1', numbers]
        ]) {
          const key = Object.keys(localStorage).find((k) => k.endsWith(suffix))
          if (!key) throw new Error('Missing persisted model ' + suffix)
          localStorage.setItem(key, JSON.stringify(value))
        }
      },
      doc,
      numerical
    )
  const url = 'http://127.0.0.1:' + server.address().port + '/'
  await win.loadURL(url + '?lang=zh')
  if (process.argv.includes('--analysis')) {
    await require('./lib/testAnalysisStudio.cjs')({
      win,
      url,
      output,
      check,
      click,
      change,
      runInPage
    })
    if (errors.length) throw new Error(errors.join('\n'))
    return
  }
  await click('[data-open-build]')
  await click('[data-open-arena]')
  await check('[data-impact-bar] .accent')
  if (process.argv.includes('--xddq')) {
    await verifyXddq({ win, url, runInPage, check, click, change, tab, installModels })
    if (errors.length) throw new Error(errors.join('\n'))
    console.log('XDDQ UI checks passed')
    return
  }
  await win.loadURL(url + '?lang=zh')
  await tab('impact')
  await check('[data-impact-rate]', (el) => el?.innerText === '18.36%')
  await check(
    '[data-formula-dependencies]',
    (el) => el?.querySelectorAll('[data-dependency]').length === 12
  )
  await click('.replay-controls button:nth-child(3)')
  await check('.replay-strip .active b', (el) => el?.innerText.includes('护甲'))
  await click('[data-impact-pin]')
  await change('[data-impact-slot="relic"]:nth-of-type(2)', 'wing')
  await check('[data-impact-rate]', (el) => !el)
  await check('[data-impact-delta]')
  await check('[data-impact-rate]', (el) => el?.innerText === '39.06%')
  await tab('board')
  await check('.b-network [data-target=power].on')
  await check('.b-network [data-target=chance]', (el) => el && !el.classList.contains('on'))
  await tab('network')
  await click('[data-map-rule="emberBond"]')
  await click('[data-preview-path]')
  await check('[data-save-path]')
  await tab('archetypes')
  await click('[data-build-run]')
  await check('[data-archetype-network] .network')
  await change('[data-assign="mixed"]', 'stone')
  await check('[data-archetype-network] .network')
  await tab('matrix')
  await check('[data-build-matrix]', (el) => el?.querySelectorAll('button').length === 12)
  await click('[data-build-matrix] button')
  await check('[data-replay] .replay-controls')
  await click('[data-open-numerical]')
  await click('[data-number-tab="processes"]')
  await click('[data-run-replay]')
  await click('.replay-controls .sim-primary')
  await check('.replay-controls input[type=range]', (el) => el?.valueAsNumber > 0)
  await click('[data-number-tab="formulas"]')
  await click('[data-formula-dependencies] .formula-open')
  await change('dialog[open] textarea', 'max(1,2,100)', 'input')
  await change('dialog[open] select', 'sum')
  await click('dialog[open] .fx-controls .fx-grow + button')
  await check('dialog[open] textarea', (el) => el?.value === 'sum(1,2,100)')
  await check('dialog[open] output', (el) => el?.textContent.trim() === '103')
  await change('dialog[open] textarea', 'sum([2,3])', 'input')
  await check('dialog[open] .term.arr:not(.quiet)')
  await click('dialog[open] header .fx-primary')
  await click('[data-open-build]')
  await check('[data-build-tab="matrix"].active')
  await check('[data-build-matrix]', (el) => !el)
  await win.loadURL(url + '?lang=en')
  win.setContentSize(800, 760)
  await tab('impact')
  await check('[data-build-impact] h2', (el) => el?.textContent === 'Live matchup')
  await check('[data-impact-rate]')
  await click('[data-open-economy]')
  await check('.mx-topbar input[type=checkbox]', (el) => el && !el.checked)

  const { doc, numerical } = largeCatalog()
  await installModels(doc, numerical)
  const timings = {}
  let started = performance.now()
  async function record(label) {
    const nodes = await runInPage(() => document.getElementsByTagName('*').length)
    timings[label] = { ms: Math.round(performance.now() - started), nodes }
    console.log('[synthetic]', label, timings[label])
    assert(nodes < 15000, label + ' unexpectedly rendered ' + nodes + ' elements')
    started = performance.now()
  }
  win.setContentSize(1440, 920)
  await win.loadURL(url + '?lang=en')
  await click('[data-open-build]')
  await tab('components')
  await check('[data-entry="item0"]')
  assert((await runInPage(() => document.querySelectorAll('[data-entry]').length)) <= 64)
  await check('[data-build-add]', (el) => el?.disabled)
  await record('openCatalog')
  await tab('network')
  await change('[data-synergy-map] input[type=search]', 'item4095', 'input')
  await check('[data-map-item="item4095"]')
  await record('networkSearch')
  await tab('impact')
  await check('[data-impact-rate]')
  await check('[data-build-impact] .replay-controls')
  await record('liveMatch')
  await click('[data-impact-pin]')
  for (const id of ['item513', 'item514', 'item515']) {
    await click('[data-open-slot="slot0"]')
    await change('.slot-input input[type=search]', id, 'input')
    await check('[data-impact-slot="slot0"] option[value="' + id + '"]')
    await change('[data-impact-slot="slot0"]', id)
    await check('[data-open-slot="slot0"]', (el) => !!el)
  }
  await check('[data-impact-rate]')
  await check('[data-open-slot="slot0"]', (el) => el?.innerText.includes('item515'))
  await record('threeEditsAndRecompute')
  await tab('archetypes')
  await click('[data-build-run]')
  await check('[data-archetype-network] .network', (el) => !!el, 120000)
  await record('fullAnalysis')
  await click('[data-open-numerical]')
  await click('[data-number-tab="formulas"]')
  await check('[data-add-number="formulas"]', (el) => el?.disabled)
  await change('[data-formula-dependencies] select', 'tunedB253')
  await click('[data-locate-number]')
  await check('[data-number-index="511"]', (el) => el?.contains(document.activeElement))
  assert((await runInPage(() => document.querySelectorAll('[data-number-index]').length)) <= 48)
  await record('formula512')
  await click('[data-number-tab="processes"]')
  await click('[data-run-replay]')
  await check('.replay-strip .active')
  await record('replay')
  console.log('Synthetic UI timings:', JSON.stringify(timings))
  if (errors.length) throw new Error(errors.join('\n'))
  console.log('Game studio UI checks passed')
}
const watchdog = setTimeout(() => {
  console.error('Game studio UI test exceeded 240 seconds')
  app.exit(1)
}, 240000)
watchdog.unref()
run().then(
  () => app.exit(0),
  (error) => {
    console.error(error)
    app.exit(1)
  }
)
