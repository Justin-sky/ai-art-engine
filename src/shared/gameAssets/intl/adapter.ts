import type { ProjectPack } from '../adapters/projects'
import { checkIntl, type IntlData } from './model'
import { restoreIntlSurprises } from './draft'

/** Compatibility with existing analysis@1 files, including pre-surprise snapshots. */
export const projectPack: ProjectPack<'intl', IntlData> = {
  key: 'intl',
  validate(value, datasets) {
    if (value?.rules && datasets) restoreIntlSurprises(value.rules, datasets)
    checkIntl(value)
  }
}
