/** Build a self-contained offline analysis. No copied data goes into the public playground. */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'
import vue from '@vitejs/plugin-vue'

const showBattle = ['--draft-battle', '--stage-simulation'].includes(process.argv[4])
const showDraft = process.argv[4] === '--draft' || showBattle
const showLevels = process.argv[4] === '--levels' || showDraft
const selectedStage = showLevels && process.argv[5] === '--stage' ? process.argv[6] : undefined
const reportFile =
  selectedStage && showBattle && process.argv[7] === '--report' ? process.argv[8] : undefined
if (process.argv.length !== (reportFile ? 9 : selectedStage ? 7 : showLevels ? 5 : 4))
  throw Error(
    'Usage: node scripts/standalone-analysis.mjs INPUT.analysis.json OUTPUT.html [--levels|--draft|--draft-battle|--stage-simulation [--stage ID [--report REPORT.json]]]'
  )
const data = readFileSync(process.argv[2], 'utf8')
const project = JSON.parse(data)
if (project.schema !== 'analysis@1') throw Error('Expected analysis@1')
let selectedIndex = -1
if (selectedStage !== undefined) {
  const rows = project.levels?.levels ?? []
  if (rows.filter((l) => l.id === selectedStage).length !== 1)
    throw Error('Expected a unique saved stage ID')
  selectedIndex = rows.findIndex((l) => l.id === selectedStage)
}
let stageDefaults
if (reportFile) {
  const report = JSON.parse(readFileSync(reportFile, 'utf8'))
  const { tag, target, refresh } = report.run ?? {}
  const { samples, stage, seed } = report
  if (
    stage !== selectedStage ||
    seed !== project.seed ||
    !Number.isSafeInteger(samples) ||
    samples < 1 ||
    samples > 4096 ||
    [tag, target].some((v) => v !== undefined && typeof v !== 'string') ||
    (refresh !== undefined && !['never', 'target', 'tag'].includes(refresh))
  )
    throw Error('Incompatible stage report')
  stageDefaults = { stage, samples, tag, target, refresh }
}
const entry = '\0local-project.js'
const modules = await build({
  configFile: false,
  publicDir: false,
  base: './',
  resolve: {
    alias: { '@renderer': resolve('src/renderer/src'), '@shared': resolve('src/shared') }
  },
  plugins: [
    {
      name: 'local-project',
      enforce: 'pre',
      resolveId(id) {
        if (id === 'local-project') return entry
      },
      load(id) {
        if (id === entry)
          return [
            "import {createApp,markRaw} from 'vue'",
            "import '@renderer/styles/main.css'",
            "import Studio from '@renderer/components/dive/machinations/analysis/AnalysisStudio.vue'",
            "import {parseProject} from '@shared/gameAssets/analysis/project'",
            "import {playgroundI18n} from '/src/playground/i18n.ts'",
            "const input=document.getElementById('payload')",
            'const project=markRaw(parseProject(input.textContent))',
            'input.remove()',
            "playgroundI18n.global.locale.value=project.lang==='zh'?'zh-CN':'en-US'",
            "document.title=project.profile.title+' · '+(project.lang==='zh'?'游戏分析':'Game analysis')",
            'createApp(Studio,{initialProject:project,initialLevels:' +
              showLevels +
              ',initialDraft:' +
              showDraft +
              ',initialBattle:' +
              showBattle +
              ',initialLevelIndex:' +
              selectedIndex +
              ',initialStage:' +
              JSON.stringify(stageDefaults) +
              "}).use(playgroundI18n).mount('#app')"
          ].join('\n')
      },
      transform(code, id) {
        if (id.includes('/machinations/') && code.includes('new Worker(new URL(')) {
          const imports = new Set()
          const replaced = code.replace(
            /new Worker\(new URL\('\.\/(\w+)\.worker\.ts', import\.meta\.url\), \{ type: 'module' \}\)/g,
            (_, name) => {
              imports.add('import Inline' + name + ' from "./' + name + '.worker?worker&inline"')
              return 'new Inline' + name + '()'
            }
          )
          const prefix = [...imports].join('\n') + '\n'
          return id.endsWith('.vue')
            ? replaced.replace('<script setup lang="ts">', (s) => s + '\n' + prefix)
            : prefix + replaced
        }
        if (id.includes('/machinations/') && code.includes('.worker?worker'))
          return code
            .replaceAll('.worker?worker\x27', '.worker?worker&inline\x27')
            .replaceAll('.worker?worker"', '.worker?worker&inline"')
      }
    },
    vue()
  ],
  worker: { format: 'iife' },
  build: {
    target: 'es2022',
    write: false,
    cssCodeSplit: false,
    assetsInlineLimit: 2000000,
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      input: 'local-project',
      output: { format: 'iife', inlineDynamicImports: true }
    }
  }
})
const js = modules.output.find((x) => x.type === 'chunk').code
const css = modules.output
  .filter((x) => x.fileName.endsWith('.css'))
  .map((x) => x.source)
  .join('\n')
if (modules.output.some((x) => x.fileName.includes('.worker-')))
  throw Error('Non-inline worker in build')
const html =
  '<!doctype html><html lang="zh-CN" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; script-src \'unsafe-inline\' blob:; worker-src blob: data:; style-src \'unsafe-inline\'; font-src data:; connect-src \'none\'"><title>Game analysis</title><style>' +
  css +
  ' html,body,#app{margin:0;width:100%;height:100%;overflow:hidden}#app{background:var(--bg);color:var(--text)}</style></head><body><main id="app"></main><script type="application/json" id="payload">' +
  data.replaceAll('<', '\\u003c') +
  '</script><script>' +
  js.replace(/<\/script/gi, '<\\/script') +
  '</script></body></html>'
writeFileSync(process.argv[3], html, { flag: 'wx' })
console.log('Saved offline HTML · ' + Buffer.byteLength(html) + ' bytes')
