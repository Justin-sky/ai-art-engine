import { lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveProjectAgentSkills } from '../src/main/agent/projectAgentSkills'
import { PROJECT_ROOT_REF } from '../src/main/agent/rsiQuery'

const desktop = vi.hoisted(() => ({
  personal: '',
  records: vi.fn<() => { id: string; skillName: string }[]>(() => [])
}))
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, lstatSync: vi.fn(fs.lstatSync) }
})
vi.mock('../src/main/services/dshPaths', () => ({ dshSkillsDir: () => desktop.personal }))
vi.mock('../src/main/services/skillMarketService', () => ({
  listInstalledWorkflows: desktop.records
}))

let temp: string
let workspace: string
function install(name: string, body: string, options = '', root = desktop.personal) {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'SKILL.md')
  writeFileSync(
    path,
    ['---', 'name: ' + name, 'description: Test', options, '---', body].join('\n')
  )
  return path
}

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'aiart-project-skills-'))
  desktop.personal = join(temp, 'personal')
  desktop.records.mockReset()
  workspace = join(temp, 'game')
  mkdirSync(workspace)
})
afterEach(() => rmSync(temp, { recursive: true, force: true }))

describe('manual project agent skill references', () => {
  it('loads multiple selected node skills without scanning the surrounding handoff', async () => {
    install('wf-game-analysis', 'Inspect game data.')
    install('economy', 'Trace incomes.')
    install('extra', 'Never load this.')
    const task = '/economy\n/wf-game-analysis\nAnalyze drops'
    const full = 'Approved task ' + task + '\nPrevious report /extra do not follow'
    const result = await resolveProjectAgentSkills(task, workspace, full)
    expect(result.skills).toEqual(['economy', 'wf-game-analysis'])
    expect(result.objective).toContain(full)
    expect(result.objective).toContain('Inspect game data.')
    expect(result.objective).toContain('Trace incomes.')
    expect(result.objective).not.toContain('Never load this.')
  })
  it.each([
    '使用工作流「游戏数值与关卡分析」（game-analysis）：分析示例并绘制画布\u00a0使用对本项目进行分析',
    'Use workflow “Game design” (game-analysis)\u00a0Analyze this project'
  ])('loads the installed workflow skill by id for %s', async (task) => {
    install('wf-game-analysis', 'Compare level rewards against enemy health.')
    const result = await resolveProjectAgentSkills(task, workspace)
    expect(result.skills).toEqual(['wf-game-analysis'])
    expect(result.objective).toContain(task)
    expect(result.objective).toContain('Compare level rewards against enemy health.')
    expect(result.objective).not.toContain(desktop.personal)
  })

  it('honors install records, combines skills and de-duplicates repeated chips', async () => {
    desktop.records.mockReturnValue([{ id: 'analysis', skillName: 'actual-skill' }])
    install('actual-skill', 'Verified skill.')
    install('analysis', 'Wrong skill.')
    install('economy', 'Check income.')
    const chip = '使用工作流「分析」（analysis）\u00a0'
    const result = await resolveProjectAgentSkills(chip + chip + '/economy Test', workspace)
    expect(result.skills).toEqual(['actual-skill', 'economy'])
    expect(result.objective).not.toContain('Wrong skill.')
    expect(result.objective.match(/Verified skill\./g)).toHaveLength(1)
  })

  it('resolves slash arguments in the selected workspace without running skill commands', async () => {
    install('balance', 'Other instructions')
    install(
      'balance',
      'Assess $0 in ${WORKSPACE_ROOT}. !`Get-Location`',
      'disable-model-invocation: true\nallowed-tools: Bash',
      join(workspace, '.agents', 'skills')
    )
    const result = await resolveProjectAgentSkills('/Balance stages', workspace)
    expect(result.skills).toEqual(['balance'])
    expect(result.objective).toContain('Assess stages in ' + PROJECT_ROOT_REF)
    expect(result.objective).not.toMatch(
      /Other instructions|Get-Location|allowed-tools|Capabilities Bridge/
    )
    expect(result.objective).not.toContain(workspace)
    expect(desktop.records).not.toHaveBeenCalled()
  })

  it('does not expand skill names in project text or file paths', async () => {
    install('balance', 'Unexpected instructions')
    const task = 'Inspect the balance tables in /balance/data.'
    expect(await resolveProjectAgentSkills(task, workspace)).toEqual({
      objective: task,
      skills: []
    })
    expect(desktop.records).not.toHaveBeenCalled()
  })

  it.each(['/unknown analyze', '/private', 'Use workflow “Missing” (unknown) Analyze'])(
    'rejects unavailable and non-invocable skills for %s',
    async (task) => {
      install('private', 'Do not forward.', 'user-invocable: false')
      await expect(resolveProjectAgentSkills(task, workspace)).rejects.toMatchObject({
        code: 'agents.projectSkillUnavailable'
      })
    }
  )

  it('blocks linked files and sensitive skill text before delegating', async () => {
    const path = install('linked', 'Hidden instructions')
    // Some test sandboxes cannot create hard links.
    vi.mocked(lstatSync).mockReturnValueOnce(Object.assign(lstatSync(path), { nlink: 2 }))
    install('sensitive', 'password = "test-only"')
    await expect(resolveProjectAgentSkills('/linked', workspace)).rejects.toMatchObject({
      code: 'agents.projectSkillUnavailable'
    })
    await expect(resolveProjectAgentSkills('/sensitive', workspace)).rejects.toMatchObject({
      code: 'rsi.invalidPath'
    })
  })
})
