/* eslint-disable @typescript-eslint/no-require-imports -- Electron CommonJS main entry */
const { app, BrowserWindow } = require('electron')
const { resolve, dirname, join } = require('node:path')
const { mkdirSync, writeFileSync } = require('node:fs')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')
/* eslint-enable @typescript-eslint/no-require-imports */
const input = resolve(process.argv[2])
const out = join(dirname(input), 'checks')
mkdirSync(out, { recursive: true })
app.setPath('userData', join(out, 'tmp-profile'))
app.disableHardwareAcceleration()
async function run() {
  await app.whenReady()
  const win = new BrowserWindow({
    show: false,
    width: 1500,
    height: 980,
    webPreferences: {
      partition: 'test-offline',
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
  win.webContents.on('render-process-gone', (_, e) => errors.push(String(e.reason)))
  const js = (s) => win.webContents.executeJavaScript(s)
  const get = (selector) => 'document.querySelector(' + JSON.stringify(selector) + ')'
  const click = (selector) => js(get(selector) + '.click()')
  async function until(expr) {
    const deadline = Date.now() + 55000
    while (Date.now() < deadline) {
      if (await js(expr)) return
      await wait(80)
    }
    throw Error(
      expr + ' ' + errors.join(' ') + ' ' + (await js('document.body.innerText.slice(0,500)'))
    )
  }
  const set = (s, value) =>
    js(
      '(()=>{const x=' +
        get(s) +
        ';x.value=' +
        JSON.stringify(value) +
        ';x.dispatchEvent(new Event("input",{bubbles:true}))})()'
    )
  const tab = (k) => click('[data-analysis-tab="' + k + '"]')
  async function capture(name) {
    await js('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))')
    await wait(500)
    const image = await win.webContents.capturePage()
    assert(!image.isEmpty())
    writeFileSync(join(out, name + '.png'), image.toPNG())
  }
  await win.loadFile(input)
  await until('!!' + get('[data-analysis-ready="true"]'))
  const first = await js(get('[data-analysis-rate]') + '.innerText')
  assert.equal(await js(get('[data-scenario-key]') + '.options.length'), 121)
  assert.equal(await js(get('[data-scenario-curve] .values strong') + '.textContent'), '151')
  assert.equal(await js(get('[data-analysis-bound=damage]') + '.textContent'), '331.20001')
  console.log('Rate', first)
  await capture('01-overview')
  await tab('campaign')
  await until('!!' + get('[data-intl-ready]'))
  assert.equal(await js(get('[data-intl-stage]') + '.options.length'), 121)
  assert.equal(await js(get('[data-intl-loadout]') + '.options.length'), 14)
  assert.equal(await js(get('[data-intl-start]') + '.options.length'), 30)
  await click('[data-intl-play]')
  await capture('07-campaign')
  await click('[data-intl-play]')
  await click('[data-intl-focus]')
  await until('!!' + get('[data-intl-frame]'))
  const frame = await js(get('[data-intl-frame]') + '.innerText')
  await click('[data-intl-forward]')
  assert.notEqual(await js(get('[data-intl-frame]') + '.innerText'), frame)
  await click('[data-intl-focus]')
  await until('!!' + get('[data-intl-ready]') + '&&!' + get('[data-intl-frame]'))
  await click('[data-testid="intl-account"] summary')
  await click('[data-testid="intl-account-example"]')
  await until('!' + get('[data-testid="intl-account-apply"]') + '.disabled')
  await click('[data-testid="intl-account-apply"]')
  await until('!!' + get('[data-intl-slot="guard"]') + '&&!!' + get('[data-intl-slot="droneBase"]'))
  await capture('08-account')
  await click('[data-testid="intl-account-clear"]')
  await until('!!' + get('[data-intl-ready]') + '&&!' + get('[data-intl-slot="guard"]'))
  await click('[data-testid="intl-account"] summary')
  await click('[data-intl-compare]')
  await until('document.querySelectorAll("[data-intl-score]").length===14')
  const choose = (s, v) =>
    js(
      '(()=>{const x=' +
        get(s) +
        ';x.value=' +
        JSON.stringify(v) +
        ';x.dispatchEvent(new Event("change",{bubbles:true}))})()'
    )
  await choose('[data-intl-loadout]', 'wing1')
  await until('!!' + get('[data-intl-slot=droneLeft]'))
  assert.ok(await js('!!' + get('[data-intl-slot=ultimate]')))
  await choose('[data-intl-stage]', '10099')
  await until(get('[data-intl-start]') + '.options.length===50&&!!' + get('[data-intl-ready]'))
  await choose('[data-intl-start]', '50')
  await until('!!' + get('[data-intl-wave="99050"]'))
  assert.notEqual(await js(get('[data-intl-ready]') + '.dataset.result'), 'clear')
  await capture('08-fallback')
  await choose('[data-intl-stage]', '10001')
  await choose('[data-intl-loadout]', 'suit1')
  await until('!!' + get('[data-intl-wave="1001"]'))
  await tab('datasets')
  await until('!!' + get('[data-table-cell]'))
  await set('[data-table-filter]', 'entity_property_levels')
  await until(
    get('[data-selected-table]') +
      '?.innerText==="entity_property_levels"&&!!' +
      get('[data-table-cell]')
  )
  await set('[data-field-filter]', 'hpMAX')
  await until(get('.datasets main') + '?.innerText.replaceAll(",","").includes("47497")')
  await capture('02-data')
  await click('[data-layer="design"]')
  await until('!!' + get('[data-table-cell]'))
  await set('[data-table-filter]', 'fighter_def')
  await until('!!' + get('[data-table-cell]'))
  await tab('numbers')
  await click('[data-number-tab="formulas"]')
  await until('!!' + get('[data-formula-dependencies]'))
  await capture('03-formulas')
  await tab('build')
  await click('[data-build-tab="network"]')
  await until('!!' + get('[data-build-editor]'))
  await capture('04-build')
  await tab('economy')
  await until('!!' + get('[data-economy]'))
  await capture('05-economy')
  await tab('world')
  await until('!!' + get('[data-world-stage="battle"]'))
  await click('[data-world-play]')
  await capture('06-replay')
  await tab('overview')
  await choose('[data-analysis-lineup]', 'mixed1')
  await until(get('[data-analysis-bound=health]') + '?.textContent.replaceAll(",","")==="1200"')
  // 1200 HP and 1400 HP both survive five normal contacts with a 236-ATK part.
  assert.equal(await js(get('[data-analysis-rate]') + '.innerText'), first)
  await choose('[data-analysis-lineup]', 'suit2')
  await until(get('[data-analysis-bound=damage]') + '?.textContent==="442.29999"')
  assert.notEqual(await js(get('[data-analysis-rate]') + '.innerText'), first)
  await tab('tune')
  await click('[data-tune-run]')
  await until('!!' + get('[data-tune-results]'))
  if (errors.length) throw new Error(errors.join('\n'))
  console.log('Offline checks passed', out)
}
setTimeout(() => app.exit(1), 145000).unref()
run().then(
  () => app.exit(0),
  (e) => {
    console.error(e)
    app.exit(1)
  }
)
