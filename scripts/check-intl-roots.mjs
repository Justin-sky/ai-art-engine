// Exercises the 57 former INTL exceptions by loading real skill, emitter and
// progression rows. This is a deterministic engine probe, not live account data.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

const [input, output] = process.argv.slice(2)
if (!output) throw Error('node scripts/check-intl-roots.mjs <analysis.json> <new INTL.roots.json>')
const raw = readFileSync(input)
const { account, weapons } = JSON.parse(raw).intl
const { outputFiles } = await build({
  entryPoints: ['src/shared/gameAssets/intl/account.ts'],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  tsconfig: 'tsconfig.node.json'
})
const { resolveAccount, validateIntlAccount, createAccountFire, accountGate } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
validateIntlAccount(account)
const testedRates = [30, 60]
function checkRate(hz) {
  const rows = []
  function createRun(info) {
    const sim = createAccountFire(info, weapons, () => 0.5)
    let step = 0
    const dt = 1 / hz
    return {
      ...sim,
      advance(to, ...args) {
        const [atk, fire, change, enemy, choose] = args
        while (step < Math.round(to * hz)) {
          step++
          sim.advance(step * dt, atk, fire, change, enemy, choose, { dt, phase: 'buffs' })
          sim.advance(step * dt, atk, fire, change, enemy, choose, { dt, phase: 'shots' })
        }
      }
    }
  }
  function near(a, b) {
    assert.ok(Math.abs(a - b) < 0.00001, String(a) + ' vs ' + String(b))
  }
  function probe(id, profile) {
    const b = account.effects.find((e) => e.id === id)
    assert.ok(b?.command && !b.pending, 'unresolved root ' + id)
    const info = resolveAccount({ ...account, mode: 'manual', profile })
    const run = createRun(info)
    const skills = account.skills.filter((s) => s.effects.includes(id)).map((s) => s.id)
    assert.ok(skills.length)
    if (b.command.kind === 'ignored')
      assert.ok(info.ignored.some((s) => s.includes('#' + id) && s.includes('cmd' + b.command.cmd)))
    if (b.command.kind !== 'ignored' || b.command.cmd === 50)
      assert.ok(info.buffs.some((v) => v.id === id))
    assert.ok(!info.pending.some((s) => s.includes('battle_buff #' + id)))
    const status =
      b.command.kind !== 'ignored'
        ? 'implemented'
        : b.command.cmd === 50
          ? 'implemented-with-null-sibling'
          : 'client-null-dispatch'
    const record = {
      id,
      skills,
      profile,
      status,
      command: b.command,
      attrs: b.attrs,
      max: b.max,
      trigger: b.trigger,
      first: b.first,
      interval: b.interval,
      duration: b.duration,
      chance: b.chance,
      sibling: b.sibling
    }
    rows.push(record)
    return { run, record, info }
  }

  const guards = [
    [6, 'cureUp', -0.5],
    [9, 'elecUp', -0.2],
    [10, null, 0],
    [17, 'dmgInc', -0.2],
    [20, 'dmgInc', -0.15]
  ]
  for (const [id, attr, value] of guards) {
    const { run, record } = probe(1000001 + id * 100, { guard: { id, level: 1, star: 0 } })
    const target = {},
      shots = []
    run.advance(
      0.1,
      100,
      (s) => shots.push(s),
      undefined,
      {},
      () => target
    )
    assert.ok(
      shots.length && shots.every((s) => s.slot === 'guard' && !s.preset.startsWith('battle_buff'))
    )
    if (attr) {
      near(run.enemyModifiers(target)[attr], value)
      if (attr === 'dmgInc') near(run.inputs(undefined, target, {}).enemyDmgInc, value)
      assert.equal(run.enemyModifiers({}), undefined)
      run.advance(
        2.2,
        100,
        () => {},
        undefined,
        {},
        () => target
      )
      assert.equal(run.enemyModifiers(target), undefined)
      record.probe = { attr, value, expired: true, otherEntityUnaffected: true }
    } else {
      assert.equal(record.command.cmd, 53)
      assert.equal(run.enemyModifiers(target), undefined)
      record.probe = { extraDamage: false }
    }
  }

  for (let i = 0; i < 13; ++i) {
    function intelligence(id, drones = []) {
      const level = i * 5
      const profile = { intelligence: [{ id, level, deployed: true }], drones }
      const p = probe(3000001 + id * 100 + i, profile)
      const intel = account.intelligence.find((v) => v.id === id)
      assert.ok(p.record.skills.includes(intel.skills[level]))
      return p
    }
    {
      const { run, record, info } = intelligence(
        7,
        [7, 8, 9].map((id) => ({ id, level: 1, star: 1 }))
      )
      // Force a reproducible chance without changing the serialized catalog.
      info.series['burnUp#fleet'] = 1
      const forced = createRun(info)
      const shots = []
      forced.advance(22, 100, (s) => shots.push(s))
      const rates = shots
        .filter((s) => s.slot === 'droneActive' && !s.tick)
        .map((s) => s.burnDmgInc ?? 0)
      assert.ok(rates.length >= 21)
      assert.ok(shots.filter((s) => s.slot === 'droneBase').every((s) => !s.burnDmgInc))
      const bonus = 0.25 + i * 0.05
      rates.forEach((v, n) => near(v, Math.min(5, Math.floor(n / 3)) * bonus))
      const noTarget = []
      run.advance(10, 100, (s) => noTarget.push(s), undefined, null)
      assert.ok(noTarget.every((s) => !s.burnDmgInc))
      record.probe = {
        forcedBurnUp: 1,
        casts: rates.length,
        first: rates[0],
        peak: rates.at(-1),
        nullTargetUnchanged: true
      }
    }
    {
      const { run, record } = intelligence(13)
      const delta = []
      run.outgoing('main', false)
      run.outgoing('main', true)
      run.advance(
        2.1,
        100,
        () => {},
        (x) => delta.push(x.critDmg)
      )
      assert.equal(delta.length, 0)
      for (let n = 1; n <= 9; n++) {
        run.outgoing('main', true)
        run.advance(
          2.1 + n * (2 + 1 / hz),
          100,
          () => {},
          (x) => delta.push(x.critDmg)
        )
      }
      assert.equal(delta.length, 8)
      for (const v of delta) near(v, 0.075 + 0.015 * i)
      assert.equal(record.command.cmd, 50)
      record.probe = { increments: delta.length, critDamage: delta[0], dispel: false }
    }
    {
      const { run, record } = intelligence(15, [{ id: 7, level: 1, star: 1 }])
      const fired = []
      run.advance(1, 100, (s) => fired.push(s))
      const active = fired.find((s) => s.slot === 'droneActive')
      assert.ok(active)
      near(active.burnDmgInc, 0.075 + 0.015 * i)
      run.bindShot(active, {}, () => [0.6, 2.7])
      const input = run.inputs(active, {}, {})
      near(input.critTransSrc, 0.6)
      near(input.critDmgTransSrc, 2.7)
      near(input.critTransRatio, 0.2 + 0.03 * i)
      near(input.critDmgTransRatio, 0.4)
      const main = { slot: 'main' },
        guard = { slot: 'guard' }
      run.bindShot(main, {})
      run.bindShot(guard, {})
      assert.equal(run.inputs(main, {}, {}).critTransRatio, 0)
      assert.equal(run.inputs(guard, {}, {}), undefined)
      record.probe = { ...input, burnDmgInc: active.burnDmgInc, guardUnchanged: true }
    }
    {
      const { run, record, info } = intelligence(35)
      assert.equal(record.command.cmd, 52)
      near(record.command.ratio, 0.0315 + i * 0.0065)
      assert.ok(!info.buffs.some((b) => b.id === record.id))
      const changes = []
      run.advance(
        10,
        100,
        (s) => changes.push(s),
        (v) => changes.push(v)
      )
      assert.equal(changes.length, 0)
      record.probe = { extraHp: false }
    }
  }
  rows.sort((a, b) => a.id - b.id)
  assert.equal(new Set(rows.map((v) => v.id)).size, 57)
  return rows
}
const [rows, secondRate] = testedRates.map(checkRate)
assert.deepEqual(rows, secondRate)
const counts = Object.fromEntries(
  [...new Set(rows.map((v) => v.status))].map((k) => [k, rows.filter((v) => v.status === k).length])
)
assert.deepEqual(counts, {
  implemented: 30,
  'implemented-with-null-sibling': 13,
  'client-null-dispatch': 14
})
const report = {
  region: 'INTL',
  sha256: createHash('sha256').update(raw).digest('hex'),
  counts,
  testedRates,
  checks: rows.length * testedRates.length,
  roots: account.effects.length,
  pending: account.effects.filter((b) => b.pending).map((b) => b.id),
  pveDisabled: account.effects.filter((b) => b.disabled).length,
  contextual: account.effects.flatMap((b) =>
    Object.entries(b.attrs)
      .filter(([k]) => accountGate(k))
      .map(([key, amount]) => ({
        id: b.id,
        key,
        amount,
        reason: accountGate(key),
        trigger: b.trigger,
        first: b.first,
        delay: b.delay,
        interval: b.interval,
        threshold: b.threshold,
        max: b.max
      }))
  ),
  scope:
    '本地分析引擎 30/60 Hz 定向复测。两种帧率的判定结果一致，未比较逐帧时刻。账号为人工设置。无服务端结算，不证明整场实战等价。',
  notes: [
    'contextual 另列全部根效果中需敌方无人机、哨卫或技能治疗的属性，仍跟踪条件、层数及同组其他属性。主线普通敌弹没有相应槽位，技能治疗在 PVE 禁用。',
    '30 条包含可执行的本地命令。单体减疗和电系削弱保留在指定部位，无对应敌方治疗或无人机时不影响当前伤害。',
    '13 条暴伤正常叠加。其兄弟命令 50 和另 14 条的命令 52、53 在本地 ToBattleCommandArgs 无处理分支，不执行额外驱散、生命或伤害。',
    '叠层探针设 burnUp 为 1 且固定随机数 0.5。转暴探针指定三槽均值为 0.6 及 2.7。'
  ],
  sources: [
    'BattleModule/Runtime/Core/BattleEntity.cs:765-791',
    'BattleModule/Runtime/Commands/HpRegenCommand.cs:35-40',
    'BattleModule/Runtime/Commands/BattleCommandArgsGenerator.cs:73-86,360-583',
    'BattleModule/Runtime/Core/BehaviourManager.cs:53-206',
    'BattleModule/Runtime/Core/ObjBuffManager.cs:490-552',
    'BattleModule/Runtime/Buffs/BehavBuff.cs:146-195',
    'BattleModule/Runtime/Data/DamageCalculator.cs:427-455,482-489,708-725,861-895',
    'BattleModuleData/ValueSet.cs:1001-1015'
  ],
  rows
}
writeFileSync(output, JSON.stringify(report, null, 2), { flag: 'wx' })
console.log(
  JSON.stringify({
    counts,
    roots: report.roots,
    pending: report.pending,
    pveDisabled: report.pveDisabled
  })
)
