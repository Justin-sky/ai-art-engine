<script setup lang="ts">
import { computed, ref } from 'vue'
import { scopes, type Resource, type StateVariable } from '@shared/gameAssets/economy/model'
import { collectPorts } from '@shared/gameAssets/economy/plan'
import { copy, fmt, nextId, useEconomy } from './studio'

const e = useEconomy()
const { l } = e
const q = ref('')
const mode = ref<'inventory' | 'states'>('inventory')
const kinds = ['currency', 'item', 'energy', 'quota', 'material']
const stateKinds = ['flag', 'attribute', 'counter', 'record']
const stateId = ref('')
const resourceId = ref(e.focusResource)
const current = computed(
  () => e.plan.resources.find((r) => r.id === resourceId.value) ?? e.plan.resources[0]
)
const currentState = computed(
  () => e.plan.states?.find((s) => s.id === stateId.value) ?? e.plan.states?.[0]
)
const editR = ref<Resource>()
const editS = ref<StateVariable>()
const creating = ref(false)
const priced = ref(false)
const price = ref({ basis: '', value: 1 })
const capped = ref(false)
const resources = computed(() =>
  e.plan.resources.filter((r) =>
    [r.name, r.id, r.externalId, r.source]
      .join(' ')
      .toLowerCase()
      .includes(q.value.trim().toLowerCase())
  )
)
const refs = computed(() => {
  const r = current.value
  if (!r) return []
  return e.plan.modules.filter(
    (m) =>
      !e.plan.modules.some((child) => child.parent === m.id) &&
      collectPorts(e.plan, m.id).some((p) => p.kind === 'resource' && p.key === r.id)
  )
})
function editResource(item?: Resource) {
  creating.value = !item
  const id = nextId(
    'res',
    e.plan.resources.map((r) => r.id)
  )
  editR.value = item
    ? copy(item)
    : {
        id,
        name: '',
        unit: '',
        kind: 'item',
        scope: 'player',
        initial: 0,
        precision: 0,
        overflow: 'reject',
        evidence: 'assumed'
      }
  price.value = copy(item?.price ?? { basis: '', value: 1 })
  capped.value = item?.capacity != null
  priced.value = !!item?.price
}
function saveResource() {
  const draft = copy(editR.value!)
  if (!draft.source?.trim()) delete draft.source
  if (!draft.externalId?.trim()) delete draft.externalId
  if (creating.value && e.plan.resources.some((r) => r.id === draft.id)) {
    e.error = l('duplicate')
    return
  }
  if (priced.value) draft.price = copy(price.value)
  else delete draft.price
  if (!capped.value) delete draft.capacity
  if (
    e.edit((p) => {
      const index = p.resources.findIndex((r) => r.id === draft.id)
      if (index >= 0) p.resources[index] = draft
      else p.resources.push(draft)
    })
  ) {
    resourceId.value = draft.id
    editR.value = undefined
    q.value = ''
  }
}
function removeResource(item: Resource) {
  if (
    e.edit((p) => {
      p.resources = p.resources.filter((r) => r.id !== item.id)
      if (p.settings.track === item.id) p.settings.track = p.resources[0]?.id
    })
  )
    resourceId.value = ''
}
function editState(item?: StateVariable) {
  creating.value = !item
  const id = nextId(
    'state',
    (e.plan.states ?? []).map((s) => s.id)
  )
  editS.value = item ? copy(item) : { id, name: '', scope: 'player', kind: 'counter', initial: 0 }
}
function saveState() {
  const draft = copy(editS.value!)
  if (creating.value && e.plan.states?.some((s) => s.id === draft.id)) {
    e.error = l('duplicate')
    return
  }
  if (
    e.edit((p) => {
      const list = (p.states ??= [])
      const index = list.findIndex((s) => s.id === draft.id)
      if (index >= 0) list[index] = draft
      else list.push(draft)
    })
  ) {
    stateId.value = draft.id
    editS.value = undefined
  }
}
</script>
<template>
  <div class="eco-scroll eco-pad">
    <div class="eco-section-top">
      <div>
        <h3>{{ l('resourceCatalog') }}</h3>
        <p class="eco-muted">{{ l('catalogHint') }}</p>
      </div>
      <div class="eco-flex">
        <button
          v-for="tab in ['inventory', 'states'] as const"
          :key="tab"
          type="button"
          :aria-pressed="mode === tab"
          @click="
            () => {
              mode = tab
              editR = undefined
              editS = undefined
            }
          "
        >
          {{ l(tab) }}
        </button>
        <button
          type="button"
          class="eco-primary"
          @click="mode === 'inventory' ? editResource() : editState()"
        >
          ＋ {{ l(mode === 'inventory' ? 'resource' : 'state') }}
        </button>
      </div>
    </div>
    <div v-if="mode === 'inventory'" class="eco-split">
      <div class="eco-card eco-scroll-x">
        <input v-model="q" type="search" :aria-label="l('search')" :placeholder="l('search')" />
        <table>
          <thead>
            <tr>
              <th>{{ l('resource') }}</th>
              <th>{{ l('kind') }}</th>
              <th>{{ l('scope') }}</th>
              <th>{{ l('initial') }}</th>
              <th>{{ l('capacity') }}</th>
              <th>{{ l('evidence') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in resources"
              :key="r.id"
              :class="{ chosen: r.id === current?.id }"
              @click="
                () => {
                  resourceId = r.id
                  editR = undefined
                }
              "
            >
              <td>
                <button
                  type="button"
                  class="eco-inline"
                  @click="
                    () => {
                      resourceId = r.id
                      editR = undefined
                    }
                  "
                >
                  {{ r.name }}
                </button>
                <code>{{ r.id }}</code>
              </td>
              <td>{{ l('kind_' + r.kind) }}</td>
              <td>{{ l('scope_' + r.scope) }}</td>
              <td>{{ fmt(r.initial) }} {{ r.unit }}</td>
              <td>{{ r.capacity ?? '∞' }}</td>
              <td>{{ l(r.evidence) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="!resources.length" class="eco-muted">{{ l('empty') }}</p>
      </div>
      <div class="eco-card eco-stack">
        <form v-if="editR" class="eco-stack" @submit.prevent="saveResource">
          <h4>{{ l(creating ? 'add' : 'edit') }} · {{ l('resource') }}</h4>
          <div class="eco-form">
            <label
              >ID<input
                v-model.trim="editR.id"
                :disabled="!creating"
                required
                pattern="[A-Za-z][A-Za-z0-9_]{0,79}"
            /></label>
            <label>{{ l('name') }}<input v-model.trim="editR.name" required /></label>
            <label
              >{{ l('externalId')
              }}<input v-model.trim="editR.externalId" :placeholder="l('optional')"
            /></label>
            <label
              >{{ l('source') }}<input v-model.trim="editR.source" :placeholder="l('optional')"
            /></label>
            <label
              >{{ l('kind')
              }}<select v-model="editR.kind">
                <option v-for="kind in kinds" :key="kind" :value="kind">
                  {{ l('kind_' + kind) }}
                </option>
              </select></label
            >
            <label
              >{{ l('scope')
              }}<select v-model="editR.scope">
                <option v-for="s in scopes" :key="s" :value="s">{{ l('scope_' + s) }}</option>
              </select></label
            >
            <label>{{ l('unit') }}<input v-model.trim="editR.unit" required /></label>
            <label
              >{{ l('precision')
              }}<input
                v-model.number="editR.precision"
                type="number"
                min="0"
                max="6"
                placeholder="0"
            /></label>
            <label
              >{{ l('initial')
              }}<input v-model.number="editR.initial" type="number" min="0" step="any" required
            /></label>
            <label
              >{{ l('evidence')
              }}<select v-model="editR.evidence">
                <option v-for="v in ['configured', 'observed', 'assumed']" :key="v" :value="v">
                  {{ l(v) }}
                </option>
              </select></label
            >
          </div>
          <label class="eco-check"
            ><input v-model="capped" type="checkbox" />{{ l('capacity') }}</label
          >
          <div v-if="capped" class="eco-form">
            <label
              >{{ l('max')
              }}<input v-model.number="editR.capacity" type="number" step="any" min="0" required
            /></label>
            <label
              >{{ l('overflow')
              }}<select v-model="editR.overflow">
                <option value="reject">{{ l('reject') }}</option>
                <option value="clip">{{ l('clip') }}</option>
              </select></label
            >
          </div>
          <label class="eco-check"
            ><input v-model="priced" type="checkbox" />{{ l('price') }}</label
          >
          <div v-if="priced" class="eco-form">
            <label>{{ l('basis') }}<input v-model.trim="price.basis" required /></label
            ><label
              >{{ l('unitPrice')
              }}<input v-model.number="price.value" min="0" type="number" step="any" required
            /></label>
          </div>
          <div class="eco-flex">
            <button type="submit" class="eco-primary">{{ l('save') }}</button
            ><button type="button" @click="editR = undefined">{{ l('cancel') }}</button>
          </div>
        </form>
        <template v-else-if="current">
          <div class="eco-kicker">{{ l('resource') }} · {{ current.id }}</div>
          <h3>{{ current.name }}</h3>
          <code v-if="current.externalId">ID · {{ current.externalId }}</code>
          <p v-if="current.source" class="eco-muted">{{ current.source }}</p>
          <p>{{ l('expiry_' + current.scope) }}</p>
          <p v-if="current.price">
            {{ l('unitPrice') }} · {{ current.price.value }} {{ current.price.basis }}
          </p>
          <div class="eco-flex eco-wrap">
            <button type="button" @click="editResource(current)">{{ l('edit') }}</button>
            <button type="button" @click="e.trace({ resource: current.id })">
              {{ l('trace') }} ↗
            </button>
            <button type="button" class="eco-danger" @click="removeResource(current)">
              {{ l('delete') }}
            </button>
          </div>
          <div class="eco-section">
            <h4>{{ l('references') }}</h4>
            <div class="eco-tags">
              <button v-for="m in refs" :key="m.id" type="button" @click="e.viewModule(m.id, true)">
                {{ m.name }} ↗
              </button>
            </div>
          </div>
        </template>
      </div>
    </div>
    <div v-else class="eco-split">
      <div class="eco-card eco-scroll-x">
        <table>
          <thead>
            <tr>
              <th>{{ l('state') }}</th>
              <th>{{ l('kind') }}</th>
              <th>{{ l('scope') }}</th>
              <th>{{ l('initial') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="s in e.plan.states"
              :key="s.id"
              :class="{ chosen: currentState?.id === s.id }"
              @click="
                () => {
                  stateId = s.id
                  editS = undefined
                }
              "
            >
              <td>
                <button
                  class="eco-inline"
                  type="button"
                  @click="
                    () => {
                      stateId = s.id
                      editS = undefined
                    }
                  "
                >
                  {{ s.name }}
                </button>
                <code>{{ s.id }}</code>
              </td>
              <td>{{ l('kind_' + s.kind) }}</td>
              <td>{{ l('scope_' + s.scope) }}</td>
              <td>{{ s.initial }}</td>
            </tr>
          </tbody>
        </table>
        <p class="eco-muted">{{ l('stateHint') }}</p>
      </div>
      <div class="eco-card eco-stack">
        <form v-if="editS" class="eco-stack" @submit.prevent="saveState">
          <h4>{{ l('state') }}</h4>
          <div class="eco-form">
            <label
              >ID<input
                v-model.trim="editS.id"
                :disabled="!creating"
                required
                pattern="[A-Za-z][A-Za-z0-9_]{0,79}"
            /></label>
            <label>{{ l('name') }}<input v-model.trim="editS.name" required /></label>
            <label
              >{{ l('kind')
              }}<select v-model="editS.kind">
                <option v-for="kind in stateKinds" :key="kind" :value="kind">
                  {{ l('kind_' + kind) }}
                </option>
              </select></label
            >
            <label
              >{{ l('scope')
              }}<select v-model="editS.scope">
                <option v-for="s in scopes" :key="s" :value="s">{{ l('scope_' + s) }}</option>
              </select></label
            >
            <label
              >{{ l('initial')
              }}<input v-model.number="editS.initial" required type="number" step="any"
            /></label>
          </div>
          <div class="eco-flex">
            <button type="submit" class="eco-primary">{{ l('save') }}</button
            ><button type="button" @click="editS = undefined">{{ l('cancel') }}</button>
          </div>
        </form>
        <template v-else-if="currentState">
          <h3>{{ currentState.name }}</h3>
          <p>{{ l('expiry_' + currentState.scope) }}</p>
          <div class="eco-flex">
            <button type="button" @click="editState(currentState)">{{ l('edit') }}</button>
            <button
              type="button"
              class="eco-danger"
              @click="
                e.edit((p) => {
                  p.states = p.states?.filter((s) => s.id !== currentState?.id)
                })
              "
            >
              {{ l('delete') }}
            </button>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>
