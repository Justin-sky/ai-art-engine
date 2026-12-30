<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  scopes,
  type EconomyRule,
  type Milestone,
  type Formula
} from '@shared/gameAssets/economy/model'
import { copy, field, nextId, useEconomy } from './studio'
import { moduleSources, sourceRules } from './moduleSources'
import { subtree } from '@shared/gameAssets/economy/plan'

const e = useEconomy()
const { l } = e
const tab = ref<'rules' | 'rewards'>('rules')
const formula = (v: Formula) =>
  String(v).trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : String(v).trim()
const hasDefense = computed(() => e.plan.drivers.some((d) => d.kind === 'defense'))
const draft = ref<EconomyRule>()
const tier = ref<Milestone>()
const grants = ref<{ id: string; amount: number }[]>([])
const creating = ref(false)
const filter = ref(e.ruleFocus?.module ?? '')
const query = ref('')
const linked = computed(() => {
  const links = e.plan.catalog?.links ?? []
  return filter.value
    ? sourceRules(links, moduleSources(links, filter.value)).all
    : new Set<string>()
})
const rules = computed(() => {
  const ids = filter.value ? subtree(e.plan, filter.value) : null
  const q = query.value.toLowerCase().trim()
  const res = new Map(e.plan.resources.map((r) => [r.id, r]))
  return e.plan.rules.filter((r) => {
    if (ids && !ids.has(r.module) && !linked.value.has(r.id)) return false
    if (!q) return true
    return [
      r.id,
      r.name,
      r.source,
      r.when,
      r.emit,
      r.on,
      ...r.postings.flatMap((p) => [
        p.resource,
        res.get(p.resource)?.name,
        res.get(p.resource)?.externalId
      ])
    ]
      .join(' ')
      .toLowerCase()
      .includes(q)
  })
})
const tiers = computed(() => [...e.plan.milestones].sort((a, b) => a.threshold - b.threshold))
function edit(item?: EconomyRule) {
  creating.value = !item
  draft.value = item
    ? copy(item)
    : {
        id: nextId(
          'rule',
          e.plan.rules.map((r) => r.id)
        ),
        module: filter.value || e.selected || e.root,
        name: '',
        at: 0,
        postings: []
      }
}
function save() {
  const rule = copy(draft.value!)
  if (creating.value && e.plan.rules.some((r) => r.id === rule.id)) {
    e.error = l('duplicate')
    return
  }
  if (!rule.postings.length && !rule.emit && !rule.effects?.length) {
    e.error = l('noEffect')
    return
  }
  for (const key of [
    'every',
    'until',
    'delay',
    'chance',
    'oneOff',
    'on',
    'emit',
    'when'
  ] as const) {
    if (rule[key] == null || rule[key] === '') delete rule[key]
  }
  for (const p of rule.postings) {
    p.amount = formula(p.amount)
    if (!p.recipient) delete p.recipient
  }
  for (const v of rule.effects ?? []) v.value = formula(v.value)
  if (
    e.edit((p) => {
      const i = p.rules.findIndex((r) => r.id === rule.id)
      if (i >= 0) p.rules[i] = rule
      else p.rules.push(rule)
    })
  ) {
    draft.value = undefined
    filter.value = ''
  }
}
function editTier(m?: Milestone) {
  creating.value = !m
  tier.value = m
    ? copy(m)
    : {
        id: nextId(
          'tier',
          e.plan.milestones.map((t) => t.id)
        ),
        threshold: 1,
        grants: {},
        track: 'achievement'
      }
  tier.value.track ??= 'achievement'
  grants.value = Object.entries(tier.value.grants).map(([id, amount]) => ({ id, amount }))
}
function saveTier() {
  const next = copy(tier.value!)
  if (
    (creating.value && e.plan.milestones.some((m) => m.id === next.id)) ||
    new Set(grants.value.map((g) => g.id)).size !== grants.value.length
  ) {
    e.error = l('duplicate')
    return
  }
  next.grants = Object.fromEntries(grants.value.map((g) => [g.id, g.amount]))
  if (
    e.edit((p) => {
      const i = p.milestones.findIndex((m) => m.id === next.id)
      if (i === -1) p.milestones.push(next)
      else p.milestones[i] = next
    })
  )
    tier.value = undefined
}
function addEffect() {
  const rule = draft.value!
  rule.effects ??= []
  rule.effects.push({ state: e.plan.states?.[0]?.id ?? '', op: 'set', value: 1 })
}
function changeTrigger(ev: Event) {
  const rule = draft.value!
  if (field(ev) === 'event') {
    rule.on = 'signal'
    delete rule.every
  } else delete rule.on
}
if (e.ruleFocus) {
  const { rule, tier: tierId } = e.ruleFocus
  if (tierId) {
    tab.value = 'rewards'
    const target = e.plan.milestones.find((m) => m.id === tierId)
    if (target) editTier(target)
  } else if (rule) {
    const target = e.plan.rules.find((r) => r.id === rule)
    if (target) edit(target)
  }
  e.ruleFocus = undefined
}
</script>
<template>
  <div class="eco-scroll eco-pad">
    <div class="eco-section-top">
      <div>
        <h3>{{ l('ruleTitle') }}</h3>
        <p class="eco-muted">{{ l('ruleHint') }}</p>
      </div>
      <div class="eco-flex">
        <button type="button" :aria-pressed="tab === 'rules'" @click="tab = 'rules'">
          {{ l('rules') }}
        </button>
        <button
          v-if="hasDefense"
          type="button"
          :aria-pressed="tab === 'rewards'"
          @click="tab = 'rewards'"
        >
          {{ l('rewards') }}
        </button>
        <button type="button" class="eco-primary" @click="tab === 'rules' ? edit() : editTier()">
          ＋ {{ l(tab === 'rules' ? 'rule' : 'tier') }}
        </button>
      </div>
    </div>
    <div v-if="tab === 'rules'" class="eco-rule-grid">
      <div class="eco-stack">
        <div v-for="driver in e.plan.drivers" :key="driver.module" class="eco-card">
          <div class="eco-flex">
            <b>{{ e.moduleName(driver.module) }}</b
            ><span class="eco-badge">{{ l('driver') }}</span>
          </div>
          <p class="eco-muted">{{ l('driver_' + driver.kind) }}</p>
          <button type="button" class="eco-inline" @click="e.viewModule(driver.module, true)">
            {{ l('overview') }} ↗
          </button>
        </div>
        <input
          v-model="query"
          type="search"
          data-rules-search
          :aria-label="l('search')"
          :placeholder="l('search')"
        />
        <select v-model="filter" :aria-label="l('module')">
          <option value="">{{ l('allModules') }}</option>
          <option v-for="m in e.plan.modules" :key="m.id" :value="m.id">{{ m.name }}</option>
        </select>
        <small v-if="linked.size" class="eco-muted" data-rule-links
          >{{ l('linkedRules') }} · {{ linked.size }}</small
        >
        <button
          v-for="rule in rules"
          :key="rule.id"
          type="button"
          class="eco-rule-button"
          :class="{ chosen: draft?.id === rule.id }"
          @click="edit(rule)"
        >
          <b>{{ rule.name }}</b>
          <span v-if="rule.evidence" class="eco-tag">{{ l(rule.evidence) }}</span>
          <small
            >{{ e.moduleName(rule.module) }} ·
            {{
              rule.on
                ? '⚡ ' + e.signalName(rule.on, 'event')
                : 't = ' + rule.at + (rule.every ? ' + n × ' + rule.every : '')
            }}</small
          >
          <span
            v-for="(p, j) in rule.postings"
            :key="j"
            :class="String(p.amount).startsWith('-') ? 'eco-cost' : 'eco-gain'"
            >{{ p.amount }} {{ e.resourceName(p.resource) }}
          </span>
        </button>
        <p v-if="!rules.length" class="eco-muted">{{ l('empty') }}</p>
      </div>
      <form v-if="draft" class="eco-card eco-stack" @submit.prevent="save">
        <div class="eco-flex">
          <h4>{{ l(creating ? 'add' : 'edit') }} · {{ l('rule') }}</h4>
          <span class="eco-fill" />
          <button
            v-if="!creating"
            type="button"
            class="eco-danger"
            @click="
              e.edit((p) => {
                p.rules = p.rules.filter((r) => r.id !== draft?.id)
              }) && (draft = undefined)
            "
          >
            {{ l('delete') }}
          </button>
        </div>
        <div class="eco-form">
          <label
            >ID<input
              v-model.trim="draft.id"
              :disabled="!creating"
              pattern="[A-Za-z][A-Za-z0-9_]{0,79}"
              required
          /></label>
          <label>{{ l('name') }}<input v-model.trim="draft.name" required /></label>
          <label
            >{{ l('module')
            }}<select v-model="draft.module">
              <option v-for="m in e.plan.modules" :key="m.id" :value="m.id">{{ m.name }}</option>
            </select></label
          >
          <label
            >{{ l('trigger')
            }}<select :value="draft.on != null ? 'event' : 'clock'" @change="changeTrigger">
              <option value="clock">{{ l('clock') }}</option>
              <option value="event">{{ l('port_event') }}</option>
            </select></label
          >
          <label
            >{{ l('at') }}<input v-model.number="draft.at" type="number" min="0" required
          /></label>
          <label v-if="draft.on != null"
            >{{ l('listen') }}<input v-model.trim="draft.on" required placeholder="claimed"
          /></label>
          <label v-else
            >{{ l('every')
            }}<input v-model.number="draft.every" type="number" min="1" :placeholder="l('once')"
          /></label>
          <label
            >{{ l('until')
            }}<input
              v-model.number="draft.until"
              type="number"
              :min="draft.at"
              :placeholder="l('optional')"
          /></label>
          <label
            >{{ l('chance')
            }}<input
              v-model.number="draft.chance"
              type="number"
              min="0"
              max="1"
              step="any"
              placeholder="1"
          /></label>
          <label
            >{{ l('delay')
            }}<input
              v-model.number="draft.delay"
              type="number"
              min="1"
              :placeholder="l('immediate')"
          /></label>
          <label
            >{{ l('emit') }}<input v-model.trim="draft.emit" :placeholder="l('optional')"
          /></label>
          <label
            >{{ l('oneOff')
            }}<select v-model="draft.oneOff">
              <option :value="undefined">{{ l('unlimited') }}</option>
              <option v-for="s in scopes" :key="s" :value="s">{{ l('scope_' + s) }}</option>
            </select></label
          >
          <label
            >{{ l('when') }}<input v-model.trim="draft.when" :placeholder="l('optional')"
          /></label>
        </div>
        <label
          >{{ l('source') }}<input v-model="draft.source" :placeholder="l('optional')"
        /></label>
        <label
          >{{ l('evidence')
          }}<select v-model="draft.evidence">
            <option :value="undefined">—</option>
            <option v-for="v in ['configured', 'observed', 'assumed']" :key="v" :value="v">
              {{ l(v) }}
            </option>
          </select></label
        >
        <section class="eco-section">
          <h4>{{ l('postings') }}</h4>
          <p class="eco-muted">{{ l('postingHint') }}</p>
          <div v-for="(line, i) in draft.postings" :key="i" class="eco-row">
            <select v-model="line.resource" required>
              <option v-for="r in e.plan.resources" :key="r.id" :value="r.id">{{ r.name }}</option>
            </select>
            <input v-model="line.amount" required :placeholder="l('formula')" />
            <select v-model="line.recipient">
              <option :value="undefined">{{ l('self') }}</option>
              <option value="next">{{ l('next') }}</option>
              <option value="previous">{{ l('previous') }}</option>
            </select>
            <button type="button" class="eco-icon" @click="draft.postings.splice(i, 1)">×</button>
          </div>
          <button
            type="button"
            :disabled="!e.plan.resources.length"
            @click="draft.postings.push({ resource: e.plan.resources[0]!.id, amount: 1 })"
          >
            ＋ {{ l('posting') }}
          </button>
        </section>
        <section v-if="e.plan.states?.length" class="eco-section">
          <h4>{{ l('stateUpdate') }}</h4>
          <div v-for="(s, i) in draft.effects" :key="i" class="eco-row">
            <select v-model="s.state">
              <option v-for="v in e.plan.states" :key="v.id" :value="v.id">{{ v.name }}</option>
            </select>
            <select v-model="s.op">
              <option v-for="op in ['set', 'add', 'max']" :key="op" :value="op">
                {{ l('op_' + op) }}
              </option>
            </select>
            <input v-model="s.value" required :placeholder="l('formula')" />
            <button type="button" class="eco-icon" @click="draft.effects?.splice(i, 1)">×</button>
          </div>
          <button type="button" @click="addEffect">＋ {{ l('stateUpdate') }}</button>
        </section>
        <details>
          <summary>{{ l('variables') }}</summary>
          <div class="eco-tags">
            <code
              v-for="k in [
                ...e.plan.resources.map((r) => r.id),
                ...e.plan.params.map((p) => p.key),
                ...(e.plan.states ?? []).map((s) => s.id),
                'owner',
                'players',
                'period',
                'day',
                'tick',
                'run',
                'battle',
                'wave'
              ]"
              :key="k"
              >{{ k }}</code
            >
          </div>
        </details>
        <div class="eco-flex">
          <button type="submit" class="eco-primary">{{ l('save') }}</button
          ><button type="button" @click="draft = undefined">{{ l('cancel') }}</button>
        </div>
      </form>
      <div v-else class="eco-card eco-blank">
        <h3>{{ l('selectRule') }}</h3>
        <p>{{ l('ruleIntro') }}</p>
        <button type="button" @click="edit()">＋ {{ l('rule') }}</button>
      </div>
    </div>
    <div v-else class="eco-split">
      <div class="eco-card eco-scroll-x">
        <p class="eco-muted">{{ l('tierHint') }}</p>
        <p v-if="e.plan.id === 'defense'" class="eco-note">{{ l('aggregationNote') }}</p>
        <table>
          <thead>
            <tr>
              <th>{{ l('track') }}</th>
              <th>{{ l('threshold') }}</th>
              <th>{{ l('grants') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="m in tiers"
              :key="m.id"
              :class="{ chosen: tier?.id === m.id }"
              @click="editTier(m)"
            >
              <td>
                <button class="eco-inline" type="button" @click="editTier(m)">
                  {{ l('track_' + (m.track || 'achievement')) }}
                </button>
              </td>
              <td>{{ m.threshold }}</td>
              <td>
                <span v-for="(q, id) in m.grants" :key="id" class="eco-tag"
                  >{{ e.resourceName(String(id)) }} +{{ q }}</span
                >
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <form v-if="tier" class="eco-card eco-stack" @submit.prevent="saveTier">
        <h4>{{ l('tier') }}</h4>
        <label
          >ID<input
            v-model.trim="tier.id"
            :disabled="!creating"
            required
            pattern="[A-Za-z][A-Za-z0-9_]{0,79}"
        /></label>
        <label
          >{{ l('track')
          }}<select v-model="tier.track">
            <option
              v-for="type in ['achievement', 'rank', 'pass', 'premium']"
              :key="type"
              :value="type"
            >
              {{ l('track_' + type) }}
            </option>
          </select></label
        >
        <label
          >{{ l('threshold')
          }}<input v-model.number="tier.threshold" type="number" min="0" required
        /></label>
        <div v-for="(line, i) in grants" :key="i" class="eco-flex">
          <select v-model="line.id" required>
            <option v-for="r in e.plan.resources" :key="r.id" :value="r.id">{{ r.name }}</option>
          </select>
          <input v-model.number="line.amount" type="number" min="0" step="any" required />
          <button class="eco-icon" type="button" @click="grants.splice(i, 1)">×</button>
        </div>
        <button
          type="button"
          :disabled="!e.plan.resources.length"
          @click="grants.push({ id: e.plan.resources[0]!.id, amount: 1 })"
        >
          ＋ {{ l('grants') }}
        </button>
        <div class="eco-flex">
          <button type="submit" class="eco-primary" :disabled="!grants.length">
            {{ l('save') }}
          </button>
          <button type="button" @click="tier = undefined">{{ l('cancel') }}</button>
          <button
            v-if="!creating"
            type="button"
            class="eco-danger"
            @click="
              e.edit((p) => {
                p.milestones = p.milestones.filter((m) => m.id !== tier?.id)
              }) && (tier = undefined)
            "
          >
            {{ l('delete') }}
          </button>
        </div>
      </form>
      <div v-else class="eco-card eco-blank">{{ l('pickTier') }}</div>
    </div>
  </div>
</template>
