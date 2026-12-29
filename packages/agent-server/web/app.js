const $ = (id) => document.getElementById(id)
const en = !navigator.language.toLowerCase().startsWith('zh')
const t = (zh, english) => (en ? english : zh)
if (en) {
  document.documentElement.lang = 'en'
  for (const e of document.querySelectorAll('[data-en]')) e.textContent = e.dataset.en
}
const status = (key) =>
  en
    ? key
    : ({
        queued: '排队中',
        running: '执行中',
        failed: '失败',
        cancelled: '已取消',
        paused: '已暂停',
        completed: '已完成'
      }[key] ?? key)
function usage(u) {
  return (
    (u.input + u.output).toLocaleString() +
    ' tokens' +
    (u.usd === undefined ? '' : ' · ≈ $' + u.usd.toFixed(4))
  )
}

let token = '',
  selected = '',
  cursor = 0,
  generation = 0,
  busy = false
let historyKey = '',
  approvalId = '',
  resumeId = ''
let scrollToJob = false
const linkedJob = /^#job=([a-f0-9-]{36})$/.exec(location.hash)?.[1]
async function api(path, data) {
  const response = await fetch('/api/' + path, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    redirect: 'error',
    credentials: 'omit'
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error ?? String(response.status))
  return result
}
function error(e) {
  $('error').hidden = !e
  $('error').textContent = e?.message ?? ''
  if (e) $('error').scrollIntoView({ block: 'nearest' })
}
function bind(id, fn) {
  const el = $(id)
  const form = el.tagName === 'FORM'
  el.addEventListener(form ? 'submit' : 'click', async (event) => {
    event.preventDefault()
    const button = form ? el.querySelector('button') : el
    if (button.disabled) return
    button.disabled = true
    error()
    try {
      await fn()
    } catch (e) {
      error(e)
    } finally {
      button.disabled = false
    }
  })
}
function choose(id) {
  generation++
  if (linkedJob && location.hash) history.replaceState(null, '', location.pathname)
  selected = id
  cursor = 0
  historyKey = approvalId = resumeId = ''
  for (const key of ['approval', 'resume', 'result', 'activity', 'cancel', 'progress'])
    $(key).hidden = true
  for (const key of ['log', 'answer', 'title', 'usage', 'diff', 'state', 'notes'])
    $(key).textContent = ''
  scrollToJob = true
  void refresh()
}
function activity(e) {
  if (e.type === 'progress')
    return 'RSI · ' + e.progress.round + ' · ' + e.progress.stage + ' · ' + e.progress.score
  if (e.type === 'usage') return e.agent + ' · ' + usage(e)
  if (e.type === 'tool') return e.name + ' · ' + e.state + (e.args ? ' · ' + e.args : '')
  return e.text
}
function detail(job) {
  $('state').textContent =
    job.project + ' · ' + (job.approval ? t('等待批准', 'Awaiting approval') : status(job.status))
  $('title').textContent = job.task
  $('usage').textContent = usage(job.usage)
  $('cancel').hidden = !['running', 'queued', 'paused'].includes(job.status)
  $('result').hidden = !(job.text || job.error)
  if (!$('result').hidden) $('answer').textContent = job.error || job.text
  $('approval').hidden = !job.approval
  if (job.approval?.id !== approvalId) {
    approvalId = job.approval?.id
    $('question').textContent = job.approval?.question ?? ''
    $('diff').replaceChildren(
      ...(job.approval?.detail ?? '').split('\n').map((line) => {
        const row = document.createElement('span')
        row.textContent = line + '\n'
        if (line.startsWith('+')) row.className = 'added'
        if (line.startsWith('-')) row.className = 'removed'
        return row
      })
    )
  }
  $('resume').hidden = job.status !== 'paused'
  if (!$('resume').hidden && resumeId !== job.id) {
    resumeId = job.id
    const { required, kind } = job.progress.budget
    $('required').textContent = t('最低新总量 ', 'Minimum new total ') + required + ' · ' + kind
    $('nextTokens').value = job.rsi.maxTokens
    $('nextMinutes').value = job.rsi.minutes
    $('nextUsd').value = job.rsi.maxUsd ?? -1
  }
  if (job.events.length) {
    cursor = job.events.at(-1).seq
    const lines = []
    const notes = $('notes')
    const followNotes = notes.scrollHeight - notes.scrollTop - notes.clientHeight < 40
    for (const { event } of job.events) {
      if (event.type !== 'progress_note') {
        lines.push(activity(event))
        continue
      }
      $('progress').hidden = false
      const note = document.createElement('p')
      note.textContent = event.text
      notes.append(note)
      if (notes.childElementCount > 32) notes.firstElementChild.remove()
    }
    if (followNotes) notes.scrollTop = notes.scrollHeight
    if (lines.length) {
      $('activity').hidden = false
      const log = $('log')
      const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 40
      log.textContent = (log.textContent + lines.join('\n') + '\n').slice(-20000)
      if (follow) log.scrollTop = log.scrollHeight
    }
  }
  if (scrollToJob) {
    $('detail').scrollIntoView({ behavior: 'instant', block: 'start' })
    scrollToJob = false
  }
}
async function refresh() {
  if (!token || busy || $('console').hidden) return
  busy = true
  const version = generation
  try {
    const { jobs, daily } = await api('jobs')
    if (version !== generation) return
    $('total').textContent = t('今日 ', 'Today ') + usage(daily)
    const key = JSON.stringify(jobs.map((j) => [j.id, j.status, j.needsApproval]))
    if (key !== historyKey) {
      historyKey = key
      $('history').replaceChildren(
        ...jobs.map((job) => {
          const button = document.createElement('button')
          const meta = document.createElement('small')
          meta.textContent =
            job.project +
            ' · ' +
            (job.needsApproval ? t('等待批准', 'Awaiting approval') : status(job.status))
          button.append(meta, job.task)
          button.setAttribute('aria-current', String(job.id === selected))
          button.onclick = () => choose(job.id)
          return button
        })
      )
      if (!selected && linkedJob) {
        if (jobs.some((job) => job.id === linkedJob)) choose(linkedJob)
        else error(new Error(t('此任务已过期或无权查看。', 'This job expired or is unavailable.')))
        return
      }
    }
    if (!selected && !linkedJob && jobs.length) choose(jobs[0].id)
    else if (selected) {
      const job = await api('jobs/' + selected + '?after=' + cursor)
      if (version === generation) detail(job)
    }
  } catch (e) {
    if (version === generation) error(e)
  } finally {
    busy = false
    if (version !== generation) void refresh()
  }
}

bind('login', async () => {
  token = $('token').value.trim()
  $('token').value = ''
  let catalog
  try {
    catalog = await api('catalog')
  } catch (e) {
    token = ''
    throw e
  }
  $('project').replaceChildren(...catalog.projects.map((id) => new Option(id, id)))
  $('bot-empty').hidden = catalog.bots.length > 0
  $('bot-test').hidden = !catalog.bots.length
  $('bot').replaceChildren(
    ...catalog.bots.map(({ name, id, platform, enabled }) => {
      const state = enabled ? t('已启用', 'On') : t('已停用', 'Off')
      return new Option([name, platform, state].join(' · '), id)
    })
  )
  $('edit').disabled = !catalog.allowEdits
  const agents = catalog.agents.filter((a) => a.available)
  $('members').replaceChildren(
    ...agents.map((agent, index) => {
      const label = document.createElement('label')
      label.className = 'choice'
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.value = agent.id
      box.checked = index === 0
      label.append(box, agent.id)
      return label
    })
  )
  $('login').hidden = true
  $('console').hidden = $('logout').hidden = false
  void refresh()
})
$('bot').onchange = () => {
  $('bot-status').textContent = ''
}
bind('bot-test', async () => {
  const id = $('bot').value
  $('bot-status').textContent = ''
  await api('bots/test', { id })
  if (id === $('bot').value)
    $('bot-status').textContent = t('测试消息已发送。', 'Test message sent.')
})
$('logout').onclick = () => {
  token = ''
  location.reload()
}
$('mode').onchange = () => {
  $('limits').hidden = $('limits').disabled = $('mode').value !== 'multi-rsi'
}
$('usd').oninput = () => {
  $('prices').hidden = $('prices').disabled = !($('usd').valueAsNumber > 0)
}
$('limits').addEventListener(
  'invalid',
  () => {
    $('advanced').open = true
  },
  true
)
bind('submit', async () => {
  const mode = $('mode').value
  const members = Array.from($('members').querySelectorAll('input:checked'), (el) => ({
    id: el.value
  }))
  if (mode === 'single' ? members.length !== 1 : members.length < 2)
    throw new Error(
      t('请检查模式和成员数量。', 'Select one agent for single mode or at least two for a team.')
    )
  const allowEdits = $('edit').checked
  const data = { task: $('task').value, project: $('project').value, agents: { mode, members } }
  if (mode === 'multi-rsi') {
    const maxUsd = $('usd').valueAsNumber
    if (
      ['rounds', 'stalls', 'minutes', 'tokens', 'usd'].some((key) => {
        const n = $(key).valueAsNumber
        return n !== -1 && !(n > 0)
      }) ||
      (maxUsd > 0 && !($('inputPrice').valueAsNumber > 0 && $('outputPrice').valueAsNumber > 0))
    ) {
      $('advanced').open = true
      throw new Error(
        t('上限请填正数或 −1，单价请填正数。', 'Use positive limits or −1, and positive prices.')
      )
    }
    data.rsi = {
      criteria: $('criteria').value,
      allowEdits,
      learn: false,
      evolve: false,
      maxRounds: $('rounds').valueAsNumber,
      maxStalls: $('stalls').valueAsNumber,
      minutes: $('minutes').valueAsNumber,
      maxTokens: $('tokens').valueAsNumber,
      maxUsd,
      ...(maxUsd > 0
        ? {
            inputUsdPerMillion: $('inputPrice').valueAsNumber,
            outputUsdPerMillion: $('outputPrice').valueAsNumber
          }
        : {})
    }
  } else data.agents.allowEdits = allowEdits
  const result = await api('jobs', data)
  $('task').value = ''
  choose(result.id)
})
async function act(action, body) {
  const id = selected
  await api('jobs/' + id + '/' + action, body)
  if (id === selected) choose(id)
}
bind('cancel', () => act('cancel', {}))
bind('deny', () => act('approval', { id: approvalId, allow: false }))
bind('approve', () => act('approval', { id: approvalId, allow: true }))
bind('resume', () =>
  act('resume', {
    resume: true,
    budget: {
      maxTokens: $('nextTokens').valueAsNumber,
      minutes: $('nextMinutes').valueAsNumber,
      maxUsd: $('nextUsd').valueAsNumber
    }
  })
)
setInterval(refresh, 2000)
