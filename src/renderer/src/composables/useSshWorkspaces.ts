import { computed, shallowRef } from 'vue'
import type { SshCatalog, SshRequest, SshResult } from '@shared/sshWorkspace'
import { useStudioI18n } from './useStudioI18n'
import { sshLabels } from '../i18n/locales/ssh'

// Only public descriptors live across dialogs. Never retain form secrets here.
const catalog = shallowRef<SshCatalog>({ hosts: [], directories: [] })
const hosts = computed(() => catalog.value.hosts)
const directories = computed(
  () => new Map(catalog.value.directories.map((dir) => [dir.workspace, dir]))
)
export function useSshWorkspaces() {
  const { locale } = useStudioI18n()
  const labels = computed(() => sshLabels(locale.value))
  async function request(input: SshRequest): Promise<SshResult> {
    try {
      const result = await window.studio.sshWorkspace(input)
      if (result.hosts && result.directories)
        catalog.value = { hosts: result.hosts, directories: result.directories }
      return result
    } catch {
      return { error: labels.value.failed }
    }
  }
  const refresh = () => request({ action: 'catalog' })
  return { labels, hosts, directories, request, refresh }
}
