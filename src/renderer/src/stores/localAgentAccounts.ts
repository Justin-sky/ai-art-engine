import { defineStore } from 'pinia'
import { reactive, watch } from 'vue'
import {
  accountAgentIds,
  type AccountAgentId,
  type AgentAccountStatus,
  type AgentLoginResult
} from '@shared/agentAccountStatus'
import { readAgentStatus, writeAgentStatus } from '../features/chat/localAgentStatusCache'

const statusLifetime = 5 * 60_000

// Only the panel owns a timer. In-flight probes and login operations stay in memory.
export const useLocalAgentAccounts = defineStore('localAgentAccounts', () => {
  const rows = reactive<Partial<Record<AccountAgentId, AgentAccountStatus>>>({})
  const loading = reactive(new Set<AccountAgentId>())
  const failed = reactive(new Set<AccountAgentId>())
  const logins = reactive<Partial<Record<AccountAgentId, AgentLoginResult | 'pending'>>>({})
  const recheck = new Set<AccountAgentId>()

  for (const id of accountAgentIds) {
    // Restore before the first render, including expired rows. Preserve checkedAt
    // when the separate model catalog finishes after the account probe.
    const saved = readAgentStatus(id)
    if (saved) rows[id] = saved
    watch(
      () => rows[id],
      (row) => {
        if (!waitingForLogin(id)) writeAgentStatus(id, row)
      },
      { deep: 1, flush: 'sync' }
    )
  }

  async function load(id: AccountAgentId, force = true) {
    if (loading.has(id)) return
    loading.add(id)
    failed.delete(id)
    const loginState = logins[id]
    try {
      const response = await window.studio.getAgentAccountStatus(id, force)
      if (recheck.has(id)) return
      if (response?.id !== id) throw new Error('Unexpected client')
      if (
        loginState === logins[id] &&
        (loginState === 'closed' ||
          (loginState === 'opened' && response.auth === 'signed-in') ||
          loginState === 'failed' ||
          loginState === 'unavailable')
      )
        delete logins[id]
      rows[id] = response
    } catch {
      failed.add(id)
    } finally {
      loading.delete(id)
      if (recheck.delete(id)) void load(id)
    }
  }

  function refreshDue(now: number, opening = false) {
    for (const id of accountAgentIds) {
      if (loading.has(id)) continue
      // Retry a failed request on the next open, never on every countdown tick.
      if (failed.has(id)) {
        if (opening) void load(id)
        continue
      }
      const row = rows[id]
      if (!row) {
        void load(id, false)
        continue
      }
      // A client may keep returning an old reset time until the next usage.
      const reset = row.windows.some(
        ({ resetsAt }) => resetsAt !== undefined && resetsAt > row.checkedAt && resetsAt <= now
      )
      if (
        reset ||
        now < row.checkedAt ||
        now - row.checkedAt >= statusLifetime ||
        (opening && logins[id] === 'opened')
      )
        void load(id)
    }
  }

  function waitingForLogin(id: AccountAgentId) {
    return logins[id] === 'pending' || logins[id] === 'opened'
  }

  function finishLogin(id: AccountAgentId) {
    // Detached terminals have no exit signal. Stop checking on focus once the user is done.
    if (logins[id] === 'opened') delete logins[id]
    // A focus-triggered request may still be reading the previous account.
    if (loading.has(id)) recheck.add(id)
    else void load(id)
  }

  async function login(id: AccountAgentId) {
    if (!rows[id]?.available || loading.has(id) || logins[id] === 'pending') return
    logins[id] = 'pending'
    // A restart during authorization must not treat the previous account as fresh.
    writeAgentStatus(id, undefined)
    try {
      const result = await window.studio.loginAgent(id)
      logins[id] = result
      if (result === 'closed') finishLogin(id)
    } catch {
      // IPC errors may contain terminal output. Only display a local, generic message.
      logins[id] = 'failed'
    }
  }

  return { rows, loading, failed, logins, load, refreshDue, waitingForLogin, finishLogin, login }
})
