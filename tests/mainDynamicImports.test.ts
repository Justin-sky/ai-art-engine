import { resolve } from 'node:path'
import { build, type Metafile } from 'esbuild'
import { expect, it } from 'vitest'

/** Follow only eager chunks. A static import in a separate lazy branch is legitimate. */
function eagerModules(outputs: Metafile['outputs'], entry: string): Set<string> {
  const modules = new Set<string>()
  const chunks = new Set([entry])
  for (const file of chunks) {
    const chunk = outputs[file]!
    for (const edge of chunk.imports) {
      if (!edge.external && edge.kind === 'import-statement') chunks.add(edge.path)
    }
    for (const [id, source] of Object.entries(chunk.inputs)) {
      // Pure re-export barrels may have no runtime code in this chunk.
      if (source.bytesInOutput > 0) modules.add(id)
    }
  }
  return modules
}

it('keeps main-process dynamic imports out of the importing entry’s eager modules', async () => {
  const { metafile } = await build({
    entryPoints: ['src/main/index.ts', 'src/main/yolo/yoloWorker.ts'],
    alias: { '@shared': resolve('src/shared') },
    platform: 'node',
    packages: 'external',
    external: ['*?asset'],
    bundle: true,
    format: 'esm',
    splitting: true,
    metafile: true,
    write: false,
    outdir: 'out/main'
  })

  const { inputs, outputs } = metafile
  const conflicts = []
  for (const [file, chunk] of Object.entries(outputs)) {
    if (!chunk.entryPoint) continue
    const eager = eagerModules(outputs, file)
    for (const importer of eager) {
      for (const edge of inputs[importer]!.imports) {
        if (edge.kind !== 'dynamic-import' || edge.external || !eager.has(edge.path)) continue
        const staticImporters = Object.keys(inputs).filter((id) =>
          inputs[id]!.imports.some(
            (item) => item.kind === 'import-statement' && item.path === edge.path
          )
        )
        if (staticImporters.length) {
          conflicts.push({ target: edge.path, dynamicImporter: importer, staticImporters })
        }
      }
    }
  }
  expect(conflicts, 'Dynamic imports of statically bundled modules').toEqual([])
})
