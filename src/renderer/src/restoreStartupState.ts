import type { Router } from 'vue-router'
import { resolveProjectChatScope, restoreChatProject } from './composables/useChatHistory'
import { useProjectStore } from './stores/project'

/** Restore before mounting any panels, including after a reload on the Studio route. */
export async function restoreStartupState(router: Router): Promise<void> {
  const initial = router.currentRoute.value.name
  if (initial !== 'home' && initial !== 'studio') return

  const project = useProjectStore()
  try {
    const saved = await window.studio.restoreLastProject()
    if (saved) {
      // The regular open path also resolves the last canvas and queues it for Dockview.
      project.loadFromResult(saved)
      await project.recoverAutosaves().catch((error) => {
        console.warn('Could not clean up legacy autosaves', error)
      })
    }
  } catch (error) {
    console.warn('Could not restore the last workspace', error)
    if (project.isOpen) {
      project.reset()
      await window.studio.closeProject().catch(() => {})
    }
  }

  await restoreChatProject(resolveProjectChatScope(project.config?.id, project.rootPath))
  const name = project.isOpen ? 'studio' : 'home'
  if (name !== initial) await router.replace({ name })
}
