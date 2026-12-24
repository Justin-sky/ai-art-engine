import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import {
  currentMilestone,
  gameBrief,
  productionStages,
  rolesByStage,
  validGamePlan,
  type GamePlan,
  type GameEvidence
} from '@shared/gameStudio'
import type { GameWorkspaceProject } from '@shared/gameWorkspace'
import type { GamePlayJobSnapshot } from '@shared/gamePlayJob'
import type { GameVersion, GameVersionChange, GameVersionInput } from '@shared/gameVersions'
import { defaultScenario } from './gameTrial'
import { useGameStudioText } from '../../i18n/locales/gameStudio'

type Translate = (s: string) => string
export function initialGamePlan(t: Translate, brief = ''): GamePlan {
  return {
    schema: 1,
    genre: '',
    brief,
    platform: 'Web',
    goal: '',
    controls: '',
    scenario: defaultScenario,
    resources: [],
    reviews: [],
    stages: productionStages.map((stage) => ({
      stage,
      role: rolesByStage[stage],
      done: false,
      goal: t(stage + 'Goal'),
      acceptance: t(stage + 'Check')
    }))
  }
}

export function designDocument(p: GamePlan, title: string, t: Translate) {
  const rows = [
    '# ' + title,
    '',
    p.brief,
    '',
    ...(['genre', 'platform', 'controls', 'goal'] as const).map(
      (key) => '- **' + t(key) + '**　' + (p[key] || '—')
    ),
    '',
    '## ' + t('milestones')
  ]
  for (const s of p.stages)
    rows.push(
      '',
      '- [' + (s.done ? 'x' : ' ') + '] **' + t(s.stage) + ' · ' + t(s.role) + '**　' + s.goal,
      '  - ' + t('acceptance') + '　' + s.acceptance
    )
  rows.push(
    '',
    '## ' + t('linked'),
    '',
    ...p.resources.map(
      (a) => '- ' + a.name + '　' + a.path + (a.objectId ? ' → ' + a.objectId : '')
    ),
    '',
    '## ' + t('scenario'),
    '',
    '```json',
    p.scenario,
    '```',
    '',
    '## ' + t('history'),
    ...p.reviews.map((r) => '- ' + r.at + ' · ' + r.build + ' · ' + t(r.status) + '　' + r.summary)
  )
  return rows.join('\n')
}

export function useGameProduction(
  props: Readonly<{
    workspace: string
    project: GameWorkspaceProject
    job?: GamePlayJobSnapshot
    brief?: string
  }>
) {
  const t = useGameStudioText()
  // This component is keyed by project. Never pick up a different target during an await.
  const base = { workspace: props.workspace, projectRelativeDir: props.project.path }
  const managed = props.project.buildable
  const localKey = 'studio.game.production.v1:' + JSON.stringify(base)
  const plan = ref<GamePlan>(initialGamePlan(t, props.brief))
  const milestone = computed(() => currentMilestone(plan.value))
  const versions = shallowRef<GameVersion[]>([])
  const liveId = ref('')
  const revision = ref('')
  const selectedVersion = ref('')
  const changes = shallowRef<GameVersionChange[]>()
  const confirm = ref('')
  const error = ref('')
  const status = ref('')
  const pending = ref(false)
  const ready = ref(false)
  const dirty = ref(false)
  const context = computed(() => ({
    ...gameBrief(plan.value, milestone.value),
    build: liveId.value || props.job?.updatedAt
  }))
  let disposed = false
  let versionRequest = 0
  let saveChain = Promise.resolve()
  let edit = 0
  function problem(e: unknown) {
    const msg = String(e)
    error.value = msg.includes('GAME_PLAN_CONFLICT')
      ? t('conflict')
      : msg.includes('GAME_PLAN_INVALID')
        ? t('bad')
        : msg
  }
  async function version(
    action: GameVersionInput['action'],
    versionId?: string,
    label?: string,
    compareTo?: string
  ) {
    if (!managed) return
    const seq = ++versionRequest
    const data = await window.studio.manageGameVersions({
      ...base,
      action,
      versionId,
      label,
      compareTo
    })
    if (disposed || seq !== versionRequest) return
    versions.value = data.versions
    liveId.value = data.currentId ?? ''
    if (action === 'diff') changes.value = data.changes
    if (action === 'export' && data.exported) status.value = t('savedTo')
    return data
  }
  async function run(action: () => Promise<void>) {
    if (pending.value) return
    error.value = status.value = ''
    pending.value = true
    try {
      await action()
    } catch (e) {
      problem(e)
    } finally {
      pending.value = false
    }
  }
  async function read() {
    ready.value = false
    let doc: GamePlan | undefined
    if (managed) {
      const data = await window.studio.gameStudio({ ...base, action: 'open' })
      doc = data.plan
      revision.value = data.revision
      await version('list')
    } else {
      const raw = localStorage.getItem(localKey)
      if (raw !== null) doc = JSON.parse(raw)
    }
    if (doc && !validGamePlan(doc)) throw new Error('GAME_PLAN_INVALID')
    if (disposed) return
    plan.value = doc ?? initialGamePlan(t, props.brief)
    if (!doc && !managed) plan.value.platform = props.project.kind
    ready.value = true
    dirty.value = false
    if (!doc && props.brief) await commit()
  }
  function commit() {
    if (!ready.value) return Promise.resolve()
    const ticket = edit
    const data = JSON.stringify(plan.value)
    const send = async () => {
      if (!validGamePlan(JSON.parse(data))) throw new Error('GAME_PLAN_INVALID')
      if (managed) {
        const result = await window.studio.gameStudio({
          ...base,
          action: 'save',
          revision: revision.value,
          plan: JSON.parse(data)
        })
        revision.value = result.revision
      } else localStorage.setItem(localKey, data)
      if (edit === ticket) {
        dirty.value = false
        status.value = t('saved')
      }
    }
    const step = saveChain.then(send)
    saveChain = step.catch(problem)
    return step
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(
    plan,
    () => {
      if (!ready.value) return
      edit++
      dirty.value = true
      status.value = ''
      clearTimeout(timer)
      timer = setTimeout(() => void commit().catch(problem), 550)
    },
    { deep: true, flush: 'sync' }
  )
  async function flush() {
    clearTimeout(timer)
    await saveChain
    if (dirty.value) await commit()
  }
  onBeforeUnmount(() => {
    disposed = true
    clearTimeout(timer)
    if (dirty.value) void flush().catch(problem)
  })
  function evidence(item: GameEvidence) {
    if (!ready.value) return
    // Retain a short visual timeline without filling the plan with image data.
    const list = [item, ...plan.value.reviews].slice(0, 32)
    for (const old of list.slice(6)) delete old.image
    plan.value.reviews = list
  }
  function refresh() {
    clearTimeout(timer)
    return run(async () => {
      await saveChain
      await read()
    })
  }
  const initialized = refresh()
  watch(
    () => props.brief,
    (value) => {
      if (ready.value && value && !revision.value && !plan.value.brief) plan.value.brief = value
    }
  )
  watch(
    () => props.job?.updatedAt,
    () => {
      if (managed && ready.value && props.job?.status !== 'building')
        void version('list').catch(problem)
    }
  )
  return {
    base,
    managed,
    initialized,
    plan,
    milestone,
    versions,
    selectedVersion,
    changes,
    confirm,
    error,
    status,
    pending,
    ready,
    dirty,
    context,
    liveId,
    version,
    run,
    flush,
    evidence,
    refresh,
    read,
    problem
  }
}
