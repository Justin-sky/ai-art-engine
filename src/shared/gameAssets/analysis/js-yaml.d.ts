declare module 'js-yaml' {
  export const JSON_SCHEMA: unknown
  export function loadAll(
    text: string,
    callback: (document: unknown) => void,
    options: { schema: unknown; maxAliasCount: number }
  ): void
}
