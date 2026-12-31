<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { DraftBlock, DraftStep } from '@shared/gameAssets/draft/kernel'
import type { DraftCard, DraftConfig } from '@shared/gameAssets/draft/types'
import { draftText, effectText, pct, type DraftText } from '@renderer/i18n/locales/draft'
import { draftPresentation } from './adapters/draft'
import { playAdapter } from '@shared/gameAssets/adapters/play'
import { levelText } from '@renderer/i18n/locales/levels'

const props = defineProps<{ draft: DraftConfig; step: DraftStep; lang: Lang }>()
const style = computed(() => draftPresentation(props.draft.mode))
const t = (key: DraftText) => draftText(key, props.lang)
const words = {
  sort: ['排序', 'Sort by'], // cjk-ok
  blocked: ['已过滤', 'Filtered out'], // cjk-ok
  fallback: [
    '本组可抽权重总和为零，按等概率抽取。', // cjk-ok
    'All eligible weights are zero. The draw is uniform.'
  ],
  prerequisite: ['前置卡', 'Required cards'], // cjk-ok
  family: ['类型', 'Kind'], // cjk-ok
  needs: ['任一前置类型', 'Any required kind'], // cjk-ok
  grant: ['所需解锁条件', 'Required grant'], // cjk-ok
  max: ['持有上限', 'Copy limit'] // cjk-ok
} as const
const label = (k: keyof typeof words) => words[k][props.lang === 'zh' ? 0 : 1]
const reason = (k: DraftBlock) => t(k === 'weight' ? 'zero' : k)
const percent = (v: number) => (v > 0 && v < 0.0001 ? '<0.01%' : pct(v))
const query = ref('')
const status = ref<'all' | 'blocked' | 'active' | 'offered' | DraftBlock>('all')
const sort = ref<'first' | 'weight' | 'rank' | 'id'>('first')
const page = ref(0)
const size = 15

// Search, pagination and sorting never alter the denominator of the first draw.
const pool = computed(() => {
  const { draft, step } = props
  const cards = new Map(draft.cards.map((c) => [c.id, c]))
  const blocks = new Map(step.filtered.map((r) => [r.id, r.reason]))
  const entries = draft.groups[step.group] ?? []
  const total = entries.reduce((sum, [id, w]) => sum + (blocks.has(id) ? 0 : w), 0)
  const uniform = total === 0 && step.eligible > 0 && playAdapter(draft.mode)?.rules?.allowZero
  const reasons = new Map<DraftBlock, number>()
  const rows = entries.map(([id, weight]) => {
    const card = cards.get(id)!
    const block = blocks.get(id)
    if (block) reasons.set(block, (reasons.get(block) ?? 0) + 1)
    const first = block ? 0 : uniform ? 1 / step.eligible : total > 0 ? weight / total : 0
    const offered = step.offer.includes(id)
    const effects = effectText(card.effects, props.lang, style.value)
    const text = [id, card.name, card.kind, card.slot, ...(card.tags ?? []), effects]
      .join(' ')
      .toLowerCase()
    return { id, card, weight, rank: card.rank ?? 0, first, block, offered, effects, text }
  })
  return { rows, uniform, reasons }
})
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  const key = sort.value
  return pool.value.rows
    .filter((r) => {
      if (q && !r.text.includes(q)) return false
      switch (status.value) {
        case 'all':
          return true
        case 'active':
          return !r.block
        case 'blocked':
          return !!r.block
        case 'offered':
          return r.offered
        default:
          return r.block === status.value
      }
    })
    .sort((a, b) =>
      key === 'id' ? a.id.localeCompare(b.id, props.lang, { numeric: true }) : b[key] - a[key]
    )
})
const pages = computed(() => Math.ceil(filtered.value.length / size))
const visible = computed(() => filtered.value.slice(page.value * size, (page.value + 1) * size))
watch([query, status, sort, () => props.step], () => {
  page.value = 0
})
watch(
  () => props.step,
  () => {
    if (
      !['all', 'blocked', 'active', 'offered'].includes(status.value) &&
      !pool.value.reasons.has(status.value as DraftBlock)
    )
      status.value = 'all'
  }
)
function conditions(card: DraftCard) {
  const list: string[] = []
  const add = (key: string, values?: string[]) => {
    if (values?.length && !values.includes('-1')) list.push(key + ' ' + values.join(', '))
  }
  add(style.value.character?.(props.lang) ?? t('fighter'), card.fighters)
  add(t('equipment'), card.equipment)
  add(label('prerequisite'), card.requires)
  add(label('needs'), card.anyKinds)
  add(t('excludes'), card.excludes)
  if (card.locked) add(style.value.requires?.(props.lang) ?? label('grant'), card.need)
  add(t('unlock'), card.unlock)
  list.push(label('max') + ' ' + (card.limit ?? 1))
  return list.join(' · ')
}
</script>
<template>
  <section class="ga-box pool" data-draft-pool>
    <div class="ga-row">
      <h3>{{ t('pool') }} · {{ t('group') }} {{ step.group }}</h3>
      <span class="ga-fill" />
      <span class="ga-tag">{{ t('active') }} {{ step.eligible }} / {{ pool.rows.length }}</span>
      <span>{{ label('blocked') }} {{ step.filtered.length }}</span>
    </div>
    <div class="ga-row tools">
      <input
        v-model="query"
        data-draft-search
        type="search"
        :aria-label="t('find')"
        :placeholder="t('find')"
      />
      <select v-model="status" data-draft-filter :aria-label="t('filter')">
        <option value="all">{{ t('all') }}</option>
        <option value="active">{{ t('active') }}</option>
        <option value="offered">{{ t('offered') }}</option>
        <option value="blocked">{{ label('blocked') }}</option>
        <option v-for="[k, n] in pool.reasons" :key="k" :value="k">
          {{ reason(k) }} · {{ n }}
        </option>
      </select>
      <select v-model="sort" data-draft-sort :aria-label="label('sort')">
        <option v-for="k in ['first', 'weight', 'rank', 'id'] as const" :key="k" :value="k">
          {{ k === 'id' ? 'ID' : t(k) }} {{ k === 'id' ? '↑' : '↓' }}
        </option>
      </select>
    </div>
    <small>{{ pool.uniform ? label('fallback') : t('probNote') }}</small>
    <div v-if="filtered.length" class="grid">
      <div class="entry headings">
        <span>{{ t('id') }}</span>
        <span>{{ t('status') }}</span>
        <span>{{ t('first') }}</span>
        <span>{{ t('weight') }} / {{ t('rank') }}</span>
        <span>{{ t('preview') }} · {{ t('why') }}</span>
      </div>
      <div
        v-for="r in visible"
        :key="r.id"
        class="entry"
        :class="{ shown: r.offered }"
        :data-draft-card="r.id"
      >
        <div>
          <b>{{ r.card.name || r.id }}</b>
          <small v-if="r.card.name && !r.card.name.endsWith(r.id)">ID {{ r.id }}</small>
          <small v-if="r.card.kind || r.card.slot || r.card.level != null">
            {{
              [
                r.card.slot && style.label(r.card.slot, lang),
                r.card.kind ? label('family') + ' ' + r.card.kind : '',
                r.card.level != null ? t('level') + ' ' + r.card.level : ''
              ]
                .filter(Boolean)
                .join(' · ')
            }}
          </small>
          <small v-if="!style.details && r.card.tags?.length">{{ r.card.tags.join(' · ') }}</small>
        </div>
        <span :class="r.block ? 'muted' : 'linked'">{{
          r.block ? reason(r.block) : t(r.offered ? 'offered' : 'active')
        }}</span>
        <div class="chance">
          <span class="mobile">{{ t('first') }} </span>{{ percent(r.first) }}
          <div class="track"><i :style="{ width: 100 * r.first + '%' }" /></div>
        </div>
        <div>
          <span class="mobile">{{ t('weight') }} / {{ t('rank') }} </span>{{ r.weight }} /
          {{ r.rank }}
        </div>
        <div class="details">
          <span>{{ r.effects || t('none') }}</span>
          <small v-if="r.card.partial" class="warning">{{ t('partial') }}</small>
          <small>{{ conditions(r.card) }}</small>
        </div>
      </div>
    </div>
    <p v-else>{{ levelText('none', lang) }}</p>
    <div v-if="pages" class="ga-row">
      <small
        >{{ page * size + 1 }}–{{ page * size + visible.length }} / {{ filtered.length }}</small
      >
      <span class="ga-fill" />
      <button :disabled="page === 0" @click="page--">{{ levelText('prev', lang) }}</button>
      <span>{{ page + 1 }} / {{ pages }}</span>
      <button :disabled="page + 1 >= pages" @click="page++">{{ levelText('next', lang) }}</button>
    </div>
  </section>
</template>
<style scoped>
.pool {
  container-type: inline-size;
  min-width: 0;
  overflow-wrap: anywhere;
}
.tools input {
  flex: 2 1 180px;
}
.tools select {
  flex: 1 1 124px;
}
.grid {
  max-height: min(56vh, 600px);
  overflow: auto;
}
.entry {
  display: grid;
  grid-template-columns: 1.6fr 1fr 1fr 1fr 2.1fr;
  gap: 12px;
  padding: 10px;
  align-items: center;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
}
.entry > * {
  min-width: 0;
}
.entry small {
  display: block;
}
.entry.shown {
  background: var(--sim-tint);
}
.headings,
.muted {
  color: var(--sim-dim);
}
.headings {
  position: sticky;
  top: 0;
  background: var(--bg-panel);
  font-weight: 600;
}
.track {
  height: 4px;
  background: var(--border);
  border-radius: 4px;
  margin-top: 5px;
}
.track i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--sim-accent);
}
.mobile {
  display: none;
}
@container (max-width: 680px) {
  .entry {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px 12px;
  }
  .entry.headings {
    display: none;
  }
  .details {
    grid-column: 1/-1;
  }
  .mobile {
    display: inline;
    color: var(--sim-dim);
  }
  .entry > :nth-child(even) {
    max-width: 36cqw;
    text-align: end;
  }
}
</style>
