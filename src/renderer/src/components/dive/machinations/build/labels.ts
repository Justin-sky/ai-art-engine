import { useI18n } from 'vue-i18n'
import { buildLabels } from '../../../../i18n/locales/build'
export function useBuildText() {
  const { locale } = useI18n()
  return (id: string) => buildLabels[id]?.[locale.value.startsWith('zh') ? 0 : 1] ?? id
}
