const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')
const JSZip = require('jszip')

module.exports = async function verify({ win, url, output, runInPage, click, check, change }) {
  const dir = join(output, 'analysis')
  mkdirSync(dir, { recursive: true })
  const capture = async (name) => {
    await runInPage(async () => {
      await document.fonts.ready
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    })
    await wait(125)
    const shot = await win.webContents.capturePage()
    assert(!shot.isEmpty())
    writeFileSync(join(dir, name + '.png'), shot.toPNG())
  }
  const tab = (s) => click('[data-analysis-tab="' + s + '"]')
  const ready = () => check('[data-analysis-ready="true"]')
  const setFile = (s, name, bytes) =>
    runInPage(
      (s, name, str) => {
        const item = new File([Uint8Array.from(atob(str), (v) => v.charCodeAt(0))], name)
        const dt = new DataTransfer()
        dt.items.add(item)
        const el = document.querySelector(s)
        el.files = dt.files
        el.dispatchEvent(new Event('change', { bubbles: true }))
      },
      s,
      name,
      bytes.toString('base64')
    )
  try {
    await click('[data-open-analysis]')
    await check('[data-analysis-title]')
    await change('[data-analysis-title]', '寻道大千', 'input')
    await check('[data-analysis-profile]')
    await capture('01-start')
    await click('[data-analysis-create]')
    await ready()
    await check('[data-analysis-save]', (el) => el?.textContent.includes('已保存'))
    await capture('02-overview')
    const damage = () =>
      runInPage(() => document.querySelector('[data-analysis-bound=damage]').textContent)
    const before = await damage()
    await change('[data-analysis-value="attr.power"]', 38)
    await ready()
    assert.notEqual(await damage(), before)
    await tab('world')
    await check('[data-world-stage="battle"]')
    await click('[data-world-play]')
    await wait(260)
    await capture('03-scene')
    await tab('build')
    await check('[data-build-tab="network"]')
    await click('[data-build-tab="network"]')
    await tab('numbers')
    await click('[data-number-tab="formulas"]')
    await check('[data-formula-dependencies]')
    await tab('economy')
    await check('.ga-content [data-economy]')
    await tab('calibration')
    await click('[data-calibration-example]')
    await check('[data-calibration-plot]')
    await click('[data-calibration-save]')
    await tab('overview')
    await ready()
    await tab('tune')
    await change('[data-tune-metric]', 'formula.damageA')
    await change('[data-tune-goal]', 25, 'input')
    await click('[data-tune-run]')
    await check('[data-tune-results]')
    await capture('04-tune')
    await click('[data-tune-apply]')
    await ready()
    await runInPage(() => document.querySelector('.ga-top button').click())
    await check('[data-analysis-title]')
    const zip = new JSZip()
    zip.file('balance.json', JSON.stringify({ attack: 46, health: 220, armor: 5, hitRate: '88%' }))
    zip.file('level.csv', 'lvl,reward\n1,90\n2,120')
    zip.file('Avatar.cs', 'int magic = 73;')
    zip.file('broken.json', '{')
    await setFile(
      '[data-analysis-zip]',
      '寻道大千.zip',
      await zip.generateAsync({ type: 'nodebuffer' })
    )
    await ready()
    await check('[data-analysis-value="attr.power"]', (el) => el?.value === '46')
    await tab('repo')
    await check('[data-repo-count]', (el) => el?.innerText === '9')
    await click('[data-repo-map="0"]')
    await capture('05-repository')
    await change('[data-repo-target]', 'new')
    await click('[data-repo-bind]')
    await tab('overview')
    await ready()
    await check('[data-analysis-value="input.repo1"]')
    await check('[data-analysis-save]', (el) => el?.textContent.includes('已保存'))
    const raw = await runInPage(async () => {
      const db = await new Promise((ok, fail) => {
        const req = indexedDB.open('aiae.game.analysis')
        req.onsuccess = () => ok(req.result)
        req.onerror = fail
      })
      const rows = await new Promise((ok, fail) => {
        const req = db.transaction('projects').objectStore('projects').getAll()
        req.onsuccess = () => ok(req.result)
        req.onerror = fail
      })
      db.close()
      return JSON.stringify(rows.find((p) => p.inventory))
    })
    assert.equal(JSON.parse(raw).inventory.facts.length, 9)
    await win.loadURL(url + '?lang=en')
    await click('[data-analysis-saved]')
    await ready()
    await check('[data-analysis-value="input.repo1"]')
    await runInPage(() => document.querySelector('.ga-top button').click())
    await setFile('[data-analysis-open]', 'test.analysis.json', Buffer.from(raw))
    await ready()
    await check('[data-analysis-value="input.repo1"]')
    await runInPage(() => document.querySelector('.ga-top button').click())
    await change('[data-analysis-title]', 'Forza', 'input')
    await click('[data-analysis-create]')
    await ready()
    await tab('world')
    await check('[data-world-stage="race"]')
    await capture('06-race')
    console.log('Game analysis UI checks passed', dir)
  } catch (e) {
    await capture('failure')
    console.error(await runInPage(() => document.querySelector('.ga')?.innerText.slice(0, 900)))
    throw e
  }
}
