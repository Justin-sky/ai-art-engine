import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { GamePlayJobSnapshot } from '@shared/gamePlayJob'
import type {
  GameWorkspaceInfo,
  GameWorkspaceKind,
  GameWorkspaceProject
} from '@shared/gameWorkspace'
import { gameContext, gamePreference, gameTargets } from './gameWorkspace'

interface GamePane {
  workspace: string
  sessionId?: string
  request?: { path: string }
  visible: boolean
}

/** The parent is keyed by workspace and session. Never apply a stale scan, build
 * or HTML read after a selection change, even if a file is reselected. */
export function useGameWorkspace(props: Readonly<GamePane>, changed: () => void) {
  const workspace = props.workspace
  const preference = gamePreference(workspace)
  const binding = gamePreference(workspace, props.sessionId)
  const info = shallowRef<GameWorkspaceInfo>()
  const selected = ref(binding.path ?? preference.path)
  const override = ref<GameWorkspaceKind | undefined>(
    binding.path ? binding.engine : preference.engine
  )
  const requested = ref<string>()
  const targets = computed(() => (info.value ? gameTargets(info.value, requested.value) : []))
  const target = computed(() => targets.value.find((p) => p.path === selected.value))
  const kind = computed(() => override.value ?? target.value?.kind ?? info.value?.kind ?? 'folder')
  const context = computed(() =>
    info.value && (target.value || override.value)
      ? { workspace, data: gameContext(target.value, kind.value) }
      : undefined
  )
  const job = shallowRef<GamePlayJobSnapshot>()
  const entry = computed(
    () =>
      (job.value?.status === 'done' && job.value.smoke?.ok && job.value.buildHtmlRelativePath) ||
      target.value?.entry
  )
  const selectedFile = computed(() => (entry.value ? { path: entry.value, workspace } : undefined))
  const html = shallowRef('')
  const loadedAt = ref('')
  const error = ref('')
  const pollError = ref('')
  const working = ref(false)
  const building = computed(() => job.value?.status === 'building')
  const busy = computed(() => working.value || building.value)
  const exported = ref(false)
  let fingerprint: string | undefined
  let generation = 0
  let polling = false
  let runAfterBuild = false
  let disposed = false

  watch([override, selected], () => {
    preference.save(override.value, selected.value)
    if (props.sessionId) binding.save(override.value, selected.value)
  })
  function stop() {
    html.value = ''
    loadedAt.value = ''
    job.value = undefined
    fingerprint = undefined
    runAfterBuild = false
    exported.value = false
    pollError.value = ''
  }
  function select(path?: string) {
    generation++
    working.value = false
    job.value = undefined
    error.value = ''
    stop()
    selected.value = path
    void poll()
  }
  async function perform(action: (id: number) => Promise<void>) {
    const id = ++generation
    working.value = true
    error.value = ''
    pollError.value = ''
    exported.value = false
    try {
      await action(id)
    } catch (e) {
      if (id === generation) error.value = String(e)
    } finally {
      if (id === generation) working.value = false
    }
  }
  async function read(id: number, path: string, force = false) {
    const result = await window.studio.readGameWorkspaceHtml({
      workspace,
      path,
      fingerprint: force ? undefined : fingerprint
    })
    if (generation !== id || path !== entry.value) return
    if (result.html !== undefined) {
      html.value = result.html
      exported.value = false
    }
    loadedAt.value = job.value?.status === 'done' ? job.value.updatedAt : loadedAt.value
    fingerprint = result.fingerprint
  }
  async function updateJob(id: number, snapshot: GamePlayJobSnapshot | null) {
    if (id !== generation) return
    const last = job.value
    job.value = snapshot ?? undefined
    if (!snapshot || snapshot.status === 'building') return
    const play = runAfterBuild
    runAfterBuild = false
    if (snapshot.status === 'done' && snapshot.smoke?.ok && snapshot.buildHtmlRelativePath) {
      if (last?.status === 'building' || play) changed()
      // Preserve the last approved output even if a later build fails.
      if (target.value && target.value.entry !== snapshot.buildHtmlRelativePath && info.value) {
        info.value = {
          ...info.value,
          projects: info.value.projects.map((p) =>
            p.path === selected.value ? { ...p, entry: snapshot.buildHtmlRelativePath } : p
          )
        }
      }
      if (play) await read(id, snapshot.buildHtmlRelativePath, true)
    }
  }
  async function fetchJob(id: number, project?: GameWorkspaceProject) {
    if (project?.buildable)
      await updateJob(
        id,
        await window.studio.gameWorkspaceJob({ workspace, projectRelativeDir: project.path })
      )
  }
  async function scan(id: number, path?: string, created?: GameWorkspaceProject) {
    const result = await window.studio.inspectGameWorkspace(workspace)
    if (id !== generation) return
    const previous = target.value?.entry
    if (created && !result.projects.some((p) => p.path === created.path))
      result.projects.unshift(created)
    info.value = result
    requested.value = path ?? requested.value
    const next =
      (path ? targets.value.find((p) => p.entry === path) : undefined) ??
      created ??
      target.value ??
      targets.value.find(
        (p) => p.path === selected.value?.replace(/^Cache\/GamePlayJobs\//, 'Games/')
      ) ??
      targets.value[0]
    if (selected.value !== next?.path || previous !== next?.entry || path) {
      stop()
      job.value = undefined
      selected.value = next?.path
    }
    await fetchJob(id, next)
    if (id === generation && path && entry.value === path) await read(id, path, true)
  }
  const refresh = (path?: string) => perform((id) => scan(id, path))
  function built(path: string) {
    // The selected build is already tracked by the job poll. Discover new
    // Agent projects without taking over a different game or running a file.
    if (
      info.value?.isStudio &&
      !busy.value &&
      !targets.value.some((p) => p.entry === path || p.path + '/dist/single.html' === path)
    )
      void refresh()
  }
  const create = (mode: '2d' | '3d', title: string) =>
    perform(async (id) => {
      const { projectRelativeDir: path } = await window.studio.createGameWorkspace({
        workspace,
        mode,
        title
      })
      if (id !== generation) return
      changed()
      await scan(id, undefined, { path, kind: 'studio', title, buildable: true })
    })
  const build = () =>
    perform(async (id) => {
      const project = target.value
      if (!project?.buildable || building.value) return
      const result = await window.studio.buildGameWorkspace({
        workspace,
        projectRelativeDir: project.path,
        sessionId: props.sessionId
      })
      if (id !== generation) return
      runAfterBuild = true
      await updateJob(id, result)
    })
  const run = () =>
    perform(async (id) => {
      if (entry.value) await read(id, entry.value, true)
    })
  const save = () =>
    perform(async (id) => {
      if (!entry.value) return
      const done = await window.studio.exportGameWorkspaceHtml({ workspace, path: entry.value })
      if (id === generation) exported.value = done
    })
  async function poll() {
    if (disposed || polling || working.value || !props.visible || !target.value) return
    const id = generation
    polling = true
    try {
      await fetchJob(id, target.value)
      if (generation === id && !building.value && html.value && entry.value && props.visible) {
        await read(id, entry.value)
      }
      if (id === generation) pollError.value = ''
    } catch (e) {
      if (generation === id) pollError.value = String(e)
    } finally {
      polling = false
    }
  }
  watch(
    () => props.request,
    (request) => void refresh(request?.path),
    { immediate: true }
  )
  watch(
    () => props.visible,
    (visible, _, cleanup) => {
      if (!visible) return
      void poll()
      const timer = setInterval(poll, 1750)
      cleanup(() => clearInterval(timer))
    },
    { immediate: true }
  )
  onScopeDispose(() => {
    disposed = true
    generation++
    stop()
  })
  return {
    info,
    selected,
    override,
    targets,
    target,
    kind,
    context,
    job,
    entry,
    selectedFile,
    html,
    loadedAt,
    error: computed(() => error.value || pollError.value),
    building,
    busy,
    stop,
    exported,
    select,
    refresh,
    built,
    create,
    build,
    run,
    save
  }
}
