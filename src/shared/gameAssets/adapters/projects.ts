import type { DataBlock } from '../analysis/datasets'
import { ensure } from '../simulation/numeric'
import { projectPack } from '../intl/adapter'

/** Only trusted, bundled adapters may register code. An imported repository
 * supplies ordinary model data and cannot select a module to execute. */
export interface ProjectPack<K extends string, D> {
  readonly key: K
  readonly validate: (value: D, datasets?: DataBlock[]) => void
}
export function createPackRegistry<const P extends readonly ProjectPack<string, never>[]>(
  ...packs: P
) {
  type Fields = { [A in P[number] as A['key']]?: Parameters<A['validate']>[0] }
  const keys = new Set<string>()
  for (const { key } of packs) {
    ensure(
      /^[a-z][a-z0-9_-]{0,47}$/.test(key) &&
        ![
          'constructor',
          'prototype',
          'schema',
          'modelFiles',
          'opponentBindings',
          'worldKind',
          'build',
          'world',
          'profile',
          'numerical',
          'inventory',
          'levels',
          'economy',
          'seed',
          'lang',
          'scope',
          'links',
          'datasets',
          'bindings',
          'sweep',
          'extensions'
        ].includes(key) &&
        !keys.has(key),
      'Invalid or duplicate project pack · ' + key
    )
    keys.add(key)
  }
  function active(project: Fields) {
    return packs.filter(
      ({ key }) => Object.hasOwn(project, key) && project[key as keyof Fields] !== undefined
    )
  }
  return {
    keys: Object.freeze([...keys]),
    validate(project: Fields & { datasets?: DataBlock[] }) {
      for (const adapter of active(project)) {
        adapter.validate(project[adapter.key as keyof Fields] as never, project.datasets)
      }
    },
    enabled(project: Fields, key: keyof Fields) {
      return keys.has(String(key)) && Object.hasOwn(project, key) && project[key] !== undefined
    },
    /** Worker payloads are separate from saved projects. Avoid serializing giant
     * specialized models for generic metric previews and tuning requests. */
    preview<T extends Fields & { inventory?: unknown; datasets?: unknown; levels?: unknown }>(
      project: T
    ): T {
      const next = { ...project }
      for (const key of keys) Reflect.deleteProperty(next, key)
      delete next.inventory
      delete next.datasets
      delete next.levels
      return next
    }
  }
}

export const projectPacks = createPackRegistry(projectPack)
export type ProjectExtensions = Parameters<typeof projectPacks.enabled>[0]
