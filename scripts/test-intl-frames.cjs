/* eslint-disable @typescript-eslint/no-require-imports -- Electron main process */
const { app, BrowserWindow } = require('electron')
const { resolve, join } = require('node:path')
const { writeFileSync, mkdirSync } = require('node:fs')
const assert = require('node:assert/strict')
const root = resolve(process.argv[2])
const out = join(root, 'checks')
mkdirSync(out, { recursive: true })
app.setPath('userData', join(out, 'frames-profile'))
app.disableHardwareAcceleration()
async function run() {
  await app.whenReady()
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 950,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  })
  const errors = []
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') errors.push(e.message)
  })
  const js = (s) => win.webContents.executeJavaScript(s)
  if (process.argv.includes('--session')) {
    await win.loadFile(join(root, 'INTL.session.html'))
    assert.equal(await js('document.querySelector("#wave").length'), 30)
    assert.equal(await js('document.querySelectorAll("#wave option:disabled").length'), 3)
    assert(await js('document.querySelector("#pos").max>3000'))
    assert.equal(await js('document.querySelectorAll("#metrics tr").length'), 4)
    await js(
      'document.getElementById("wave").value="1019";document.getElementById("wave").dispatchEvent(new Event("change"))'
    )
    const start = await js('Number(document.getElementById("pos").value)')
    assert(start > 0)
    await js('document.getElementById("next").click()')
    assert.equal(await js('Number(document.getElementById("pos").value)'), start + 1)
    await js('document.getElementById("prev").click();document.getElementById("play").click()')
    await new Promise((r) => setTimeout(r, 500))
    await js('document.getElementById("play").click()')
    assert((await js('Number(document.getElementById("pos").value)')) > start)
    await js('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))')
    writeFileSync(join(out, '12-session.png'), (await win.webContents.capturePage()).toPNG())
    await js(
      'document.getElementById("wave").value="1030";document.getElementById("wave").dispatchEvent(new Event("change"));document.getElementById("pos").value=99999;document.getElementById("pos").dispatchEvent(new Event("input"))'
    )
    assert(await js('document.getElementById("metrics").textContent.includes("完成")'))
    assert.equal(await js('document.getElementById("left").innerText'), '0')
    assert.deepEqual(errors, [])
    console.log('Full-stage offline review passed')
  }
  await win.loadFile(join(root, 'INTL.frames.html'))
  assert.equal(await js('document.querySelector("#list").length'), 4)
  await js('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))')
  writeFileSync(join(out, '11-wave.png'), (await win.webContents.capturePage()).toPNG())
  assert(await js('document.querySelector("#metrics").textContent.includes("敌方总生命")'))
  await js(
    'document.querySelector("#kind").value="shot";document.querySelector("#kind").dispatchEvent(new Event("change"))'
  )
  assert(await js('document.querySelector("#list").length>=6'))
  assert(await js('document.querySelector("#field").querySelectorAll("circle").length>0'))
  const first = await js('document.querySelector("#frame").textContent')
  await js('document.querySelector("#next").click()')
  assert.notEqual(await js('document.querySelector("#frame").textContent'), first)
  const snap = async (name) => {
    await js('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))')
    const shot = await win.webContents.capturePage()
    assert(!shot.isEmpty())
    writeFileSync(join(out, name + '.png'), shot.toPNG())
  }
  await snap('09-frames')
  await js('document.querySelector("#play").click()')
  await new Promise((r) => setTimeout(r, 400))
  assert(await js('document.querySelector("#pos").valueAsNumber>19'))
  await js(
    'document.querySelector("#play").click();document.querySelector("#kind").value="item";document.querySelector("#kind").dispatchEvent(new Event("change"))'
  )
  assert.equal(await js('document.querySelector("#list").length'), 36)
  await js(
    'document.querySelector("#list").selectedIndex=35;document.querySelector("#list").dispatchEvent(new Event("change"));document.querySelector("#pos").value=105;document.querySelector("#pos").dispatchEvent(new Event("input"))'
  )
  assert(await js('document.querySelector("#metrics").textContent.includes("99999")'))
  await snap('10-items')
  assert.deepEqual(errors, [])
  console.log('Offline frame review passed')
}
setTimeout(() => app.exit(1), 60000).unref()
run().then(
  () => app.exit(0),
  (e) => {
    console.error(e)
    app.exit(1)
  }
)
