<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { LevelEvent } from '@shared/gameAssets/levels/types'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import { levelText, type LevelText } from '@renderer/i18n/locales/levels'
const props = defineProps<{ events: LevelEvent[]; lang: Lang }>()
const t = (k: LevelText) => levelText(k, props.lang)
const index = ref(0)
const event = computed(() => props.events[index.value]!)
const page = computed(() => Math.floor(index.value / 60) * 60)
const items = computed(() => props.events.slice(page.value, page.value + 60))
const max = computed(() => Math.max(1, ...items.value.map((e) => e.groups?.length ?? 0)))
const groupPage = ref(0)
watch(index, () => {
  groupPage.value = 0
})
const groups = computed(() => event.value.groups?.slice(groupPage.value, groupPage.value + 8) ?? [])
</script>
<template>
  <section class="ga-box le">
    <div class="ga-row">
      <h3>{{ t('events') }} · {{ events.length }}</h3>
      <span class="ga-fill"></span>
      <small v-if="max > 1">{{ t('candidates') }}</small>
      <small v-if="events.some((e) => e.rewards?.length)"
        ><span class="prize">◆</span> {{ t('rewardPoint') }}</small
      >
      <template v-if="events.length > 60">
        <button :disabled="!page" @click="index = page - 60">‹</button>
        {{ page + 1 }}–{{ page + items.length }}
        <button :disabled="page + 60 >= events.length" @click="index = page + 60">›</button>
      </template>
    </div>
    <div class="strips" :class="{ wide: events.length > 999 }">
      <button
        v-for="(e, i) in items"
        :key="i"
        :class="{ active: index === page + i }"
        :aria-pressed="index === page + i"
        :data-level-event="e.id"
        :title="
          [
            e.id,
            e.name,
            e.kind,
            e.level != null ? t('unit') + ' ' + e.level : '',
            e.groups?.length ? t('candidates') + ' ' + e.groups.length : ''
          ]
            .filter(Boolean)
            .join(' · ')
        "
        @click="index = page + i"
      >
        <span class="prize">{{ e.rewards?.length ? '◆' : '' }}</span>
        <span class="bar"
          ><i v-if="e.groups?.length" :style="{ height: (100 * e.groups.length) / max + '%' }"
        /></span>
        {{ page + i + 1 }}
      </button>
    </div>
    <div class="ga-row">
      <b>#{{ index + 1 }} · {{ event.id }}</b>
      <span v-if="event.name">{{ event.name }}</span
      ><small>{{ event.kind }}</small>
      <span v-if="event.level != null">{{ t('unit') }} {{ event.level }}</span>
      <span v-if="event.time != null">{{ t('time') }} {{ event.time }}</span>
      <span v-if="event.rewards?.length" class="linked"
        >{{ t('rewards') }} · {{ event.rewards.join(' / ') }}</span
      >
    </div>
    <div v-if="event.drops?.length">
      <small>{{ t('drops') }} · {{ event.drops.join(' / ') }}</small>
    </div>
    <template v-if="groups.length">
      <div class="ga-row">
        <b>{{ t('candidates') }} · {{ event.groups!.length }}</b
        ><small>{{ t('candidateHint') }}</small>
        <template v-if="event.groups!.length > 8">
          <button :disabled="groupPage === 0" @click="groupPage -= 8">‹</button>
          <button :disabled="groupPage + 8 >= event.groups!.length" @click="groupPage += 8">
            ›
          </button>
        </template>
      </div>
      <div class="groups">
        <section v-for="(g, gi) in groups" :key="gi" :data-level-group="g.id">
          <div class="ga-row">
            <b>{{ t('group') }} {{ g.id }}</b>
            <span v-if="g.time != null">{{ t('time') }} {{ g.time }}</span>
            <span v-if="g.weightGroup != null">{{ t('weights') }} {{ g.weightGroup }}</span>
          </div>
          <div class="batch-table">
            <table>
              <thead>
                <tr>
                  <th v-for="k in ['batch', 'offset', 'qty', 'interval'] as const" :key="k">
                    {{ t(k) }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(b, i) in g.batches" :key="i">
                  <td>{{ b.id }}</td>
                  <td>{{ b.time ?? '–' }}</td>
                  <td>{{ b.count ?? '–' }}</td>
                  <td>{{ b.interval ?? '–' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </template>
    <small>{{ event.source }}</small>
  </section>
</template>
<style scoped>
.strips {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(28px, 1fr));
  gap: 3px;
}
.strips button {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 2px;
  gap: 2px;
  font-size: 11px;
  max-width: 68px;
}
.strips.wide {
  grid-template-columns: repeat(auto-fit, minmax(48px, 1fr));
}
.prize {
  color: var(--sim-warn);
  font-size: 10px;
  min-height: 12px;
}
.bar {
  height: 22px;
  width: 60%;
  display: flex;
  align-items: end;
}
.bar i {
  width: 100%;
  background: var(--sim-accent);
  opacity: 0.54;
  border-radius: 2px;
}
.active .bar i {
  opacity: 1;
}
.groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(275px, 100%), 1fr));
  gap: 10px;
}
.groups section {
  background: var(--bg);
  border-radius: 8px;
  padding: 12px;
  min-width: 0;
  font-size: 12px;
}
.groups b {
  color: var(--sim-accent);
}
.batch-table {
  overflow: auto;
  max-height: 220px;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
td,
th {
  text-align: right;
  padding: 5px 3px;
}
th {
  font-weight: 500;
  color: var(--sim-dim);
  border-bottom: 1px solid var(--border);
}
td:first-child,
th:first-child {
  text-align: left;
}
</style>
