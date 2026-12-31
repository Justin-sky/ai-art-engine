import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  validateIntlWeapons,
  type IntlQueue,
  type IntlWeapons,
  type IntlCard,
  type IntlFighter,
  type IntlPreset
} from '../../src/shared/gameAssets/intl/weapons'
import type { FlightTables } from './flightNumerical'

type Row = Record<string, unknown>
type Stats = Record<string, number>
function check(ok: unknown, id: string): asserts ok {
  if (!ok) throw Error('INTL weapons · ' + id)
}
function row(value: unknown): Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Row) : {}
}
function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.map(row) : []
}
function ids(value: unknown) {
  return Array.isArray(value) ? value.map(Number) : []
}
function names(value: unknown) {
  return Array.isArray(value) ? value.map((t) => (t == null ? '' : String(t))) : []
}
function attr(value: unknown) {
  const result: Stats = Object.create(null)
  for (const [k, v] of Object.entries(row(value))) {
    if (k === 'armor') Object.assign(result, attr(v))
    else if (typeof v === 'number' || typeof v === 'boolean') result[k] = Number(v)
  }
  return result
}
function globalAndPart(skill: Row, part: number) {
  const result: Stats = Object.create(null)
  for (const item of rows(skill.attrs2)) {
    for (const p of ['battle', 'emit']) {
      const params = ids(item[p + 'AttrParam'])
      const i = params.length ? params.indexOf(part) : 0
      if (i >= 0) Object.assign(result, attr(rows(item[p + 'Attrs'])[i]))
    }
  }
  return result
}
function behavior(item: Row) {
  const params: Row = Object.create(null)
  for (const b of rows(item.behavs)) {
    for (let i = 1; i <= 8; i++)
      if (b['cmdParamKey' + i]) params[String(b['cmdParamKey' + i])] = b['cmdParamVal' + i]
  }
  return params
}
function card(s: Row): IntlCard {
  const parts = new Map<number, IntlCard['parts'][number]>()
  const secondary: IntlCard['secondary'] = []
  function get(index: number) {
    if (!parts.has(index)) parts.set(index, { index, preset: '', attr: Object.create(null) })
    return parts.get(index)!
  }
  const list = ids(s.emittingPart)
  names(s.emittingPreset).forEach((name, i) => {
    if (name && i < list.length) get(list[i]!).preset = name
  })
  for (const field of rows(s.attrs2)) {
    for (const key of ['emit', 'battle']) {
      const domain = Number(field[key + 'AttrTarget'])
      if (domain === 12 && key === 'emit') {
        const units = names(field.emitAttrStrParam)
        rows(field.emitAttrs).forEach((value, i) => {
          const a = attr(value)
          if (units[i] && Object.keys(a).length) secondary.push({ unit: units[i]!, attr: a })
        })
      }
      if (domain !== 20 && domain !== 10) continue
      const indexes = ids(field[key + 'AttrParam'])
      rows(field[key + 'Attrs']).forEach((value, i) => {
        if (i >= indexes.length) return
        const target = get(indexes[i]!)
        const props = attr(value)
        for (const [k, v] of Object.entries(props)) {
          if (k === 'types') continue
          target.attr[k] = v
        }
      })
    }
  }
  const extra = row(s.unitSpecialAttr)
  return {
    id: Number(s.id),
    gear: ids(s.canUseEquipIds).filter((n) => n > 0),
    parts: [...parts.values()].filter((p) => p.preset || Object.keys(p.attr).length),
    secondary,
    recover: Number(extra.usPowerRecoverP ?? 0),
    extra: Number(extra.extraUltimateLimit ?? 0)
  }
}
function number(src: string, key: string, def?: number) {
  const m = new RegExp('^ +m_' + key + ': +([^\\s]+)', 'm').exec(src)
  const n = m ? Number(m[1]) : def
  check(n !== undefined && Number.isFinite(n), 'missing ' + key)
  return n
}
function range(src: string, name: string) {
  const m = new RegExp('m_' + name + 'Range:\\s*min: (\\S+)\\s*max: (\\S+)').exec(src)
  return m ? [Number(m[1]), Number(m[2])] : [0, 0]
}

export function compileIntlWeapons(root: string, read: FlightTables): IntlWeapons {
  root = realpathSync(root)
  const hash = new Map<string, string>()
  const base = 'Assets/BundleAssets/'
  function load(file: string, track = true) {
    const path = join(root, file)
    check(
      realpathSync(path) === path &&
        statSync(path).isFile() &&
        statSync(path).size <= 32 * 1024 * 1024,
      'invalid resource ' + file
    )
    const bytes = readFileSync(path)
    if (track) hash.set(file, createHash('sha256').update(bytes).digest('hex'))
    return bytes.toString('utf8')
  }
  function table(name: string) {
    load('Res/Config/INTL/' + name + '.txt')
    return read(name)
  }
  function byId(name: string) {
    const idx = new Map(table(name).map((t) => [Number(t.id), t]))
    return (id: unknown) => {
      const v = idx.get(Number(id))
      check(v, name + '#' + id)
      return v
    }
  }
  const data: IntlWeapons = {
    schema: 'intl-weapons@1',
    gear: [],
    fighters: [],
    cards: [],
    presets: [],
    sources: [],
    notes: [
      'EquipDataExtensions.GetDefaultEmittingPresets → DanmakuData.m_emitterQueues · StandardEmitter / EmittingSystem / EmittingCalculator.',
      'INTL grade 1, base fighter skills, affectedShooters and skill attrs2. Hornet and spawning-pet skills use fighterStar (default 0). No inferred ownership or live event overrides.',
      'Frame-stepped player fire with DOT opportunities over the configured lifetime. Aim, contact duration, angular movement, wall bounce, orbit interception, temporary zones and secondary hits require collision traces.',
      'Active abilities trigger as soon as available. Separate drone, companion and guard inventories require player data.',
      'FighterDataProvider.GatherExtraAttrCommandArgs / GatherBattleCommandArgs, HornetPetController.Update, StandardPetController.Update, SpawningPetController.Ready, ChainBlade.UpdateState. Pet positions and blade contacts are planar estimates, without Unity physics or enemy target ordering.',
      'EmittingUtil.GetBulletPrefab, BulletBehavior.Init, CreateEmitObjBehavior and IsolatedEmitter.Update. Selected projectile variants and nested volleys use the INTL prefab graph. Rotation and collisions require frame traces. Energy boxes assume immediate pickup.'
    ]
  }
  const place = byId('equip_place_def')
  const stage = table('equip_stage')
  const skill = byId('equip_extra_skill')
  const ultimate = byId('ultimate_skill_def')
  const fs = byId('fighter_extra_skill')
  const suits = table('equip_suit')
  const resources = new Set<string>()
  function optionalTable(name: string) {
    return existsSync(join(root, 'Res/Config/INTL/', name + '.txt')) ? table(name) : []
  }
  const use = (s: string) => {
    if (s) resources.add(s)
    return s
  }
  for (const e of table('equip_comp_def')) {
    const id = Number(e.id)
    if (id === 999999) continue
    const type = Number(e.compType)
    const pos = place([0, 1, 2, 3, 5, 4, 7][type])
    check(pos.canEquipped === type, 'unknown place #' + id)
    const parts = ids(pos.affectedShooters)
    const i = e.ultimateSkillId ? Number(e.ultimateSkillId) - 1 : 0
    const part = parts[i]!
    const preset = names(e.defaultEmittingPresets)
    const props = e.defaultSkillId ? globalAndPart(skill(e.defaultSkillId), part) : {}
    const u = e.ultimateSkillId ? ultimate(e.ultimateSkillId) : undefined
    if (u) props.ultimatePart = part
    const base = stage.find((s) => s.group === e.group && s.grade === 1)
    check(base, 'grade 1 #' + id)
    data.gear.push({
      id,
      type,
      element: Number(e.atkType),
      atk: Number(base.initialAtk ?? 0),
      attr: props,
      presets: (u ? [preset[i]!] : preset).map(use),
      limit: Number(u?.pointLimit ?? 0),
      duration: Number(u?.duration ?? 0)
    })
  }
  const battleSkills = byId('battle_skill_def')
  for (const d of optionalTable('drone_base')) {
    use(String(d.base_emit_preset ?? ''))
    use(String(d.active_skill_emit_preset ?? ''))
  }
  for (const g of optionalTable('guard_main')) use(String(g.activeSkillEmitPreset ?? ''))
  const unlocks = optionalTable('fighter_extra_attr')
  const groups = byId('item_drop_group'),
    drops = byId('item_drop_def'),
    items = byId('item_def'),
    buffs = byId('battle_buff')
  for (const s of read('battle_skill_def')) {
    const c = card(s)
    for (const p of c.parts) use(p.preset)
    data.cards.push(c)
  }
  // Resolve Unity references by GUID. Never interpolate a config-provided name into a filesystem path.
  function files(dir: string, ext: string) {
    const path = join(root, base + dir)
    check(realpathSync(path) === path, 'linked ' + dir)
    const entries = readdirSync(path, { withFileTypes: true })
    check(entries.length < 30000, 'file limit')
    const result = new Map<string, string>()
    for (const e of entries)
      if (e.isFile() && e.name.endsWith(ext))
        result.set(e.name.slice(0, -ext.length), base + dir + '/' + e.name)
    return result
  }
  const dm = files('DanmakuData', '.asset')
  const bullets = files('BattleBullets', '.prefab')
  const iso = files('IsolatedEmitters', '.prefab')
  const units = files('BattleUnits', '.prefab')
  function guids(map: Map<string, string>) {
    const result = new Map<string, string>()
    for (const [name, path] of map) {
      const m = /^guid: (\w+)$/m.exec(load(path + '.meta', false))
      if (m) result.set(m[1]!, name)
    }
    return result
  }
  const dmGuid = guids(dm),
    bulletGuid = guids(bullets)
  function linked(file: string) {
    const name = dmGuid.get(/m_preset: .*?guid: (\w+)/.exec(load(file))?.[1] ?? '')
    check(name, 'missing m_preset ' + file)
    load(dm.get(name)! + '.meta')
    return use(name)
  }
  function anchors(unit: string) {
    const path = units.get(unit)
    check(path, 'pet owner ' + unit)
    const src = load(path)
    const list = /^ +Pet_Anchors:((?:\r?\n +- \{fileID: \d+\})+)/m.exec(src)?.[1]
    check(list, 'missing anchors ' + unit)
    return [...list.matchAll(/fileID: (\d+)/g)].map(([, id]) => {
      const part = src.split(new RegExp('^--- !u!4 &' + id + '\\r?$', 'm'))[1]?.split('---')[0]
      const pos = part && /m_LocalPosition: \{x: ([^,]+), y: [^,]+, z: ([^}]+)\}/.exec(part)
      check(pos, 'pet anchor ' + unit + ' #' + id)
      return { x: Number(pos[1]), z: Number(pos[2]) }
    })
  }
  function blade(unit: string) {
    const path = units.get(unit)
    check(path, 'blade ' + unit)
    const src = load(path)
    const file = bullets.get(/m_BulletResName: (\S+)/.exec(src)?.[1] ?? '')
    check(file, 'blade bullet ' + unit)
    const col = load(file).split('CapsuleCollider:')[1]?.split('---')[0]
    const center = col && /m_Center: \{x: ([^,]+), y: [^,]+, z: ([^}]+)\}/.exec(col)
    check(col && center && number(col, 'Direction') === 2, 'blade collider ' + unit)
    const size = number(src, 'Size'),
      radius = number(col, 'Radius') * size
    return {
      unit,
      count: number(src, 'BulletCount'),
      speed: 300 * number(src, 'Speed'),
      renew: number(src, 'BulletRenewCd'),
      radius,
      span: Math.max(0, (number(col, 'Height') * size) / 2 - radius),
      center: { x: Number(center[1]) * size, z: Number(center[2]) * size }
    }
  }
  for (const fighter of table('fighter_def')) {
    const id = Number(fighter.id)
    if (!fighter.isOpen || id === 999999) continue
    const skill = fs(fighter.extraSkillId)
    const b = behavior(skill)
    const part = ids(skill.emittingPart)[0] ?? 0
    const a = globalAndPart(skill, part)
    const out: IntlFighter = {
      id,
      element: Number(fighter.atkType),
      rarity: Number(fighter.rarity),
      skill: Number(skill.id),
      required: ids(skill.equipConstrains).filter((n) => n > 0),
      part,
      preset: use(names(skill.emittingPreset)[0] ?? ''),
      attr: a,
      cd: Number(b.cd ?? skill.skillCD ?? 0),
      duration: Number(b.duration ?? skill.duration ?? 0)
    }
    if (b.phantomAtkRatio) a.phantomAtkRatio = Number(b.phantomAtkRatio)
    for (const child of ids(skill.childSkillIds)) {
      const params = behavior(fs(child))
      if (params.hpSuckRatio) a.hpSuckRatio = Number(params.hpSuckRatio)
      if (params.hpLosePerSec) {
        a.hpLosePerSec = Number(params.hpLosePerSec)
        a.attBuffPerPct = Number(params.attBuffPerPct)
        a.formCd = Number(params.cd)
      }
    }
    if (b.dropGroupId) {
      const group = groups(b.dropGroupId)
      const drop = ids(group.DropID)
      check(
        group.dropProb === 1 && drop.length === 1 && b.dropCount === 1,
        'unsupported fighter drops'
      )
      const item = items(drops(drop[0]).itemId)
      const buff = buffs(behavior(battleSkills(item.skillId)).buffIds)
      const props = behavior(buff)
      check(
        buff.activeProb === 1 && buff.rfDuration === 1 && item.type === 901,
        'unsupported fighter energy box'
      )
      a.boxCd = Number(b.cd)
      a.boxDuration = Number(buff.duration)
      a.boxMax = Number(buff.maxStack)
      a.boxPhysic = Number(props.physicAtk)
      a.boxEnergy = Number(props.energyAtk)
    }
    const upgrades = unlocks
      .filter((u) => u.ownerId === id && u.unlockWay === 2)
      .map((u) => {
        const skill = fs(u.extraSkillId)
        return { star: Number(u.unlockValue), skill, params: behavior(skill) }
      })
      .sort((a, b) => a.star - b.star)
    const standard = upgrades.filter((u) => u.params.petType === 1)
    if (standard.length) {
      const first = standard[0]!
      const path = units.get(String(first.params.unitRes))
      const owner = units.get(String(fighter.unitName))
      check(path && owner && first.params.petFollow === 1, 'standard pet ' + id)
      // PetData.SetFrom retains the first unitRes and followOwner. Later
      // unlocks replace positive numeric parameters only.
      const levels = standard.map(({ star, params }) => ({
        star,
        count: Number(params.petCount),
        atk: 0,
        interval: Number(params.petRenewCd) + Number(params.duration),
        duration: Number(params.duration)
      }))
      out.pet = {
        hornet: false,
        levels,
        anchors: anchors(String(fighter.unitName)),
        follow: {
          preset: linked(path),
          speed: number(load(owner), 'MoveSpeed'),
          attr: globalAndPart(first.skill, 13)
        }
      }
    } else if (b.petType === 2 || b.petType === 4) {
      const path = units.get(String(b.unitRes))
      check(path, 'pet unit ' + id)
      out.preset = linked(path)
      const hornet = b.petType === 2
      const levels = hornet
        ? rows(fighter.starLevels).map((s) => ({
            star: Number(s.levelValue),
            count: Number(s.pointSkillSecondVal),
            atk: Number(s.pointSkillMainVal),
            interval: 0,
            duration: 0
          }))
        : [
            {
              star: 0,
              count: Number(b.petCount),
              atk: 0,
              interval: Number(b.petSpawnInt),
              duration: Number(b.duration)
            }
          ]
      if (!hornet) {
        for (const { star, params: upgrade } of upgrades) {
          if (upgrade.petType === 4)
            levels.push({
              star,
              count: Number(upgrade.petCount),
              atk: 0,
              interval: Number(upgrade.petSpawnInt),
              duration: Number(upgrade.duration)
            })
        }
        a.petSpawnInt = Number(b.petSpawnInt)
        a.petCount = Number(b.petCount)
      }
      out.pet = { hornet, levels, anchors: anchors(String(fighter.unitName)) }
    }
    if (b.powerRatio) {
      a.fieldCd = out.cd
      a.fieldDur = out.duration
      a.fieldRatio = Number(b.powerRatio)
    }
    if (part === 12) a.transformAtkP = a.atkP ?? 0
    if (part === 12) delete a.atkP
    if (ids(skill.emittingPart).includes(12) && a.damageByCardCount) a.cardsTransform = 1
    const suit = suits.find((s) => s.compFighter === id)
    if (suit) {
      const five = fs(suit.suit5)
      const ext = behavior(five)
      out.suit = {
        ids: [suit.compMainGun, suit.compAssistantGun, suit.compMissile, suit.compArmor].map(
          Number
        ),
        cd: Number(five.skillCD),
        duration: Number(five.duration),
        atk: globalAndPart(five, 12).atkP!,
        preset: use(names(five.emittingPreset)[0] ?? ''),
        ...(ext.extUnitType === 4 ? { blade: blade(String(ext.unitRes)) } : {})
      }
    }
    data.fighters.push(out)
  }
  const cache = new Map<string, IntlQueue['child']>()
  const radii = new Map<string, number>()
  const ringScales = new Map<string, number>()
  function inherent(src: string) {
    if (!/m_useInherentEmitAttr: 1/.test(src)) return
    const body = src.split('m_inherentEmitAttr:')[1]?.split(/\r?\n  \S/)[0] ?? ''
    const values: Stats = Object.create(null)
    for (const [, name, value] of body.matchAll(/^    (\w+): ([-+.\deE]+)$/gm))
      if (Number(value)) values[name!] = Number(value)
    return values
  }
  function secondary(guid?: string) {
    if (!guid) return
    if (cache.has(guid)) return cache.get(guid)
    const file = bullets.get(bulletGuid.get(guid) ?? '')
    check(file, 'unresolved bullet ' + guid)
    load(file + '.meta')
    const src = load(file)
    // Point and sphere projectiles must not become infinite forward rays
    // just because they are stationary. Long capsules stay on the ray path.
    const collider = /(?:Sphere|Capsule)Collider:([\s\S]+?)(?:\n---|$)/.exec(src)?.[1]
    if (collider) {
      const r = number(collider, 'Radius', 0),
        height = number(collider, 'Height', 0)
      if (r > 0.001 && height <= 2 * r) radii.set(guid, r)
      if (/^Drone_Bullet_(Fire|Ice|Lightning)Ring$/.test(bulletGuid.get(guid) ?? '')) {
        // BattleBullet.UpdateForLife scales the collider only when the
        // root transform is in m_LifeEffectGroup. Ignore particle sizes.
        const target = /m_LifeEffectGroup:[\s\S]*?transforms:\s*- \{fileID: (\d+)\}/.exec(src)?.[1]
        const root =
          src.split('--- !u!4 &' + target + '\n')[1]?.split('\n---')[0] ??
          src.split('--- !u!4 &' + target + '\r\n')[1]?.split('\n---')[0] ??
          ''
        const owner = /m_GameObject: \{fileID: (\d+)\}/.exec(collider)?.[1]
        const scale = /m_LocalScale: \{x: ([^,]+), y: ([^,]+), z: ([^}]+)\}/.exec(root)
        check(
          target &&
            owner &&
            root.includes('m_GameObject: {fileID: ' + owner + '}') &&
            scale &&
            number(src, 'IsPersistent') === 1 &&
            !number(src, 'DontRemoveOnHit'),
          'unknown drone ring collider'
        )
        ringScales.set(guid, Math.max(...scale.slice(1).map(Number)))
      }
    }
    const body = src.split('m_createEmitterParam:')[1]?.split(/\r?\n  \S/)[0]
    const unit = body && /^ +newEmitterUnit: +(\S+)/m.exec(body)?.[1]
    const path = unit && iso.get(unit)
    const emitter = path ? load(path) : ''
    const child =
      path && body
        ? {
            name: linked(path),
            unit,
            events: Number(/bulletEvent: (\d+)/.exec(body)?.[1] ?? 0),
            gated: /forBlastEffect: 1/.test(body),
            ignore: /isIgnoreHitEntity: 1/.test(body),
            passive: !/createEmitterUnit: 1/.test(src),
            duration: Number(/^ +lifeDuration: (\S+)/m.exec(emitter)?.[1] ?? 1),
            inherent: inherent(emitter),
            limit: Number(/canTriggerCount: (\d+)/.exec(body)?.[1] ?? 99),
            follow: Number(/followType: (\d+)/.exec(body)?.[1] ?? 0),
            remove: Number(/removeEvent: (\d+)/.exec(body)?.[1] ?? 0),
            ignoreTarget: /isIgnoreFollowTarget: 1/.test(body)
          }
        : undefined
    cache.set(guid, child)
    return child
  }
  for (const name of resources) {
    const path = dm.get(name)
    check(path, 'missing INTL preset ' + name)
    const [head, ...queues] = load(path).split(/^\s*- m_emitParam:\s*$/m)
    check(head && queues.length > 0 && queues.length <= 24, 'invalid ' + name)
    const p: IntlPreset = {
      name,
      scale: number(head, 'atkAddition'),
      inherit: !!number(head, 'inheritParentAtkAddition', 0),
      realtime: !!number(head, 'realTimeSetBullet', 0),
      loop: !!number(head, 'loop'),
      start: number(head, 'startDelay', 0),
      queues: []
    }
    for (const q of queues) {
      const random = number(q, 'atRandom', 0)
      const jitter = random
        ? [...range(q, 'speed'), ...range(q, 'angle'), ...range(q, 'delay')]
        : undefined
      const turning = q.split('m_turnParam:')[1] ?? ''
      const motion: NonNullable<IntlQueue['motion']> = {}
      if (number(q, 'useMaxSpeed', 0)) motion.maxSpeed = number(q, 'maxSpeed')
      if (number(q, 'useRestriction', 0) && number(q, 'targetedLaser', 0)) motion.targeted = true
      if (number(q, 'useTurn', 0) && number(turning, 'speedPattern', 0) !== 1) {
        motion.angularSpeed = number(turning, 'accelerationSpeed', 0)
        if (number(turning, 'speedPattern', 0) === 2) {
          motion.waveRange =
            number(turning, 'sinWaveRange') * (number(turning, 'sinWaveInverse', 0) ? -1 : 1)
          motion.waveSpeed = number(turning, 'sinWaveSpeed')
        }
      }
      const guid = /m_bulletPrefab: .*?guid: (\w+)/.exec(q)?.[1]
      const set = /^ +m_bulletPrefabSet:((?:\r?\n +- \{fileID: [^}]+\})+)/m.exec(q)?.[1]
      const variants = set
        ? [...set.matchAll(/\{fileID: ([^}]+)\}/g)].map((m) => {
            const key = /guid: (\w+)/.exec(m[1]!)?.[1]
            check(key && bulletGuid.has(key), 'unresolved variant ' + name)
            const child = secondary(key)
            return { bullet: bulletGuid.get(key)!, child, radius: radii.get(key) }
          })
        : undefined
      const entry: IntlQueue = {
        count: number(q, 'bulletNum'),
        ways: number(q, 'multiWay', 0) ? number(q, 'wayNum') : 1,
        delay: number(q, 'betweenDelay'),
        after: number(q, 'afterDelay'),
        speed: number(q, 'bulletSpeed'),
        acceleration: number(q, 'accelerationSpeed', 0),
        angle: number(q, 'angle', 0),
        spread: number(q, 'betweenAngle', 0),
        offset: number(q, 'pos', 0),
        spacing: number(q, 'betweenPos', 0),
        homingTurn:
          number(q, 'useTurn', 0) && number(turning, 'speedPattern', 0) === 1
            ? number(turning, 'homingAngleSpeed', 0)
            : 0,
        homing: !!(
          (number(q, 'useTurn', 0) && number(turning, 'speedPattern', 0) === 1) ||
          (number(q, 'lockTarget', 0) && number(q, 'aimTarget', 0))
        ),
        chance: number(q, 'useProbShot', 0) ? number(q, 'shotProb') : 1,
        life: number(q, 'lifeWay', 0) === 1 ? number(q, 'lifetime') : 0,
        persistent: !!number(q, 'useMaxActiveNum', 0) && number(q, 'maxActiveNum', 0) === 1,
        jitter,
        bullet: guid ? bulletGuid.get(guid) : undefined,
        variants,
        child: secondary(guid),
        radius: guid ? radii.get(guid) : undefined,
        motion: Object.keys(motion).length ? motion : undefined
      }
      if (guid && ringScales.has(guid)) {
        const curve = q.split('m_sizeCurveOverLT:')[1]?.split('m_PreInfinity:')[0] ?? ''
        const keys = [
          ...curve.matchAll(/time: (\S+)\s+value: (\S+)\s+inSlope: (\S+)\s+outSlope: (\S+)/g)
        ]
        const end = Number(keys[1]?.[2])
        check(
          number(q, 'sizeOverLTEnabled') === 1 &&
            keys.length === 2 &&
            Number(keys[0]?.[1]) === 0 &&
            Number(keys[0]?.[2]) === 0 &&
            Number(keys[1]?.[1]) === 1 &&
            Number(keys[0]?.[4]) === end &&
            Number(keys[1]?.[3]) === end &&
            entry.radius,
          'unsupported INTL drone ring curve'
        )
        entry.ringRadius = Math.fround(
          Math.fround(ringScales.get(guid)!) * Math.fround(entry.radius) * end
        )
      }
      p.queues.push(entry)
    }
    data.presets.push(p)
  }
  data.sources = [...hash].map(([file, sha256]) => ({ file, sha256 }))
  validateIntlWeapons(data)
  return data
}
