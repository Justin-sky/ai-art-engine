import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { build } from 'esbuild'
import { afterAll, beforeAll, expect, it } from 'vitest'

// This fixture is the only agent on the worker's PATH. It expects real ACP requests over
// stdio and has no knowledge of the checkout or of the worker's job protocol.
const adapter = String.raw`#!/usr/bin/env node
const assert = require('node:assert/strict')
const {readdirSync, realpathSync} = require('node:fs')
const {createInterface} = require('node:readline')
if (process.argv.includes('--version')) {
  console.log('fixture v1.0.0')
  process.exit(0)
}
const send = message => console.log(JSON.stringify({jsonrpc:'2.0',...message}))
const sessionId = 'fixture-session'
createInterface({input:process.stdin}).on('line',line=>{
  const {id,method,params} = JSON.parse(line)
  assert.equal(typeof id,'number')
  if(method === 'initialize'){
    assert.equal(params.protocolVersion,1)
    send({id,result:{protocolVersion:1}})
  }else if(method === 'session/new'){
    // macOS can expose the same temp directory under /var and /private/var.
    assert.equal(realpathSync.native(params.cwd),realpathSync.native(process.cwd()))
    assert.deepEqual(readdirSync('.'),[])
    send({id,result:{sessionId}})
  }else{
    assert.equal(method,'session/prompt')
    assert.equal(params.sessionId,sessionId)
    assert.match(params.prompt[0].text,/Update the demo/)
    const data = JSON.parse(params.prompt[0].text.split('\n').at(-1))
    const first = !data.observations.length
    const content = data.objective.includes('long report') ? 'after' + '变化😄'.repeat(14000) + 'END' : 'after'
    const steering = data.liveSteering?.includes('revert staged file')
    if (steering) assert.match(data.previous.changes,/\+after/)
    const text = JSON.stringify(steering ? { answer:'Revision kept',actions:[{op:'write',path:'demo.txt',content:'before'}] } : first ? { actions: [{op:'read',path:'demo.txt'}] } : {
      actions:[{op:'write',path:'demo.txt',content}],
      answer:'Draft prepared'
    })
    const update = (sessionUpdate,text)=>send({method:'session/update',params:{sessionId,update:{sessionUpdate,content:{type:'text',text}}}})
    update('agent_thought_chunk','private reasoning')
    update('agent_message_chunk',text.slice(0,15))
    update('agent_message_chunk',text.slice(15))
    send({id,result:{stopReason:'end_turn',usage:{inputTokens:27,outputTokens:11}}})
  }
})
`

let root: string
let worker: string
let bin: string
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'agent worker fixture-'))
  worker = join(root, 'worker.cjs')
  bin = join(root, 'bin')
  await mkdir(bin)
  await build({
    entryPoints: ['src/main/agent/teamWorker.ts'],
    outfile: worker,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    tsconfig: 'tsconfig.node.json'
  })
  if (process.platform === 'win32') {
    const dir = join(bin, 'node_modules', '@agentclientprotocol', 'codex-acp', 'dist')
    await mkdir(dir, { recursive: true })
    await writeFile(join(bin, 'codex-acp.cmd'), '@exit /b 1\r\n')
    await writeFile(join(dir, 'index.js'), adapter)
    const node = join(bin, 'node.exe')
    await link(process.execPath, node).catch(() => copyFile(process.execPath, node))
  } else {
    await symlink(process.execPath, join(bin, 'node'))
    await writeFile(join(bin, 'codex-acp'), adapter, { mode: 0o700 })
  }
})
afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true, maxRetries: 3 })
})

it.each([true, false, 'redirect', 'all pages', 'deny second'])(
  'runs a bundled worker with an isolated ACP peer and approval %s',
  async (allow) => {
    const large = allow === 'all pages' || allow === 'deny second'
    const workspace = await mkdtemp(join(root, 'checkout-'))
    const file = join(workspace, 'demo.txt')
    await writeFile(file, 'before')
    const child = spawn(process.execPath, [worker], {
      cwd: root,
      windowsHide: true,
      env: {
        PATH: bin,
        HOME: root,
        USERPROFILE: root,
        APPDATA: root,
        TMPDIR: root,
        TMP: root,
        TEMP: root,
        SystemRoot: process.env.SystemRoot
      }
    })
    const exit = once(child, 'close')
    const send = (value: object) => child.stdin.write(JSON.stringify(value) + '\n')
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    const timeout = setTimeout(() => child.kill(), 10_000)
    let diagnostics = ''
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      diagnostics += chunk
    })
    let approved = 0
    let accepted = false
    let result
    const events: unknown[] = []
    try {
      send({
        type: 'start',
        id: 'fixture',
        workspace,
        home: root,
        task: 'Update the demo' + (large ? ' with a long report' : ''),
        // Simulate a new server and an older server that rejects unknown frames.
        ...(allow ? { progressNotes: true } : {}),
        ...(allow === 'redirect' ? { liveSteering: true } : {}),
        agents: { mode: 'single', members: [{ id: 'codex' }], allowEdits: true }
      })
      for await (const line of lines) {
        const message = JSON.parse(line)
        if (message.type === 'error') throw new Error(message.error)
        if (message.type === 'event') events.push(message.event)
        if (message.type === 'steered') {
          expect(message.id).toBe('correction')
          accepted = message.ok
        }
        if (message.type === 'approval') {
          approved++
          expect(message.detail).toContain('+++ demo.txt')
          expect(message.detail.length).toBeLessThanOrEqual(32_000)
          expect(message.detail).not.toMatch(/\p{Cs}/u)
          if (approved === 1) expect(message.detail).toContain('-before\n+after')
          if (large) expect(message.question).toContain(approved + ' / 3')
          if (approved === 3) expect(message.detail).toContain('END')
          expect(await readFile(file, 'utf8')).toBe('before')
          if (allow === 'redirect')
            send({ type: 'steer', id: 'correction', text: 'revert staged file' })
          else
            send({
              type: 'approval',
              id: message.id,
              allow: large ? allow === 'all pages' || approved === 1 : allow
            })
        }
        if (message.type === 'result') {
          result = message
          child.stdin.end()
        }
      }
      expect((await exit)[0], diagnostics).toBe(0)
      expect(approved).toBe(allow === 'all pages' ? 3 : allow === 'deny second' ? 2 : 1)
      expect(accepted).toBe(allow === 'redirect')
      expect(result).toMatchObject({
        text: expect.stringContaining(allow === 'redirect' ? 'Revision kept' : 'Draft prepared'),
        usage: allow === 'redirect' ? { input: 81, output: 33 } : { input: 54, output: 22 }
      })
      expect(events).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: 'status', text: expect.stringMatching(/\d+$/) }),
          expect.objectContaining({ type: 'tool', name: 'read', state: 'done' }),
          expect.objectContaining({ type: 'tool', name: 'write', state: 'done' })
        ])
      )
      expect(JSON.stringify(events)).not.toMatch(/private reasoning|"actions"/)
      expect(events.filter((e) => (e as { type: string }).type === 'progress_note')).toHaveLength(
        allow ? 1 : 0
      )
      expect(await readFile(file, 'utf8')).toBe(
        allow === 'all pages'
          ? 'after' + '变化😄'.repeat(14000) + 'END'
          : allow === true
            ? 'after'
            : 'before'
      )
    } finally {
      clearTimeout(timeout)
      if (child.exitCode === null) child.kill()
      await exit
    }
  },
  15_000
)
