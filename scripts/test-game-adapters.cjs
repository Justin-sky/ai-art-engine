/* eslint-disable @typescript-eslint/no-require-imports -- Electron CommonJS main entry */
const { app, BrowserWindow } = require('electron')
const { resolve, dirname, join } = require('node:path')
const { mkdirSync, writeFileSync } = require('node:fs')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')
/* eslint-enable @typescript-eslint/no-require-imports */

assert(
  process.argv[2] && process.argv[3],
  'Usage: electron scripts/test-game-adapters.cjs cards.html shop.html'
)
const cards = resolve(process.argv[2]),
  shop = resolve(process.argv[3])
const out = join(dirname(cards), 'checks')
mkdirSync(out, { recursive: true })
app.setPath('userData', join(out, 'adapter-test-profile'))
app.disableHardwareAcceleration()

async function run() {
  await app.whenReady()
  const win = new BrowserWindow({
    show: false,
    width: 1520,
    height: 1080,
    webPreferences: {
      partition: 'adapter-smoke',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  })
  const errors = []
  win.webContents.on('console-message', (event) => {
    if (event.level === 'error') errors.push(event.message.slice(0, 300))
  })
  win.webContents.on('render-process-gone', (_, e) => errors.push(e.reason))
  function page(fn, ...args) {
    return win.webContents.executeJavaScript(
      '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')'
    )
  }
  const exists = (s) => page((s) => !!document.querySelector(s), s)
  const read = (s, key = 'textContent') => page((s, k) => document.querySelector(s)?.[k], s, key)
  const count = (s) => page((s) => document.querySelectorAll(s).length, s)
  async function check(s) {
    const deadline = Date.now() + 25000
    while (Date.now() < deadline) {
      if (errors.length) throw Error(errors.join('\n'))
      if (await exists(s)) return
      await wait(70)
    }
    throw Error('Missing ' + s + ' · ' + (await page(() => document.body.innerText.slice(0, 1200))))
  }
  async function click(s) {
    await check(s)
    await page((s) => document.querySelector(s).click(), s)
  }
  async function set(s, value, index = 0) {
    await check(s)
    await page(
      (s, v, i) => {
        const field = document.querySelectorAll(s)[i]
        field.value = String(v)
        if (field.value !== String(v)) throw Error(s + ' · invalid test input ' + v)
        field.dispatchEvent(
          new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })
        )
      },
      s,
      value,
      index
    )
  }
  const tab = (k) => click('[data-analysis-tab="' + k + '"]')
  const overview = () => check('[data-analysis-ready="true"]')
  const value = (k) => read('[data-analysis-value="' + k + '"]', 'value')
  async function capture(name, s, block = 'start') {
    await page(
      async (s, block) => {
        await document.fonts.ready
        document.querySelector(s).scrollIntoView({ block, behavior: 'instant' })
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
      },
      s,
      block
    )
    await wait(200)
    const image = await win.webContents.capturePage()
    assert(!image.isEmpty())
    writeFileSync(join(out, name + '.png'), image.toPNG())
  }
  async function repo() {
    await tab('repo')
    await check('[data-repo-mapping]')
    if (!(await read('[data-repo-mapping]', 'open'))) await click('[data-repo-mapping] summary')
    await check('[data-repo-audit]')
  }
  const audit = (k) => '[data-repo-audit="' + k + '"]'
  const mapped = (k) => exists(audit(k) + ' .evidence.current')
  async function inspect(k, raw, converted) {
    assert(await mapped(k))
    const evidence = audit(k) + ' .evidence.current'
    assert.equal(Number(await read(evidence + ' b')), raw)
    await click(evidence)
    await check('[data-repo-preview]')
    assert.equal(await read('[data-repo-target]', 'value'), k)
    assert.equal(Number(await read('[data-repo-preview]')), converted)
  }

  await win.loadFile(cards)
  await overview()
  assert.equal(await value('attr.power'), '12')
  const original = await read('[data-analysis-lineup]', 'value')
  await repo()
  await inspect('attr.power', 1200, 12)
  await capture('01-cards-sources', '[data-repo-mapping]')
  await tab('impact')
  await set('[data-impact-key]', 'attr.power')
  await set('[data-impact-value]', 15)
  await check('[data-impact-ready]')
  const damage = '[data-impact-row="formula.damageA"]'
  assert(await exists(damage))
  assert.notEqual(await read(damage + ' > span'), await read(damage + ' > b'))
  assert(await exists('[data-impact-apply]:enabled'))
  await click('[data-impact-tune="formula.damageA"]')
  await check('[data-balance-goal]')
  assert.equal(await read('[data-balance-key]', 'value'), 'attr.power')
  assert.equal(await read('[data-balance-metric]', 'value'), 'formula.damageA')
  assert(Number(await read('[data-balance-goal]', 'value')) > 18)
  await tab('impact')
  await set('[data-impact-key]', 'attr.power')
  await set('[data-impact-value]', 15)
  await check('[data-impact-ready]')
  const changed = await count('[data-impact-row]')
  await click('[data-impact-filter]')
  assert((await count('[data-impact-row]')) > changed)
  await click('[data-impact-filter]')
  await set('[data-impact-value]', 999999)
  await check('[data-impact-error]')
  assert(await exists('[data-impact-apply]:disabled'))
  assert(!(await exists('[data-impact-ready]')))
  const alternate = await page(
    (old) =>
      Array.from(document.querySelector('[data-impact-loadout]').options).find(
        (x) => x.value !== old
      )?.value,
    original
  )
  assert(alternate)
  await set('[data-impact-loadout]', alternate)
  await set('[data-impact-value]', 15)
  await check('[data-impact-ready]')
  assert.equal(await count('[data-impact-build]'), 2)
  const views = await page(() =>
    Array.from(
      document.querySelectorAll('[data-impact-build]'),
      (el) => el.querySelector('.ga-tag')?.textContent
    )
  )
  assert(views[0] && views[1])
  assert.notEqual(views[0], views[1])
  await capture('02-cards-impact', '[data-impact]')
  await click('[data-impact-apply]:enabled')
  await overview()
  assert.equal(await value('attr.power'), '15')
  assert.equal(await read('[data-analysis-lineup]', 'value'), alternate)
  await repo()
  assert(!(await mapped('attr.power')))
  assert(await mapped('attr.health'))
  await win.loadFile(cards)
  await overview()
  assert.equal(await value('attr.power'), '12')
  assert.equal(await read('[data-analysis-lineup]', 'value'), original)
  console.log('Cards · source scale, impact, invalid input, loadout, copy and original verified')

  await win.loadFile(shop)
  await overview()
  assert.equal(await value('input.price'), '14')
  await repo()
  await inspect('input.price', 14, 14)
  await tab('tune')
  await click('[data-balance-open]')
  assert(await exists('[data-tune-run]'))
  assert.equal(await count('[data-balance-key]'), 2)
  await set('[data-balance-key]', 'input.price', 0)
  await set('[data-balance-key]', 'input.production', 1)
  await set('[data-balance-metric]', 'formula.gain')
  await set('[data-balance-goal]', 63)
  for (const [i, min, max] of [
    [0, 13, 17],
    [1, 5, 8]
  ]) {
    await set('[data-balance-min]', min, i)
    await set('[data-balance-max]', max, i)
  }
  await click('[data-balance-add-guard]')
  await set('[data-balance-guard]', 'formula.margin')
  await set('[data-balance-guard-min]', 100)
  await set('[data-balance-budget]', 160)
  await set('[data-balance-samples]', 100)
  assert(await exists('[data-balance-run]:disabled'))
  await set('[data-balance-budget]', 20)
  await set('[data-balance-samples]', 4)
  await set('[data-balance-validation]', 8)
  await click('[data-balance-run]:enabled')
  await check('[data-balance-options]')
  assert(!(await exists('[data-balance-choose]')))
  assert(await exists('[data-balance-apply]:disabled'))
  await set('[data-balance-guard-min]', 8)
  await set('[data-balance-guard-max]', 9)
  assert(!(await exists('[data-balance-options]')))
  await capture('03-shop-constraints', '.multi')
  async function choose() {
    await click('[data-balance-run]:enabled')
    await check('[data-balance-choose]')
    assert(await exists('[data-balance-apply]:disabled'))
    await click('[data-balance-choose]')
    await check('[data-balance-preview]')
    assert(await exists('[data-balance-apply]:enabled'))
    const details = await read('[data-balance-preview]')
    assert(details.includes('formula.gain') && details.includes('63'))
    assert.equal(
      await read('[data-balance-options] .candidate.active tbody tr:first-child td:nth-child(3) b'),
      '63'
    )
  }
  await choose()
  await capture('04-shop-tuning', '[data-balance-options]')
  await set('[data-balance-goal]', 62)
  assert(!(await exists('[data-balance-preview]')))
  assert(!(await exists('[data-balance-apply]:enabled')))
  await set('[data-balance-goal]', 63)
  await choose()
  await capture('05-shop-preview', '[data-balance-preview]', 'center')
  await click('[data-balance-apply]:enabled')
  await overview()
  assert.equal(await value('input.price'), '16')
  assert.equal(await value('input.production'), '7')
  assert.equal(await value('input.cost'), '7')
  await repo()
  assert(!(await mapped('input.price')))
  assert(!(await mapped('input.production')))
  assert(await mapped('input.cost'))
  assert(await mapped('input.capital'))
  await win.loadFile(shop)
  await overview()
  assert.equal(await value('input.price'), '14')
  assert.equal(await value('input.production'), '6')
  if (process.argv[4]) {
    await win.loadFile(resolve(process.argv[4]))
    await overview()
    assert.equal(await value('input.coal'), '5')
    await tab('levels')
    await click('[data-level-tab="draft"]')
    await click('[data-draft-tab="battle"]')
    await check('[data-stage-policy="priority"] button:enabled')
    await click('[data-stage-policy="priority"] button')
    await check('[data-stage-step="orderB"]')
    await check('[data-stage-replay]')
    assert.equal(await count('[data-stage-step]'), 2)
    assert(!(await exists('[data-stage-error]')))
    await capture('06-foundry-stage', '[data-stage-panel]')
    console.log('Foundry · native model, levels, draft choices and replay verified')
  }
  assert.deepEqual(errors, [])
  console.log(
    'Shop · budget, guard rejection, validation, stale preview, 42 → 63 and link preservation verified',
    out
  )
}
setTimeout(() => app.exit(1), 145000).unref()
run().then(
  () => app.exit(0),
  (e) => {
    console.error(e)
    app.exit(1)
  }
)
