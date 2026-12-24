import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import {
  activeDraft,
  gameContextForAgent,
  type GameBase,
  type GameDeskResult,
  type GameDeskInput
} from '@shared/gameAgent'
import type { GameFeedback, GameRecording } from '@shared/gameRuntime'
import { useGameStudioText } from '../../i18n/locales/gameStudio'

export function useGameAgent(
  base: GameBase,
  managed: boolean,
  visible: () => boolean,
  emitDraft: (text: string) => void,
  accepted: () => Promise<void>
) {
  const t = useGameStudioText()
  const status = shallowRef<GameDeskResult>()
  const preview = shallowRef<GameDeskResult>()
  const current = computed(() => status.value?.candidate)
  const draft = computed(() => activeDraft(current.value))
  const busy = ref(false)
  const working = computed(() => status.value?.working === true || busy.value)
  const error = ref('')
  const recording = ref(false)
  const tape = shallowRef<GameRecording>()
  const attached = shallowRef<{ id: string; title: string; image?: string }>()
  const show = ref(false)
  const memory = ref('')
  const revision = ref('')
  const editing = ref(false)
  const askDrop = ref(false)
  const ready = computed(
    () =>
      !!status.value?.canAccept &&
      preview.value?.candidate?.revision === current.value?.revision &&
      !!preview.value?.html
  )
  const role = computed(() => {
    if (status.value?.working) return 'agentRunning'
    switch (current.value?.status) {
      case 'verifying':
        return 'agentChecking'
      case 'draft':
        return 'agentDraft'
      case 'failed':
        return 'agentFail'
      case 'passed':
        return status.value?.canAccept ? 'agentPass' : 'agentReview'
      case 'accepted':
        return 'agentAccepted'
      case 'discarded':
        return 'agentDeclined'
      default:
        return 'agentIdle'
    }
  })
  const context = computed(() =>
    managed
      ? {
          ...(attached.value ? { feedbackId: attached.value.id } : {}),
          ...(draft.value ? { candidateId: current.value?.id } : {}),
          ...(status.value ? { memory: gameContextForAgent(status.value.memory) } : {})
        }
      : undefined
  )
  let seq = 0
  let disposed = false
  let polling = false
  function update(result: GameDeskResult) {
    const previous = current.value
    status.value = result
    if (previous?.revision !== result.candidate?.revision || !draft.value) {
      preview.value = undefined
      show.value = false
      askDrop.value = false
    }
    if (!editing.value) {
      revision.value = result.memory.revision
      memory.value = result.memory.decisions
    }
  }
  function fail(e: unknown) {
    const text = String(e)
    error.value = text.includes('GAME_PLAN_CONFLICT')
      ? t('conflict')
      : text.includes('GAME_AGENT_BUSY')
        ? t('agentBusy')
        : /GAME_CANDIDATE_(BASE_CHANGED|REVISION)/.test(text)
          ? t('agentLocked')
          : text
  }
  async function fetchPreview(c: NonNullable<GameDeskResult['candidate']>, id: number) {
    const data = await window.studio.gameAgentDesk({
      ...base,
      action: 'preview',
      candidateId: c.id,
      revision: c.revision
    })
    if (id !== seq || disposed || data.candidate?.revision !== current.value?.revision) return
    preview.value = data
  }
  async function poll() {
    if (!managed || !window.studio.gameAgentDesk || disposed || busy.value || polling || !visible())
      return
    polling = true
    const id = ++seq
    try {
      const data = await window.studio.gameAgentDesk({ ...base, action: 'status' })
      if (disposed || seq !== id) return
      const wasRunning = status.value?.working
      update(data)
      const c = data.candidate
      if (c && draft.value && !data.working && c.status !== 'verifying' && !preview.value) {
        await fetchPreview(c, id)
        if (wasRunning && ready.value) show.value = true
      }
    } catch (e) {
      if (!disposed && seq === id) fail(e)
    } finally {
      polling = false
    }
  }
  async function execute(input: GameDeskInput, then?: (r: GameDeskResult) => void | Promise<void>) {
    if (busy.value || disposed) return
    busy.value = true
    error.value = ''
    seq++
    try {
      const result = await window.studio.gameAgentDesk(input)
      if (disposed) return
      update(result)
      if (result.assetError) error.value = t('agentAssetError') + ' ' + result.assetError
      await then?.(result)
    } catch (e) {
      fail(e)
    } finally {
      busy.value = false
    }
  }
  function decide(action: 'accept' | 'discard') {
    const c = current.value
    if (!c || working.value || !draft.value || (action === 'accept' && !ready.value)) return
    if (action === 'discard' && !askDrop.value) {
      askDrop.value = true
      return
    }
    return execute({ ...base, action, revision: c.revision, candidateId: c.id }, async () => {
      attached.value = undefined
      tape.value = undefined
      show.value = false
      if (action === 'accept') await accepted()
    })
  }
  function pin() {
    return execute(
      { ...base, action: 'remember', text: memory.value, revision: revision.value },
      (r) => {
        revision.value = r.memory.revision
        editing.value = false
      }
    )
  }
  function feedback(value: GameFeedback) {
    if (!managed) {
      emitDraft(
        t('agentFeedback') +
          ' ' +
          JSON.stringify({
            selected: value.selected,
            point: value.point,
            state: value.state,
            logs: value.logs
          })
      )
      return
    }
    return execute(
      { ...base, action: 'feedback', feedback: JSON.parse(JSON.stringify(value)) },
      (result) => {
        if (!result.feedbackId) return
        const title = value.object?.id || value.selected || value.title
        attached.value = { id: result.feedbackId, title, image: value.image }
        emitDraft(t('agentFeedback') + ' ' + title + '　')
      }
    )
  }
  function consume(id?: string) {
    if (id && attached.value?.id === id) attached.value = undefined
  }
  watch(
    visible,
    (on, _, cleanup) => {
      if (!managed || !on) return
      void poll()
      const timer = setInterval(poll, 1800)
      cleanup(() => clearInterval(timer))
    },
    { immediate: true }
  )
  onBeforeUnmount(() => {
    disposed = true
    seq++
  })
  return {
    current,
    status,
    preview,
    draft,
    busy,
    working,
    error,
    recording,
    tape,
    attached,
    show,
    memory,
    editing,
    askDrop,
    ready,
    role,
    context,
    poll,
    decide,
    pin,
    feedback,
    consume
  }
}
