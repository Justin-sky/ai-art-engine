<script setup lang="ts">
import { useBuildText } from '../build/labels'
import { computed, ref } from 'vue'
import { sections, useJoint } from './joint'
import { input, number } from '../simulation/editor'
import SimMap from '../simulation/SimMap.vue'
import JointEvents from './JointEvents.vue'
import JointSearch from './JointSearch.vue'
import '../simulation/simulation.css'
const bt = useBuildText()
const {
  e,
  l,
  config: c,
  tab,
  select,
  raw,
  rawDirty,
  message,
  expanded,
  reset,
  dirty,
  apply,
  clear,
  keys,
  live,
  num,
  mx,
  nodes,
  pools,
  params,
  edges,
  outputs,
  rules,
  options,
  baseVars,
  vars,
  states,
  pin,
  unpin,
  load,
  nextRule,
  addProcess,
  switchAction,
  addDrop,
  addPrize,
  addPolicy,
  addOption,
  addMechanics,
  addSignal,
  addInteraction
} = useJoint()
const picker = ref<HTMLInputElement[]>([])
const tracking = ref('')
const free = computed(() => vars.value.filter((x) => !c.value.track?.includes(x.id)))
function addTrack() {
  const id = tracking.value.trim()
  if (!id || !free.value.some((q) => q.id === id)) return
  ;(c.value.track ??= []).push(id)
  tracking.value = ''
}
const noProc = computed(() => !num.value?.processes.length)
const m = computed(() => c.value.mechanics)
const editable = computed(() => tab.value !== 'feedback' && tab.value !== 'search')
</script>
<template>
  <section class="eco-scroll sim-ui joint" data-joint>
    <div class="joint-header">
      <div class="sim-line">
        <nav class="sim-line">
          <button
            v-for="k in sections"
            :key="k"
            :class="{ active: tab === k }"
            :data-joint-tab="k"
            @click="select(k)"
          >
            {{ l(k) }}
          </button>
        </nav>
        <span class="grow" />
        <button v-if="dirty" @click="reset">{{ l('reset') }}</button>
        <button v-if="dirty" data-apply-joint @click="apply()">{{ l('apply') }}</button>
        <button
          v-if="editable"
          class="sim-primary"
          data-run-joint
          :disabled="e.busy"
          @click="apply(true)"
        >
          {{ dirty ? l('apply') + ' · ' : '' }}▶ {{ l('run') }}
        </button>
      </div>
      <div v-if="dirty" class="sim-note">{{ l('pending') }}</div>
      <div v-if="message || e.sourceError" class="sim-error" role="alert">
        {{ message || e.sourceError }}
      </div>
    </div>
    <div class="sim-content sim-stack">
      <datalist id="joint-vars">
        <option v-for="v in vars" :key="v.id" :value="v.id">{{ v.name }}</option>
      </datalist>
      <datalist id="joint-base">
        <option v-for="v in baseVars" :key="v.id" :value="v.id">{{ v.name }}</option>
      </datalist>
      <template v-if="tab === 'mapping'">
        <h3>{{ l('sourceMode') }}</h3>
        <p class="sim-note">{{ l('linkNotes') }}</p>
        <div class="sim-cards">
          <div v-for="(k, i) in keys" :key="k" class="sim-card sim-stack">
            <div class="sim-line">
              <h3>{{ k === 'build' ? bt('build') : l(k === 'native' ? 'mechanics' : 'model') }}</h3>
              <span :class="live[k] ? 'sim-value' : 'sim-note'">{{
                l(live[k] ? 'linked' : c.snapshot?.[k] ? 'snapshot' : 'missing')
              }}</span>
            </div>
            <div v-if="live[k]" class="sim-line">
              <strong>{{ live[k]?.title }}</strong
              ><button @click="pin(k)">{{ l('pin') }}</button>
            </div>
            <div v-if="c.snapshot?.[k]" class="sim-line">
              <span>{{ l('snapshot') }} · {{ c.snapshot[k]?.title }}</span
              ><button class="danger" @click="unpin(k)">{{ l('unpin') }}</button>
            </div>
            <input ref="picker" hidden type="file" accept=".json" @change="load(k, $event)" />
            <button class="sim-add" @click="picker[i]?.click()">↑ {{ l('pinImport') }}</button>
          </div>
        </div>
        <div class="sim-card sim-stack">
          <template v-if="(live.build ?? c.snapshot?.build) || c.build">
            <div class="sim-line">
              <h3>{{ bt('build') }}</h3>
              <button v-if="!c.build" @click="c.build = { players: [] }">
                ＋ {{ bt('assign') }}
              </button>
              <button v-else @click="delete c.build">{{ bt('followActive') }}</button>
            </div>
            <p class="sim-note">{{ bt('assignHint') }}</p>
            <template v-if="c.build">
              <div class="sim-line" v-for="(id, i) in c.build.players" :key="i">
                <strong>{{ l('participant') }} {{ i + 1 }}</strong>
                <select :value="id" @change="c.build!.players![i] = input($event)">
                  <option
                    v-for="v in (live.build ?? c.snapshot?.build)?.loadouts"
                    :key="v.id"
                    :value="v.id"
                  >
                    {{ v.name }}
                  </option>
                </select>
                <button @click="c.build!.players!.splice(i, 1)">×</button>
              </div>
              <div class="sim-line" v-if="live.build ?? c.snapshot?.build">
                <button
                  @click="(c.build.players ??= []).push((live.build ?? c.snapshot?.build)!.active)"
                >
                  ＋ {{ l('participant') }}
                </button>
                <span>{{ bt('opponent') }}</span>
                <select
                  :value="c.build.opponent ?? ''"
                  @change="c.build!.opponent = input($event) || undefined"
                >
                  <option value="">{{ bt('auto') }}</option>
                  <option
                    v-for="v in (live.build ?? c.snapshot?.build)?.loadouts"
                    :key="v.id"
                    :value="v.id"
                  >
                    {{ v.name }}
                  </option>
                </select>
              </div>
            </template>
          </template>
          <h3>{{ l('mapping') }}</h3>
          <p class="sim-note">{{ num ? l('mappingHint') : l('needsModel') }}</p>
          <SimMap
            :a="l('toInput')"
            :b="l('fromEconomy')"
            :values="c.inputs"
            :keys="num?.inputs ?? []"
            suggest="joint-base"
            @change="c.inputs = $event"
          />
          <SimMap
            :a="l('asName')"
            :b="l('fromNumber')"
            :values="c.outputs"
            :choices="outputs"
            @change="c.outputs = $event"
          />
        </div>
        <div class="sim-card sim-stack">
          <h3>{{ l('track') }}</h3>
          <p class="sim-note">{{ l('trackHelp') }}</p>
          <div class="sim-line">
            <input
              v-model="tracking"
              list="sim-track-vars"
              :placeholder="l('id')"
              @keydown.enter="addTrack"
            />
            <datalist id="sim-track-vars">
              <option v-for="v in free" :key="v.id" :value="v.id">{{ v.name }}</option>
            </datalist>
            <button :disabled="!free.some((q) => q.id === tracking.trim())" @click="addTrack">
              ＋ {{ l('create') }}
            </button>
          </div>
          <div class="sim-line">
            <button
              v-for="(v, i) in c.track"
              :key="v"
              class="danger"
              @click="c.track?.splice(i, 1)"
            >
              {{ v }} ×
            </button>
          </div>
        </div>
      </template>
      <template v-else-if="tab === 'bindings'">
        <div class="sim-line">
          <h3>{{ l('bindings') }}</h3>
          <button :disabled="noProc" @click="addProcess">＋ {{ l('process') }}</button>
        </div>
        <p class="sim-note">{{ noProc ? l('needsModel') : l('bindHelp') }}</p>
        <div v-for="(a, i) in c.processes" :key="i" class="sim-card sim-stack">
          <div class="sim-line">
            <strong>#{{ i + 1 }}</strong>
            <select
              :value="a.check ? 'check' : 'rule'"
              :aria-label="l('trigger')"
              @change="switchAction(a, input($event) === 'check')"
            >
              <option value="rule">{{ l('rule') }}</option>
              <option value="check">{{ l('check') }}</option>
            </select>
            <select v-if="a.check !== undefined" v-model="a.check" :aria-label="l('module')">
              <option v-for="q in e.plan.modules" :key="q.id" :value="q.id">
                {{ q.name }} · {{ q.id }}
              </option>
            </select>
            <select v-else v-model="a.rule" :aria-label="l('rule')">
              <option v-for="q in rules" :key="q.id" :value="q.id">
                {{ q.name }} · {{ q.id }}
              </option>
            </select>
            <span>→</span>
            <select v-model="a.process" :aria-label="l('process')">
              <option v-for="q in num?.processes" :key="q.id" :value="q.id">
                {{ q.name }} · {{ q.id }}
              </option>
            </select>
            <span class="grow" /><button class="danger" @click="c.processes?.splice(i, 1)">
              {{ l('remove') }}
            </button>
          </div>
          <SimMap
            :a="l('override')"
            :b="l('fromEconomy')"
            :values="a.inputs"
            :keys="num?.inputs ?? []"
            suggest="joint-vars"
            @change="a.inputs = $event"
          />
          <SimMap
            v-if="a.check"
            :a="l('toInput')"
            :b="l('eventField')"
            :values="a.payload"
            :keys="num?.inputs ?? []"
            fallback=""
            @change="a.payload = $event"
          />
          <div class="sim-line">
            <strong>{{ l('opponent') }}</strong>
            <select
              :value="a.opponent?.owner || ''"
              @change="
                a.opponent = input($event)
                  ? {
                      owner: input($event) === 'next' ? 'next' : 'previous',
                      inputs: a.opponent?.inputs ?? {}
                    }
                  : undefined
              "
            >
              <option value="">{{ l('unset') }}</option>
              <option value="next">{{ l('nextOwner') }}</option>
              <option value="previous">{{ l('previousOwner') }}</option>
            </select>
          </div>
          <SimMap
            v-if="a.opponent"
            :a="l('toInput')"
            :b="l('fromEconomy')"
            :values="a.opponent.inputs"
            :keys="num?.inputs ?? []"
            suggest="joint-vars"
            @change="a.opponent!.inputs = $event"
          />
          <SimMap
            :a="l('writeBack')"
            :b="l('local')"
            :values="a.record"
            :keys="states"
            :choices="num?.processes.find((q) => q.id === a.process)?.locals ?? []"
            @change="a.record = $event"
          />
          <label
            >{{ l('onFailure')
            }}<input :value="a.failure" @change="a.failure = input($event) || undefined"
          /></label>
        </div>
      </template>
      <template v-else-if="tab === 'mechanics'">
        <div class="sim-line">
          <h3>{{ l('mechanics') }}</h3>
          <button v-if="!m" :disabled="!mx || e.isNative" @click="addMechanics">
            ＋ {{ l('create') }}
          </button>
          <button v-else class="danger" @click="delete c.mechanics">{{ l('remove') }}</button>
        </div>
        <p class="sim-note">
          {{ e.isNative ? l('mxDuplicate') : mx ? l('mxHelp') : l('mxMissing') }}
        </p>
        <div v-if="m" class="sim-card sim-stack">
          <div class="sim-fields">
            <label
              >{{ l('module')
              }}<select v-model="m.module">
                <option v-for="q in e.plan.modules" :key="q.id" :value="q.id">
                  {{ q.name }} · {{ q.id }}
                </option>
              </select></label
            >
            <label
              >{{ l('at')
              }}<input type="number" min="0" :value="m.at ?? 0" @change="m.at = number($event)"
            /></label>
            <label
              >{{ l('every')
              }}<input
                type="number"
                min="1"
                :value="m.every ?? 1"
                @change="m.every = number($event)"
            /></label>
          </div>
          <SimMap
            :a="l('pool')"
            :b="l('resource')"
            :values="m.pools"
            :keys="pools"
            :choices="e.plan.resources"
            @change="m!.pools = $event"
          />
          <SimMap
            :a="l('parameter')"
            :b="l('fromEconomy')"
            :values="m.params"
            :keys="params"
            suggest="joint-vars"
            @change="m!.params = $event"
          />
          <div class="sim-line">
            <strong>{{ l('observe') }}</strong
            ><span class="grow" /><button
              :disabled="!nodes.length || !states.length"
              @click="addSignal"
            >
              ＋ {{ l('signal') }}
            </button>
          </div>
          <div v-for="(q, i) in m.observations" :key="i" class="sim-line">
            <select
              v-model="q.kind"
              :aria-label="l('signal')"
              @change="q.id = (input($event) === 'flow' ? edges : nodes)[0]?.id ?? ''"
            >
              <option value="value">{{ l('signalValue') }}</option>
              <option value="fired">{{ l('fired') }}</option>
              <option value="flow">{{ l('flow') }}</option>
            </select>
            <select class="grow" v-model="q.id">
              <option v-for="n in q.kind === 'flow' ? edges : nodes" :key="n.id" :value="n.id">
                {{ n.name }} · {{ n.id }}
              </option>
            </select>
            →
            <select class="grow" v-model="q.state">
              <option v-for="n in states" :key="n.id" :value="n.id">
                {{ n.name }} · {{ n.id }}
              </option>
            </select>
            <input
              :placeholder="l('emit')"
              :value="q.emit"
              @change="q.emit = input($event) || undefined"
            /><button class="danger" @click="m?.observations?.splice(i, 1)">×</button>
          </div>
          <div class="sim-line">
            <strong>{{ l('interaction') }}</strong
            ><span class="grow" /><button :disabled="!nodes.length" @click="addInteraction">
              ＋ {{ l('create') }}
            </button>
          </div>
          <div v-for="(q, i) in m.interactions" :key="i" class="sim-line">
            <select v-model="q.node">
              <option v-for="n in nodes" :key="n.id" :value="n.id">
                {{ n.name }} · {{ n.id }}
              </option>
            </select>
            <input
              class="grow mono"
              v-model.lazy="q.when"
              list="joint-vars"
              :placeholder="l('when')"
            /><button class="danger" @click="m?.interactions?.splice(i, 1)">×</button>
          </div>
        </div>
      </template>
      <template v-else-if="tab === 'drop'">
        <div class="sim-line">
          <h3>{{ l('drop') }}</h3>
          <button :disabled="!nextRule()" @click="addDrop">＋ {{ l('drop') }}</button>
        </div>
        <p class="sim-note">{{ nextRule() || c.drops?.length ? l('dropHelp') : l('noRule') }}</p>
        <div v-for="(d, i) in c.drops" :key="i" class="sim-card sim-stack">
          <div class="sim-line">
            <select v-model="d.rule" :aria-label="l('rule')">
              <option v-for="q in rules" :key="q.id" :value="q.id">
                {{ q.name }} · {{ q.id }}
              </option>
            </select>
            <span class="grow" />
            <button @click="addPrize(d)">＋ {{ l('prize') }}</button>
            <button class="danger" @click="c.drops?.splice(i, 1)">{{ l('remove') }}</button>
          </div>
          <div v-for="(r, j) in d.prizes" :key="j" class="sim-step sim-stack">
            <div class="sim-fields">
              <label>{{ l('id') }}<input v-model.lazy="r.id" /></label>
              <label>{{ l('weight') }}<input v-model.lazy="r.weight" list="joint-vars" /></label>
              <label
                >{{ l('emit')
                }}<input :value="r.emit" @change="r.emit = input($event) || undefined"
              /></label>
              <div class="sim-line">
                <label class="joint-check"
                  ><input
                    type="checkbox"
                    v-model="r.rare"
                    @change="!r.rare && (r.featured = false)"
                  />{{ l('rare') }}</label
                >
                <label class="joint-check"
                  ><input type="checkbox" v-model="r.featured" :disabled="!r.rare" />{{
                    l('featured')
                  }}</label
                >
                <button class="danger" :title="l('remove')" @click="d.prizes.splice(j, 1)">
                  ×
                </button>
              </div>
            </div>
            <SimMap
              :a="l('resource')"
              :b="l('amount')"
              :keys="e.plan.resources"
              :values="r.grants"
              fallback="1"
              suggest="joint-vars"
              @change="r.grants = $event"
            />
          </div>
          <label class="joint-check"
            ><input
              type="checkbox"
              :checked="!!d.pity"
              @change="d.pity = d.pity ? undefined : { rate: 0.1, hard: 10 }"
            />{{ l('pity') }}</label
          >
          <template v-if="d.pity">
            <div class="sim-fields">
              <label>{{ l('chance') }}<input v-model.lazy="d.pity.rate" list="joint-vars" /></label>
              <label
                >{{ l('hard') }}<input v-model.lazy.number="d.pity.hard" type="number" min="1"
              /></label>
              <label
                >{{ l('soft')
                }}<input
                  type="number"
                  min="1"
                  :value="d.pity.soft"
                  @change="d.pity!.soft = number($event)"
              /></label>
              <label
                >{{ l('increment')
                }}<input
                  type="number"
                  min="0"
                  max="1"
                  step="any"
                  :value="d.pity.increment"
                  @change="d.pity!.increment = number($event)"
              /></label>
              <label
                >{{ l('resetScope')
                }}<select v-model="d.reset">
                  <option v-for="q in ['player', 'day', 'period']" :key="q" :value="q">
                    {{ l(q) }}
                  </option>
                </select></label
              >
            </div>
            <label class="joint-check"
              ><input type="checkbox" v-model="d.pity.guaranteedFeatured" />{{
                l('guarantee')
              }}</label
            >
          </template>
        </div>
      </template>
      <template v-else-if="tab === 'policy'">
        <div class="sim-line">
          <h3>{{ l('policy') }}</h3>
          <button :disabled="!options.length" @click="addPolicy">＋ {{ l('policy') }}</button>
        </div>
        <p class="sim-note">{{ options.length ? l('policyHelp') : l('noRule') }}</p>
        <div v-for="(d, i) in c.policies" :key="i" class="sim-card sim-stack">
          <div class="sim-line">
            <input class="mono" v-model.lazy="d.id" :aria-label="l('id')" />
            <select v-model="d.mode" :aria-label="l('mode')">
              <option v-for="q in ['first', 'best', 'weighted']" :key="q" :value="q">
                {{ l(q) }}
              </option>
            </select>
            <span class="grow" /><button @click="addOption(d)">＋ {{ l('option') }}</button>
            <button class="danger" @click="c.policies?.splice(i, 1)">{{ l('remove') }}</button>
          </div>
          <div v-for="(v, j) in d.options" :key="j" class="sim-line">
            <div class="grow sim-fields">
              <label
                >{{ l('rule')
                }}<select v-model="v.rule">
                  <option v-for="q in options" :key="q.id" :value="q.id">
                    {{ q.name }} · {{ q.id }}
                  </option>
                </select></label
              >
              <label>{{ l('score') }}<input v-model.lazy="v.score" list="joint-vars" /></label>
              <label
                >{{ l('cooldown')
                }}<input
                  type="number"
                  min="0"
                  :value="v.cooldown"
                  @change="v.cooldown = number($event)"
              /></label>
              <label
                >{{ l('dailyLimit')
                }}<input
                  type="number"
                  min="1"
                  :value="v.dailyLimit"
                  @change="v.dailyLimit = number($event)"
              /></label>
              <label
                >{{ l('budgetCost')
                }}<input
                  :value="v.budgetCost"
                  list="joint-vars"
                  @change="v.budgetCost = input($event) || undefined"
              /></label>
            </div>
            <button class="danger" :title="l('remove')" @click="d.options.splice(j, 1)">×</button>
          </div>
        </div>
      </template>
      <template v-else-if="tab === 'profile'">
        <div class="sim-line">
          <h3>{{ l('profile') }} · JSON</h3>
          <button
            v-if="rawDirty"
            @click="
              () => {
                raw = JSON.stringify(c, null, 2)
                message = ''
              }
            "
          >
            {{ l('reset') }}
          </button>
          <button
            v-if="e.plan.simulation"
            class="danger"
            @click="expanded ? clear() : (expanded = true)"
          >
            {{ expanded ? l('confirm') : l('clear') }}
          </button>
        </div>
        <textarea
          class="mono sim-code"
          :aria-label="l('profile')"
          v-model="raw"
          spellcheck="false"
        />
      </template>
      <JointEvents v-else-if="tab === 'feedback'" />
      <KeepAlive><JointSearch v-if="tab === 'search'" /></KeepAlive>
    </div>
  </section>
</template>
<style>
.joint .joint-header {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px clamp(10px, 2cqw, 28px);
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border);
}
.joint .sim-content {
  padding-top: 18px;
  max-width: 1420px;
}
.joint .sim-line > select {
  max-width: min(350px, 100%);
}
.joint .joint-map {
  gap: 7px;
}
.joint .joint-pair {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto;
  gap: 8px;
}
.joint .joint-check {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
}
.joint .sim-card,
.joint .sim-step {
  flex: none;
}
.joint .sim-line > :is(input, select).grow {
  min-width: min(130px, 100%);
}
.joint .sim-code {
  min-height: 60vh;
}
.joint .sim-line > strong {
  overflow-wrap: anywhere;
}
</style>
