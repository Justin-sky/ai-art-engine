/** Run with Electron after building the playground in .aiartengine-tmp/levels-studio/dist.
 * Optional arguments: --intl PATH --xddq PATH --offline --draft --draft-battle. The draft scenario
 * uses INTL only. For a pinned offline build, --battle-reference can point to
 * check-draft-campaign.mjs output for the same snapshot. Projects stay local.
 */
const { app, BrowserWindow } = require('electron')
const { execFile } = require('node:child_process')
const { createHash } = require('node:crypto')
const { promisify } = require('node:util')
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { createServer } = require('node:http')
const { basename, join, resolve } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')

const root = resolve(__dirname, '../.aiartengine-tmp')
const output = process.env.LEVELS_STUDIO_OUTPUT
  ? resolve(process.env.LEVELS_STUDIO_OUTPUT)
  : join(root, 'levels-studio')
const offline = process.argv.includes('--offline')
const battle = process.argv.includes('--draft-battle')
const draft = process.argv.includes('--draft') || battle
const profile = join(output, 'profile')
mkdirSync(profile, { recursive: true })
app.setPath('userData', profile)
app.disableHardwareAcceleration()

function project(name, fallback) {
  const i = process.argv.indexOf('--' + name)
  if (i >= 0) {
    assert(
      process.argv[i + 1] && !process.argv[i + 1].startsWith('--'),
      'Expected --' + name + ' PATH'
    )
    return resolve(process.argv[i + 1])
  }
  return resolve(process.env['LEVELS_' + name.toUpperCase()] || join(root, fallback))
}

// Only serve the static build. The project files never appear at an HTTP URL.
const server = createServer((req, res) => {
  const uri = req.url.split('?')[0]
  const asset = /^\/assets\/([\w.-]+\.(js|css))$/.exec(uri)
  const logo = uri === '/assets/logo-mark.png'
  if (uri !== '/' && !asset && !logo) return res.writeHead(404).end()
  try {
    if (logo) {
      res.setHeader('Content-Type', 'image/png')
      return res.end(readFileSync(resolve(__dirname, '../website/assets/logo-mark.png')))
    }
    res.setHeader(
      'Content-Type',
      !asset ? 'text/html; charset=utf-8' : asset[2] === 'css' ? 'text/css' : 'text/javascript'
    )
    res.end(readFileSync(join(output, 'dist', asset ? 'assets/' + asset[1] : 'index.html')))
  } catch {
    res.writeHead(404).end()
  }
})

// Check the UI against the matching simulation. V2 and V3 share rewards but
// differ in encounters, so wave IDs cannot determine the expected clear rates.
async function referenceRates(file, raw) {
  const i = process.argv.indexOf('--battle-reference')
  const json =
    i >= 0
      ? readFileSync(resolve(process.argv[i + 1]), 'utf8')
      : (
          await promisify(execFile)(
            process.execPath,
            [join(__dirname, 'check-draft-campaign.mjs'), file],
            { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true }
          )
        ).stdout
  const result = JSON.parse(json)
  assert.equal(result.sha256, createHash('sha256').update(raw).digest('hex'))
  assert.equal(result.seed, 2026)
  assert.equal(result.samples, 32)
  assert.equal(result.loadout, 'suit1')
  assert.equal(String(result.stage), '10001')
  return result.comparison.rows.map((row) => Number(((row.clear * 100) / 32).toFixed(2)) + '%')
}

async function verify(name, file) {
  const raw = readFileSync(file, 'utf8')
  const fixture = JSON.parse(raw)
  assert.equal(fixture.schema, 'analysis@1')
  const win = new BrowserWindow({
    show: false,
    width: 1480,
    height: 960,
    useContentSize: true,
    webPreferences: {
      partition: 'levels-' + name,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })
  const errors = []
  win.webContents.on('render-process-gone', (_, details) => errors.push(details.reason))
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') errors.push(e.message)
  })
  const page = (fn, ...args) =>
    win.webContents.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  async function check(selector) {
    const deadline = Date.now() + 45000
    while (Date.now() < deadline) {
      if (errors.length) throw Error(errors.join('\n'))
      if (battle) {
        const problem = await page(
          () => document.querySelector('[data-draft-battle-error]')?.innerText
        )
        if (problem) throw Error(problem)
      }
      if (await page((s) => !!document.querySelector(s), selector)) return
      await wait(80)
    }
    throw Error('Timed out waiting for ' + selector)
  }
  async function click(selector) {
    await check(selector + ':not(:disabled)')
    await page((s) => document.querySelector(s).click(), selector)
  }
  async function capture(suffix) {
    await page(async () => {
      await document.fonts.ready
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    })
    const shot = await win.webContents.capturePage()
    assert(!shot.isEmpty())
    writeFileSync(
      join(output, (offline ? 'offline-' : '') + name + '-' + suffix + '.png'),
      shot.toPNG()
    )
  }
  async function upload(selector, filename, data) {
    await check(selector)
    await page(
      (selector, filename, data) => {
        const dt = new DataTransfer()
        dt.items.add(new File([data], filename, { type: 'application/json' }))
        const picker = document.querySelector(selector)
        picker.files = dt.files
        picker.dispatchEvent(new Event('change', { bubbles: true }))
      },
      selector,
      filename,
      data
    )
  }
  async function compare() {
    const count = name === 'intl' ? 12 : 8
    await click('[data-level-compare]')
    await check(
      '[data-level-result] table:first-of-type tbody tr:nth-child(' + count + ') button[title]'
    )
    await check('[data-level-compare]:not(:disabled)')
    const ids = await page(() =>
      Array.from(
        document.querySelector('[data-level-result] table').tBodies[0].rows,
        (row) => row.querySelector('button').title
      )
    )
    assert.equal(ids.length, count)
    assert.deepEqual(ids.sort(), fixture.build.loadouts.map((l) => l.id).sort())
    assert.equal(
      await page(() => document.querySelectorAll('[data-level-trial] [role=alert]').length),
      0
    )
    await capture('comparison')
  }
  async function branchExample() {
    const example = resolve(__dirname, '../examples/game-build/branch.levels.json')
    await click('[data-level-import-open]')
    await upload('[data-level-file]', basename(example), readFileSync(example, 'utf8'))
    await check('[data-level-preview]')
    await click('[data-level-apply]')
    await check('[data-level-id="01"][aria-pressed="true"]')
    await check('[data-level-grid] polyline')
    assert.equal(
      await page(() => document.querySelector('[data-level-grid] polyline').points.length),
      29
    )
    await page(() =>
      document.querySelector('[data-level-grid]').scrollIntoView({ block: 'center' })
    )
    await capture('grid')
    await click('[data-level-tab="routes"]')
    async function follow(id) {
      await check('[data-level-ready] .route button')
      const found = await page((id) => {
        const link = Array.from(document.querySelectorAll('[data-level-ready] .route button')).find(
          (button) => button.innerText.split(' ')[0] === id
        )
        link?.click()
        return !!link
      }, id)
      assert(found, 'Missing connection to ' + id)
      await check('[data-level-id="' + id + '"][aria-pressed="true"]')
    }
    await follow('02B')
    await capture('routes')
    await follow('03X')
    await click('[data-level-tab="details"]')
    await check('[data-level-grid] .blocked')
    assert.equal(
      await page(() => document.querySelector('[data-level-grid] .blocked').innerText),
      '无可达路径'
    )
    assert.equal(await page(() => !!document.querySelector('[data-level-grid] polyline')), false)
    await capture('blocked')
    win.setContentSize(800, 960)
    await page(() =>
      document.querySelector('[data-level-grid]').scrollIntoView({ block: 'center' })
    )
    await capture('narrow')
    const widths = await page(() => ({
      width: window.innerWidth,
      overflow: ['html', '.ga-scroll', '[data-level-ready]', '[data-level-grid]'].map((s) => {
        const el = document.querySelector(s)
        return el.scrollWidth - el.clientWidth
      })
    }))
    assert.equal(widths.width, 800)
    assert(
      widths.overflow.every((v) => v <= 1),
      'Horizontal overflow ' + JSON.stringify(widths)
    )
  }
  async function verifyDraft() {
    const tab = (s) => click('[data-draft-tab="' + s + '"]')
    const step = (i) => check('[data-draft-step="' + i + '"]')
    const cards = () =>
      page(() =>
        Array.from(document.querySelectorAll('button[data-draft-card]'), (c) => c.dataset.draftCard)
      )
    const choose = (id) => click('[data-draft-card="' + id + '"]')
    async function select(field, value) {
      const selector = '[data-draft-' + field + ']'
      await check(selector + ':not(:disabled)')
      const actual = await page(
        (selector, value) => {
          const select = document.querySelector(selector)
          select.value = String(value)
          select.dispatchEvent(new Event('change', { bubbles: true }))
          return select.value
        },
        selector,
        value
      )
      assert.equal(actual, String(value))
    }
    const screenshot = async (suffix, selector) => {
      await check(selector)
      await page((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), selector)
      await capture('draft-' + suffix)
    }
    if (offline) await check('[data-level-tab="draft"][aria-pressed="true"]')
    await click('[data-level-id="10001"]')
    await click('[data-level-tab="draft"]')
    if (battle) {
      if (offline) await check('[data-draft-tab="battle"][aria-pressed="true"]')
      await tab('battle')
      await check('[data-battle-status="clear"]')
      await check('[data-draft-field]')
      await click('[data-draft-battle-play]')
      await wait(180)
      await click('[data-draft-battle-play]')
      await click('[data-draft-battle-wave="2"]')
      await check('[data-draft-battle-pick="101061"]')
      await screenshot('battle', '[data-draft-field]')
      const surprise = fixture.intl.campaign.stages[0].waves.some(
        (w) => w.id === 1010 && w.type === 3
      )
      if (surprise) {
        await click('[data-draft-battle-wave="6"]')
        await check('[data-draft-battle-source="upgrade"] [data-draft-battle-pick="103051"]')
        await click('[data-draft-battle-wave="10"]')
        await check(
          '[data-draft-battle-source="surprise"][data-draft-battle-group="101"] [data-draft-battle-pick="103052"]'
        )
        assert.equal(
          await page(() => document.querySelector('[data-draft-battle-counts]').innerText),
          '16 · 3 · 19'
        )
        await screenshot('battle-surprise', '[data-draft-battle-source="surprise"]')
        const held = '[data-draft-battle-held="103051"][data-draft-battle-from="6"]'
        await check(held)
        assert.deepEqual(
          await page(() =>
            Array.from(document.querySelectorAll('[data-draft-battle-offer]'), (o) =>
              Number(o.dataset.draftBattleOffer)
            )
          ),
          [204011, 103052]
        )
        await click(held)
        await check('[data-draft-battle-wave="6"][aria-pressed="true"]')
        await click('[data-draft-battle-wave="20"]')
        await check('[data-draft-battle-held="103052"][data-draft-battle-from="10"]')
        await check('[data-draft-battle-pick="103053"]')
        await click('[data-draft-battle-held="103052"]')
        await check('[data-draft-battle-wave="10"][aria-pressed="true"]')
      }
      await click('[data-draft-battle-peak]')
      await check('[data-draft-battle-wave="30"][aria-pressed="true"]')
      await screenshot('battle-barrage', '[data-draft-field]')
      await select('battle-samples', offline ? 32 : 4)
      await click('[data-draft-battle-compare]')
      await check('[data-draft-battle-results]')
      const comparison = await page(
        () => document.querySelector('[data-draft-battle-results]').innerText
      )
      assert.doesNotMatch(comparison, /NaN|Infinity|undefined/)
      for (const key of ['off', 'priority', 'random', 'tag'])
        await check('[data-battle-policy="' + key + '"]')
      if (offline) {
        const expected = await referenceRates(file, raw)
        assert.deepEqual(
          await page(() =>
            Array.from(document.querySelectorAll('[data-battle-policy] strong'), (n) => n.innerText)
          ),
          expected
        )
      }
      await screenshot('battle-comparison', '[data-battle-policy="priority"]')
      win.setContentSize(420, 860)
      await screenshot('battle-narrow', '[data-battle-policy="priority"]')
      assert(
        await page(() => {
          const view = document.querySelector('[data-draft-battle]')
          return view.scrollWidth <= view.clientWidth + 1
        }),
        'Narrow battle view overflows'
      )
      win.setContentSize(1480, 960)
      await click('[data-battle-replay-seed="2026"]')
      await check('[data-draft-field]')
      await click('[data-draft-battle-back]')
      await check('[data-draft-battle-results]')
      await select('loadout', 'wing1')
      await select('battle-policy', 'priority')
      await click('[data-draft-battle-run]')
      await check('[data-draft-battle-casts]')
      assert.equal(
        await page(() => document.querySelector('[data-draft-battle-casts]').innerText),
        '2'
      )
      await screenshot('battle-ultimate', '[data-draft-field]')
      await select('loadout', 'suit1')
      await tab('manual')
      await select('offer', 4)
      await select('take', 2)
      await choose('101061')
      await choose('102061')
      await click('[data-draft-confirm]')
      await step(2)
      await tab('battle')
      await select('battle-policy', 'manual')
      await click('[data-draft-battle-run]')
      await click('[data-draft-battle-wave="2"]')
      await check('[data-draft-battle-pick="101061"]')
      await check('[data-draft-battle-pick="102061"]')
      await screenshot('battle-manual', '[data-draft-battle-pick="102061"]')
      await select('take', 1)
      await select('offer', 3)
      await click('[data-level-id="10002"]')
      await check('[data-battle-status="dead"]')
      await select('battle-samples', 128)
      await click('[data-draft-battle-compare]')
      await click('[data-draft-battle-stop]')
      assert.equal(await page(() => !!document.querySelector('[data-draft-battle-results]')), false)
      assert.deepEqual(errors, [])
      console.log('Full draft stage checks passed', comparison.slice(0, 240))
      return
    }
    await tab('manual')
    await step(1)
    await check('[data-draft-card="102061"]')
    const initial = ['103051', '102061', '101061']
    assert.deepEqual(await cards(), initial)
    await screenshot('manual', '[data-draft-card="102061"]')
    win.setContentSize(420, 860)
    await screenshot('narrow', '[data-draft-card="102061"]')
    assert(
      await page(() => {
        const view = document.querySelector('[data-draft-step]')
        return view.scrollWidth <= view.clientWidth + 1
      }),
      'Narrow draft view overflows'
    )
    win.setContentSize(1480, 960)
    await click('[data-draft-refresh]')
    await check('[data-draft-card="104061"]')
    assert.deepEqual(await cards(), ['103051', '104061', '101061'])
    await choose('104061')
    await click('[data-draft-confirm]')
    await step(2)
    await click('[data-draft-undo]')
    await step(1)
    assert.deepEqual(await cards(), ['103051', '104061', '101061'])
    await click('[data-draft-reset]')
    await check('[data-draft-card="102061"]')
    assert.deepEqual(await cards(), initial)
    await tab('pool')
    await capture('draft-pool')
    await tab('manual')
    await click('[data-draft-auto]')
    await step(22)
    await check('[data-draft-tab="route"][aria-pressed="true"]')
    await capture('draft-route')
    await click('[data-draft-history-step="1"]')
    await click('[data-draft-rewind]')
    await step(2)
    await click('[data-draft-auto]')
    await step(22)
    await tab('compare')
    await click('[data-draft-compare]')
    await check('[data-draft-results]')
    const result = await page(() => document.querySelector('[data-draft-results]').innerText)
    assert.equal(
      await page(() => document.querySelectorAll('[data-draft-results] article').length),
      3
    )
    assert.match(result, /\d/)
    assert.doesNotMatch(result, /NaN|Infinity|undefined/)
    await screenshot('compare', '[data-draft-results]')
    await tab('manual')
    await check('[data-draft-done]')
    await click('[data-draft-reset]')
    await step(1)
    await select('offer', 4)
    await select('take', 2)
    await check('[data-draft-card="104061"]')
    assert.deepEqual(await cards(), [...initial, '104061'])
    await choose('103051')
    await check('[data-draft-confirm]:disabled')
    await choose('102061')
    await screenshot('four', '[data-draft-card="102061"]')
    await click('[data-draft-confirm]')
    await step(2)
    await click('[data-draft-save]')
    await step(1)
    await check('[data-draft-card="104061"]')
    assert.equal(await page(() => document.querySelector('[data-draft-take]').value), '2')
    assert.equal(await page(() => document.querySelector('[data-draft-save]')), null)
    await click('[data-draft-edit]')
    await check('[data-draft-editor]')
    await click('[data-draft-example]')
    await screenshot('editor', '[data-draft-editor]')
    await click('[data-draft-apply]')
    await step(1)
    await check('button[data-draft-card]')
    const sample = await cards()
    assert.equal(sample.length, 4)
    assert(
      sample.every((id) => /^[a-z]/i.test(id)),
      'Expected example cards'
    )
    await screenshot('example', 'button[data-draft-card]')
    assert.deepEqual(errors, [])
    console.log('INTL draft checks passed', initial, result.slice(0, 160))
  }
  try {
    if (offline) {
      await win.loadFile(
        join(
          output,
          battle
            ? 'clientdev_2021.draft-battle.html'
            : draft
              ? 'clientdev_2021.draft.html'
              : (name === 'intl' ? 'clientdev_2021' : name) + '.levels.html'
        )
      )
      await check('[data-analysis-tab="levels"][aria-pressed="true"]')
    } else {
      await win.loadURL('http://127.0.0.1:' + server.address().port + '/?lang=zh')
      await click('[data-open-analysis]')
      await upload('[data-analysis-open]', basename(file), raw)
      await check('[data-analysis-ready="true"]')
      await click('[data-analysis-tab="levels"]')
    }
    await check('[data-level-ready]:not([data-level-ready="false"])')
    if (draft) {
      await verifyDraft()
      return
    }
    if (name === 'intl') {
      await click('[data-level-id="10001"]')
      await check('[data-level-event="1001"]')
      await check('[data-level-group="10011"]')
      await check('[data-level-curve]')
      await capture('overview')
      assert.deepEqual(
        await page(() =>
          Array.from(document.querySelectorAll('[data-level-group="10011"] tbody tr'), (tr) =>
            Array.from(tr.cells, (td) => td.innerText)
          )
        ),
        [
          ['100100', '0', '5', '0.5'],
          ['100101', '3', '5', '0.5']
        ]
      )
      await page(() =>
        document.querySelector('[data-level-group="10011"]').scrollIntoView({ block: 'end' })
      )
      await capture('waves')
      await page(() => (document.querySelector('.ga-scroll').scrollTop = 0))
    } else {
      await check('[data-level-id="evade1"][aria-pressed="true"]')
      await capture('opponents')
    }
    await click('[data-level-tab="trial"]')
    await click('[data-level-run]')
    await check('[data-level-result]')
    const result = await page(() => document.querySelector('[data-level-result]').innerText)
    assert.doesNotMatch(result, /NaN|Infinity|undefined/)
    const sample = await page(() =>
      Array.from(document.querySelector('[data-level-result] tbody tr').cells, (td) =>
        td.innerText.replace(/\s+/g, '')
      ).slice(1, 4)
    )
    assert.deepEqual(
      sample,
      name === 'intl' ? ['81.25%', '64', '52/12'] : ['0.78%', '256', '2/5/249']
    )
    await capture('trial')
    await compare()
    if (name === 'intl') {
      await click('[data-level-tab="issues"]')
      await check('[data-level-jump="10099"]')
      await capture('issues')
      await click('[data-level-jump="10099"]')
      await check('[data-level-id="10099"][aria-pressed="true"]')
      await check('[data-level-event="99001"]')
      await capture('missing')
    } else await branchExample()
    assert.deepEqual(errors, [])
    console.log(name, result.slice(0, 300))
  } catch (error) {
    await capture('failure').catch(() => {})
    console.error(
      await page(() => document.querySelector('.ga')?.innerText.slice(0, 700)).catch(() => '')
    )
    throw error
  } finally {
    win.destroy()
  }
}

async function run() {
  await app.whenReady()
  if (!offline)
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
  await verify(
    'intl',
    project(
      'intl',
      battle
        ? 'clientdev_2021/INTL-v2/clientdev_2021.INTL.analysis.json'
        : 'clientdev_2021/INTL-final/clientdev_2021.INTL.analysis.json'
    )
  )
  if (!draft) await verify('xddq', project('xddq', 'XDDQ-native.analysis.json'))
  console.log('Level UI checks passed', output)
}

app.on('window-all-closed', () => {})
setTimeout(() => {
  console.error('Level UI test exceeded 240 seconds')
  app.exit(1)
}, 240000).unref()
run().then(
  () => app.exit(0),
  (error) => {
    console.error(error)
    app.exit(1)
  }
)
