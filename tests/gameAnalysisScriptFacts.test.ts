import { describe, expect, it } from 'vitest'
import { scanAssignments } from '../src/shared/gameAssets/analysis/scriptFacts'

function scan(ext: string, text: string, source = true) {
  const facts: {
    path: string
    field: string
    value: number
    line?: number
    candidate?: boolean
  }[] = []
  const unresolved = scanAssignments(text, ext, source, (path, field, raw, line, candidate) => {
    facts.push({ path, field, value: Number(String(raw).replace(/%$/, '')), line, candidate })
  })
  return { facts, unresolved, values: facts.map((r) => [r.field, r.value]) }
}

describe('bounded, non-executing assignment scan', () => {
  it('reads C# constants, typed arrays, properties and dictionary initializer forms', () => {
    const r = scan(
      'cs',
      [
        'public const float Attack = 44f, Armor=-2.5D; // fake=90',
        'static int[] Costs = new int[] { 4, 7, 12 }; /* hp=211 */',
        'public int Speed { get; set; } = 5;',
        'var a = new Dictionary<string, int>() { ["life"]=210, {"block",8} };',
        'var notes=@"old ""armor=42"""; float calc=power*32;'
      ].join('\n')
    )
    expect(r.values).toEqual([
      ['Attack', 44],
      ['Armor', -2.5],
      ['Costs', 4],
      ['Costs', 7],
      ['Costs', 12],
      ['Speed', 5],
      ['life', 210],
      ['block', 8]
    ])
    expect(r.facts[3]).toMatchObject({ path: 'Costs@2.13[1]', line: 2 })
    expect(r.unresolved).toBe(1)
    expect(r.facts.every((f) => f.candidate)).toBe(true)
  })
  it('reads Lua parallel locals, nested tables and long comments without treating string contents as assignments', () => {
    const r = scan(
      'lua',
      [
        'local hp, atk=80, 9 -- mana = 500',
        '--[=[ hp=5000 ]=]',
        'local note = [=[ power = 466 ]=]',
        'return { ["cost"] = 12, stats = { level = 3, damage = {-5,6,7}, other = getCost(999) } }'
      ].join('\n')
    )
    expect(r.values).toEqual([
      ['hp', 80],
      ['atk', 9],
      ['cost', 12],
      ['level', 3],
      ['damage', -5],
      ['damage', 6],
      ['damage', 7]
    ])
    expect(r.facts.at(-1)?.path).toContain('/stats/damage[2]')
    expect(r.unresolved).toBe(1)
  })
  it.each(['ts', 'js'])('extracts %s object fields and preserves line numbers', (ext) => {
    const r = scan(
      ext,
      [
        'const title = "skill: 100"; // attack=133',
        'const test = /hp=123/; const actor = {',
        '  life: 3, "speed": .25, hits:[1, { attack: 6, chance: 3e-2 }],',
        '  calc: getReward(231), percent: 42+bonus,',
        '  /* wrong=5; */ flags: [0x10, 1_500]',
        '};',
        'const low = -2, high = 4;',
        ext === 'ts' ? 'const gain:number=8;' : 'let gain=8;'
      ].join('\n')
    )
    expect(r.values).toEqual([
      ['life', 3],
      ['speed', 0.25],
      ['hits', 1],
      ['attack', 6],
      ['chance', 0.03],
      ['flags', 16],
      ['flags', 1500],
      ['low', -2],
      ['high', 4],
      ['gain', 8]
    ])
    expect(r.facts[3]).toMatchObject({ line: 3, path: 'actor@2.29/hits[1]/attack' })
    expect(r.facts.every((f) => f.candidate)).toBe(true)
    expect(r.unresolved).toBeGreaterThanOrEqual(2)
  })
  it.each(['py', 'gd'])('parses typed %s assignments without reading docstrings', (ext) => {
    const r = scan(
      ext,
      [
        '""" old: 99\n attack=123 """',
        ext === 'py' ? 'base, cap = 5, 10' : 'var base := 5; var cap: int = 10',
        'factors: float = -2.0e+2 # bogus=80',
        'loot = {"rare": [2,3], "nested":{"rate":0.8}, "msg":"cost=40"}'
      ].join('\n')
    )
    expect(r.values).toEqual([
      ['base', 5],
      ['cap', 10],
      ['factors', -200],
      ['rare', 2],
      ['rare', 3],
      ['rate', 0.8]
    ])
  })
  it.each(['toml', 'ini'])('keeps %s sections and treats config values as configured', (ext) => {
    const r = scan(
      ext,
      '[combat]\r\nrange = 40\nchance = "35%"\nbonus = [2,3]\n# old=10\nparams={ def=2, atk=8 }',
      false
    )
    expect(r.values).toEqual([
      ['range', 40],
      ['chance', 35],
      ['bonus', 2],
      ['bonus', 3],
      ['def', 2],
      ['atk', 8]
    ])
    expect(r.facts.every((f) => f.path.startsWith('[combat]/') && !f.candidate)).toBe(true)
    expect(r.unresolved).toBe(0)
  })
  it('does not mistake comparisons or computed assignments for values and bounds recursive nesting', () => {
    expect(
      scan('js', 'if (hp == 7) call(800); const x=5+rand(); const y=14*hp; const msg="gain=1";')
        .values
    ).toEqual([])
    const bad = scan('ts', 'const d=' + '['.repeat(1000) + '1' + ']'.repeat(1000))
    expect(bad.unresolved).toBeGreaterThan(0)
    expect(bad.values).toEqual([])
  })
})
