/** Compare a locally built, trusted workbench HTML to its skill report on disk. */
const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const { readFileSync, mkdtempSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')

const files = process.argv.slice(2)
assert(files.length, 'Usage: electron scripts/test-stage-simulation.cjs RESULT_DIRECTORY [...]')
app.setPath('userData', mkdtempSync(join(tmpdir(), 'stage-smoke-')))
app.disableHardwareAcceleration()
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function verify(window, dir) {
  const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
  const { simulation, stage } = report
  assert(simulation?.rows?.length && stage === simulation.stage, 'Expected a full-stage report')
  const wc = window.webContents
  await window.loadFile(join(dir, 'workbench.html'))
  const page = (fn, ...args) =>
    wc.executeJavaScript('(' + String(fn) + ')(...' + JSON.stringify(args) + ')')
  async function wait(selector) {
    for (let attempt = 0; attempt < 300; attempt++) {
      const status = await page(
        (s) => ({
          error: document.querySelector('[data-stage-error]')?.textContent,
          ready: !!document.querySelector(s)
        }),
        selector
      )
      if (status.error) throw Error(status.error)
      if (status.ready) return
      await delay(100)
    }
    throw Error('Timed out at ' + stage + ' · ' + selector)
  }
  async function click(s) {
    await wait(s + ':not(:disabled)')
    await page((selector) => document.querySelector(selector).click(), s)
    await delay(50)
  }
  async function change(s, value) {
    await wait(s + ':not(:disabled)')
    await page(
      (selector, v) => {
        const el = document.querySelector(selector)
        el.value = String(v)
        el.dispatchEvent(new Event('change', { bubbles: true }))
      },
      s,
      value
    )
    await delay(60)
  }
  const ready = () => wait('[data-stage-export]:enabled')
  async function compare() {
    await ready()
    const rows = await page(() =>
      Array.from(document.querySelectorAll('[data-stage-policy]'), (r) => [
        r.dataset.stagePolicy,
        ...Array.from(r.cells)
          .slice(3, 6)
          .map((c) => Number(c.textContent))
      ])
    )
    assert.deepEqual(
      rows,
      simulation.rows.map((r) => [r.policy, r.clear, r.failed, r.limit])
    )
  }
  await compare()
  for (const row of simulation.rows) {
    await click('[data-stage-policy="' + row.policy + '"] button')
    await ready()
    const breakdown = await page(() => ({
      steps: Array.from(document.querySelectorAll('[data-stage-step]'), (r) => [
        r.dataset.stageStep,
        ...Array.from(r.cells)
          .slice(1)
          .map((c) => Number(c.textContent))
      ]),
      sources: Array.from(document.querySelectorAll('[data-stage-summary]'), (r) => [
        r.dataset.stageSummary,
        ...Array.from(r.cells)
          .slice(1)
          .map((c) => Number(c.textContent))
      ])
    }))
    assert.deepEqual(
      breakdown.steps,
      row.steps.map((s) => [s.id, s.reached, s.clear, s.failed, s.limit])
    )
    assert.deepEqual(
      breakdown.sources,
      row.sources.map((s) => [
        s.source,
        s.draws,
        s.missed,
        s.offers,
        s.picks,
        s.empty,
        s.skipped,
        s.refreshes
      ])
    )
    const index = row.samples.length - 1
    await change('[data-stage-sample]', index)
    await ready()
    const sample = row.samples[index]
    const replay = await page(() => {
      const el = document.querySelector('[data-stage-status]')
      return {
        status: el.dataset.stageStatus,
        text: el.innerText,
        last: Array.from(el.querySelectorAll('[data-stage-frame]')).at(-1).dataset.stageFrame
      }
    })
    assert.equal(replay.status, sample.status)
    assert.equal(replay.last, sample.last)
    assert(replay.text.includes(String(sample.seed)))
  }
  if (simulation.rows.length > 1) {
    const sample = simulation.rows
      .find((r) => r.policy === 'priority')
      .samples.findIndex((s) => s.picks > 0)
    if (sample >= 0) {
      await click('[data-stage-policy="priority"] button')
      await ready()
      await change('[data-stage-sample]', sample)
      await ready()
      await click('[data-stage-manual]')
      await ready()
      await wait('[data-stage-choice]')
      const canPick = await page(() => !!document.querySelector('[data-stage-card]:enabled'))
      if (canPick) {
        for (let i = 0; i < 12; i++) {
          if (await page(() => !!document.querySelector('[data-stage-confirm]:enabled'))) break
          await click('[data-stage-card][aria-pressed="false"]')
        }
        await click('[data-stage-confirm]')
      } else await click('[data-stage-skip]')
      await ready()
      await click('[data-stage-undo]')
      await ready()
      await wait('[data-stage-choice]')
    }
    // A shortened preview cannot change the level schedule.
    await click('[data-draft-tab="manual"]')
    const options = await page(() => document.querySelector('[data-draft-rounds]')?.options.length)
    if (options > 1) await change('[data-draft-rounds]', 1)
    await click('[data-draft-tab="battle"]')
    await compare()
  }
  await click('[data-stage-edit]')
  await wait('[data-stage-json]')
  const text = await page(() => document.querySelector('[data-stage-json]').value)
  assert.equal(JSON.parse(text).steps.length, simulation.rows[0].steps.length)
  console.log('OK', stage, simulation.rows.length + ' policies', simulation.samples + ' runs each')
}
const timer = setTimeout(() => {
  console.error('Stage verification timed out')
  app.exit(1)
}, 240000)
app
  .whenReady()
  .then(async () => {
    const w = new BrowserWindow({
      show: false,
      width: 1350,
      height: 950,
      webPreferences: {
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: false
      }
    })
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    for (const path of files) await verify(w, resolve(path))
    clearTimeout(timer)
    app.exit(0)
  })
  .catch((e) => {
    console.error(e.stack)
    app.exit(1)
  })
