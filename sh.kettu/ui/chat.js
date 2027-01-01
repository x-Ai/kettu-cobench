import { botReadings } from './readings.js'
import { botAvatar } from './bot-avatar.js'
import { ACK_MS } from './actions.js'
import { turnDots } from './turn-dots.js'
import { t, eventText, reason, formatTurnClock, formatTurnTokens } from './i18n.js'
import { day, clock, markdown, highlights } from './text.js'
import { h, span, box, icon, button, byId } from './dom.js'

// Client IDs remain stable across retries and room changes.
export function outbox(draw) {
  const entries = new Map()
  let seq = 0
  function fail(entry, error) {
    clearTimeout(entry.timer)
    entry.error = error
    draw()
  }
  function submit(entry) {
    const {client, room, text} = entry
    entry.error = null
    entry.timer = setTimeout(() => fail(entry, {code:'noAck'}), ACK_MS)
    draw()
    try { kettu.postMessage({type:'send', client, room, text}) }
    catch { fail(entry, {code:'unexpected'}) }
  }
  function send(room, text) {
    const client = [Date.now(), ++seq, Math.random().toString(36).slice(2)].join('-')
    const entry = {client, room, text, at:Date.now(), kind:'owner', local:true}
    entries.set(client, entry)
    submit(entry)
  }
  function receive(msg) {
    const entry = entries.get(msg.accepted || msg.error?.client)
    if (entry && !entry.accepted) {
      clearTimeout(entry.timer)
      entry.accepted = !!msg.accepted
      entry.error = msg.error
    }
    for (const m of msg.room?.log || []) {
      if (!m.client || !entries.has(m.client)) continue
      clearTimeout(entries.get(m.client).timer)
      entries.delete(m.client)
    }
  }
  return {send, receive, retry:submit, forRoom:id => [...entries.values()].filter(m => m.room === id)}
}

export function prose(tokens) {
  return tokens.map(part => {
    if (typeof part === 'string') return part
    const attrs = {}
    if (part.type === 'mark') attrs.class = 'at'
    if (part.type === 'ol') attrs.start = part.start
    return h(part.type, attrs, prose(part.children))
  })
}

function system(ui, m, person, key) {
  const failed = m.e === 'unfinished'
  // Nobody received the message, so this one must stand out as well.
  const undelivered = m.e === 'lead_unavailable'
  const glyph = failed || undelivered || m.e === 'no_match' ? 'alert' : m.e === 'picked' ? 'route' : 'group'
  return h('div', {key, class:failed || undelivered ? 'event bad' : 'event'}, icon(glyph,14),
    span('grow', eventText(m)), failed && person &&
      button('again','at',() => ui.mention(person.tag),'sm line'))
}

function mine(ui, m, tags, key) {
  let status = clock(m.at)
  if (m.error) status = t('notSent', {reason:reason(m.error)})
  else if (m.local && !m.accepted) status = t('sending')
  else if (ui.data.room.pending.includes(m.id)) status = t('pending')
  return h('article', {key, class:'me','data-client':m.client},
    box('bubble', prose(highlights(m.text, tags))),
    box('state' + (m.error ? ' bad' : ''), span('',status),
      m.error && button('retry','reload',() => ui.outbox.retry(m),'line sm')))
}

function formatDuration(ms) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return ''
  if (ms < 1000) return Math.round(ms) + 'ms'
  if (ms < 60000) return (ms / 1000).toFixed(1) + 's'
  const mins = Math.floor(ms / 60000)
  const secs = Math.round((ms % 60000) / 1000)
  return mins + 'm ' + secs + 's'
}

function classifyTool(name) {
  const n = String(name || '').toLowerCase()
  if (/(^|_|-)(read|view|cat|open_file|get_file)(_|-|$)/.test(n)) return { glyph: 'file', verb: t('traceVerbRead'), mono: true }
  if (/(^|_|-)(edit|write|patch|replace|create_file|save)(_|-|$)/.test(n)) return { glyph: 'edit', verb: t('traceVerbEdit'), mono: true }
  if (/(^|_|-)(bash|sh|shell|cmd|exec|run|test|terminal|command|run_test)(_|-|$)/.test(n)) return { glyph: 'terminal', verb: t('traceVerbRun'), mono: true }
  if (/(^|_|-)(grep|rg|search|find|glob|ls|list)(_|-|$)/.test(n)) return { glyph: 'search', verb: t('traceVerbSearch'), mono: true }
  return { glyph: 'wrench', verb: name || 'tool', mono: true }
}

function buildTraceSteps(m) {
  const steps = []
  const thinking = typeof m.thinking === 'string' ? m.thinking.trim() : ''
  if (thinking) {
    const firstLine = thinking.split(/\r?\n/).find(line => line.trim()) || thinking
    steps.push({
      key: 'thought',
      kind: 'thought',
      glyph: 'brain',
      verb: t('traceThought'),
      preview: firstLine,
      detail: thinking,
      status: 'ok',
      durationMs: m.thinkingMs ?? null,
      mono: false
    })
  }
  const tools = Array.isArray(m.tools) ? m.tools : []
  tools.forEach((item, idx) => {
    const info = classifyTool(item.name)
    const detail = typeof item.detail === 'string' ? item.detail.trim() : ''
    const hasCustomVerb = info.verb !== item.name
    steps.push({
      key: idx + '-' + (item.name || 'tool'),
      kind: 'tool',
      name: item.name || 'tool',
      glyph: info.glyph,
      verb: info.verb,
      preview: detail || (hasCustomVerb ? item.name : ''),
      detail,
      status: item.status === 'error' ? 'error' : 'ok',
      durationMs: item.durationMs ?? null,
      mono: info.mono
    })
  })
  return steps
}

function copyButton(text) {
  return h('button', {
    type: 'button',
    class: 'ktrace-copy',
    'aria-label': t('copyText'),
    title: t('copyText'),
    onclick: e => {
      e.stopPropagation()
      const btn = e.currentTarget
      navigator.clipboard?.writeText(text).catch(() => {})
      btn.setAttribute('data-copied', 'true')
      btn.setAttribute('title', t('copiedText'))
      clearTimeout(btn._copyTimer)
      btn._copyTimer = setTimeout(() => {
        btn.removeAttribute('data-copied')
        btn.setAttribute('title', t('copyText'))
      }, 1500)
    }
  },
    span('ktrace-copy-ic', icon('copy', 13)),
    span('ktrace-copy-ok', icon('check', 13)))
}

// Kettu's session/entries/use-opened.ts opens the group if any matching step is present.
// Key by the expansion preferences and turn, so progress redraws preserve manual toggles.
function processTrace(m, thread, token = '') {
  const steps = buildTraceSteps(m)
  if (!steps.length) return null
  const {thoughtExpand = 'collapsed', autoExpandTools = 'none', autoExpandDepth = 'details'} = thread || {}
  const matches = step => step.kind === 'thought' ? thoughtExpand === 'expanded' :
    autoExpandTools === 'all' || (autoExpandTools === 'failed' && step.status === 'error')
  const key = JSON.stringify(['trace',token,m.tag,m.since,thoughtExpand,autoExpandTools,autoExpandDepth])
  const errCount = steps.filter(s => s.status === 'error').length
  // Up to 3 distinct icons matching Kettu's stacked group tiles (latest steps prioritized).
  const stackIcons = []
  const seen = new Set()
  for (let i = steps.length - 1; i >= 0 && stackIcons.length < 3; i--) {
    const g = steps[i].glyph
    if (!seen.has(g)) {
      seen.add(g)
      stackIcons.unshift(g)
    }
  }
  const headlineStep = [...steps].reverse().find(s => s.kind === 'tool') || steps[steps.length - 1]
  const headline = headlineStep.preview
    ? headlineStep.verb + ' ' + headlineStep.preview
    : headlineStep.verb

  return h('details', { key, open:steps.some(matches), class: 'tool-trace' + (errCount ? ' has-err' : '') },
    h('summary', { class: 'ktrace-head' },
      span('ktrace-chev', icon('chevron', 14)),
      span('ktrace-stack', stackIcons.map(glyph =>
        span('ktrace-tile', icon(glyph, 12)))),
      span('ktrace-title',
        span('ktrace-label', headline),
        span('ktrace-sep', '·'),
        span('ktrace-done', t('traceDone', { n: steps.length })),
        errCount > 0 && span('ktrace-sep', '·'),
        errCount > 0 && span('ktrace-failed', t('traceFailed', { n: errCount })))),
    box('ktrace-list', steps.map(step => {
      const timeText = formatDuration(step.durationMs)
      const isErr = step.status === 'error'
      const expandable = Boolean(step.detail)
      const row = [
        span('ktrace-step-icon', icon(step.glyph, 12)),
        span('ktrace-step-verb', step.verb),
        step.preview && span('ktrace-step-preview' + (step.mono ? ' mono' : ''), step.preview),
        (timeText || isErr) && span('ktrace-step-meta' + (isErr ? ' bad' : ''),
          timeText || t('traceFailedShort')),
        expandable && span('ktrace-row-chev', icon('down', 13))
      ]
      if (!expandable) {
        return h('div', { key: step.key, class: 'ktrace-item', 'data-status': step.status },
          box('ktrace-step', box('ktrace-row', row)))
      }
      return h('div', { key: step.key, class: 'ktrace-item', 'data-status': step.status },
        h('details', {
          class: 'ktrace-step' + (step.kind === 'thought' ? ' is-thought' : ''), 'data-status': step.status,
          open: matches(step) && (step.kind === 'thought' || autoExpandDepth !== 'groups')
        },
          h('summary', { class: 'ktrace-row' }, row),
          box('ktrace-sections',
            step.kind === 'thought'
              ? h('div', { class: 'ktrace-thought-body' }, step.detail)
              : box('ktrace-section',
                  box('ktrace-sec-head',
                    span('ktrace-sec-label', t(isErr ? 'traceError' : 'traceResult')),
                    copyButton(step.detail)),
                  isErr
                    ? box('ktrace-err-banner',
                        span('ktrace-err-ic', icon('alert', 14)),
                        h('pre', { class: 'ktrace-err-text' }, step.detail))
                    : h('pre', { class: 'ktrace-result-text' }, step.detail)))))
    })))
}

function reply(ui, m, person, tags, key, state) {
  const name = m.who || person?.name || m.tag
  const source = m.source ?? (person?.host !== 'local' && person?.label)
  const remote = source && source !== 'local'
  return h('article', {key,class:'msg'},
    botAvatar(person || {name},36,state),
    box('grow',
      m.re && box('thread',icon('reply',13),span('',prose(highlights(t(m.re.kind, m.re),tags)))),
      box('who',h('b',{},name),span('','@' + m.tag),
        botReadings(ui, m, person),
        remote && span('badge',icon('monitor',12),span('clip',source)),
        m.cut && span('badge',t('cut')),
        h('time',{},clock(m.at))),
      processTrace(m,ui.composerPrefs?.thread),
      box('prose',prose(markdown(m.text,tags))),
      person && box('tools',
        button('reply','at',() => ui.mention(person.tag),'sm'))))
}

function empty(ui, room) {
  const none = !room.people.length
  const lead = room.people.find(b => b.key === room.lead)
  const hint = room.replyMode === 'mention' ? 'mentionPrompt' :
    room.replyMode === 'all' ? 'allPrompt' : 'firstMessageHint'
  return h('div', {class:'state-box ks-thread__column',id:'empty'},
    box('mark', icon(none ? 'users' : 'group',24)),
    h('h3', {}, t(none ? 'firstMember' : 'firstMessage')),
    h('p', {}, lead ? t('leadPrompt',{tag:lead.tag}) : t(none ? 'firstMemberHint' : hint)),
    none ? button('inviteMembers','plus',e => ui.openDialog('inviteMembers',e.currentTarget),'primary')
      : box('ideas',room.people.map(b => h('button',{key:b.key,onclick:() => ui.mention(b.tag)},
        botAvatar(b,24), '@' + b.tag))),
    none && box('steps',t('steps')))
}

function liveResources(ui, cur, token) {
  if (!cur.resources?.length) return null
  const slot = cur.agent || ui.data.room.people.find(b => b.tag === cur.tag)?.resolvedModel?.agent
  const agent = ui.data.models?.agents?.find(a => a.id === slot)?.name || slot || cur.tag
  const names = {browser:'usingBrowser',terminal:'usingTerminal',computer:'usingComputer',device:'usingDevice',
    commands:'liveCommands',subagents:'liveAgents',monitors:'liveMonitors',workflows:'liveWorkflows',scheduled:'liveScheduled',background:'liveBackground',tool:'liveTool'}
  const tools = {read:'liveRead',edit:'liveEdit',delete:'liveDelete',move:'liveMove',search:'liveSearch',execute:'liveExecute',network:'liveFetch'}
  const items = cur.resources.filter(item => Object.hasOwn(names,item.kind))
  if (!items.length) return null
  const count = items.reduce((n,item) => n + (item.count || 1),0)
  const key = JSON.stringify([ui.data.room.id,token,cur.tag,cur.since])
  const open = ui.foldedResources !== key
  const row = (item,i) => {
    const interactive = ['browser','terminal','device','computer'].includes(item.kind)
    const label = item.label || t(tools[item.category] || names[item.kind])
    return h('div',{key:item.kind+i,class:'ks-row','data-tone':'agent'},
      span('ks-row__mark',turnDots),span('ks-row__text',t(interactive ? 'usingResource' : 'runningResource',{agent}),' ',
        h('b',{title:label},label),item.count > 1 && ' × '+item.count),
      cur.sid && h('button',{type:'button',class:'ks-tray-btn ks-tray-btn--agent',title:t(interactive ? 'takeOverHint' : 'ctxOpen'),
        onclick:() => kettu.postMessage({type:'focus',room:ui.data.room.id,token})},icon(interactive ? 'cursor' : 'open',14),t(interactive ? 'takeOver' : 'ctxOpen')))
  }
  return h('section',{key:'live-resources',class:'ks-tray__section','data-section':'live','aria-label':t('usingCount',{n:count})},
    h('button',{type:'button',class:'ks-row ks-row--head','aria-expanded':String(open),onclick:() => {
      ui.foldedResources = open ? key : null
      ui.draw()
    }},icon('layers',15),h('b',{},t('usingCount',{n:count})),
      cur.state === 'needs' && span('ks-row__sub',t('needs')),span('ks-row__end',t(open ? 'foldLive' : 'unfoldLive'),icon(open ? 'down' : 'chevron',12))),
    open && items.map(row))
}

function liveTurn(ui) {
  const { room, round } = ui.data
  if (!round) return null
  const cur = round.current
  if (!cur) {
    if (!round.selecting) return null
    return h('div', { key: 'live-selecting', class: 'ks-status ks-status--solo', role: 'status' },
      turnDots,
      span('ks-status__label is-shimmer', t('picking') + '…'))
  }
  const person = room.people.find(b => b.tag === cur.tag)
  const name = person?.name || cur.tag
  const source = person?.host !== 'local' && person?.label
  const remote = source && source !== 'local'
  const waiting = !['working','sending'].includes(cur.state)
  const labels = {needs:'needs', queued:'inQueue', host:'waitingHost', paused:'paused', quota:'quota', sending:'sending'}
  const resume = cur.state === 'quota' && cur.continuesAt ? ' · ' + new Date(cur.continuesAt).toLocaleString() : ''
  const statusText = t(labels[cur.state] || 'turnWorking') + resume
  const tokensText = formatTurnTokens(cur.tokens)
  const dotState = ui.states.get(cur.tag) || (waiting ? 'waiting' : 'working')
  const sep = () => h('i', { 'aria-hidden': 'true' }, '·')

  return h('article', { key: 'live-turn', class: 'msg live-turn' },
    botAvatar(person || { name }, 36, dotState),
    box('grow',
      box('who',
        h('b', {}, name),
        span('', '@' + cur.tag),
        botReadings(ui, cur, person, round.token),
        remote && span('badge', icon('monitor', 12), span('clip', source))),
      liveResources(ui,cur,round.token),
      processTrace(cur,ui.composerPrefs?.thread,round.token),
      h('div', { class: 'ks-status', role: 'status' },
        waiting ? span('ks-status__attn') : turnDots,
        cur.since != null && h('time', { id: 'liveElapsed', class: 'ks-status__clock' }, formatTurnClock(cur.since)),
        cur.since != null && sep(),
        tokensText && span('ks-status__tokens', tokensText),
        tokensText && sep(),
        span('ks-status__label' + (!waiting ? ' is-shimmer' : ''), statusText),
        !waiting && room.limits?.turnTimeoutMinutes === 0 && sep(),
        !waiting && room.limits?.turnTimeoutMinutes === 0 && span('ks-status__note', t('unlimited')),
        cur.state === 'needs' && cur.sid &&
          button('goHandle', 'open', () => kettu.postMessage({ type: 'focus', room: room.id, token: round.token }), 'sm primary'))))
}

// Settings drafts, clocks and unrelated group updates do not change the transcript.
export function cachedTranscript(ui) {
  let logTree, logSignature
  return () => {
    const {room, round} = ui.data
    const local = ui.outbox.forRoom(room.id).map(({client,error,accepted}) => [client,error,accepted])
    const signature = JSON.stringify([ui.foldedResources, ui.composerPrefs, ui.data.models?.fetchedAt, room.id, room.away, room.seq, room.replyMode, room.executionMode, room.lead, room.log, room.people, room.pending, round, local, [...ui.states]])
    if (logSignature !== signature) {
      logTree = transcript(ui, room => empty(ui, room))
      logSignature = signature
    }
    return logTree
  }
}

function bottom(log) {
  // A scroll event or breakpoint redraw can arrive after reflow but before
  // ResizeObserver moves the previously pinned viewport to its new bottom.
  if (following && log.scrollTop === pinnedTop) return true
  return log.scrollHeight - log.clientHeight - log.scrollTop < 35
}

// A group of another computer that has not arrived, and why.
const awayText = {
  offline:['awayOffline','awayOfflineHint'], silent:['awaySilent','far_silent'],
  denied:['awayDenied','far_denied'], unpaired:['awayUnpaired','awayPick']
}
function away(ui, room) {
  const [heading, hint] = awayText[room.away] || ['farLoading']
  const name = room.hostName
  return h('div',{class:'state-box ks-thread__column',id:'away'},
    box(hint ? 'mark bad' : 'mark',icon(hint ? 'alert' : 'monitor',24)),
    h('h3',{},t(heading,{name})),hint && h('p',{},t(hint,{name})),
    hint && room.away !== 'unpaired' &&
      button('retry','reload',() => ui.ops.run('refresh',[{type:'open'}]),'primary',{id:'retryAway',...ui.ops.attrs('refresh')}))
}

export function transcript(ui, empty) {
  const {room} = ui.data
  if (room.away) return away(ui,room)
  const messages = room.log.concat(ui.outbox.forRoom(room.id))
  if (!messages.length || messages.every(m => m.e === 'joined')) return empty(room)
  const people = new Map(room.people.map(b => [b.key,b]))
  const tags = new Set(room.people.map(b => b.tag))
  const latest = new Map()
  for (const m of room.log) if (m.kind === 'bot') latest.set(m.author,m)
  const rows = []
  let previous
  for (const m of messages) {
    const date = new Date(m.at).toDateString()
    if (date !== previous) {
      rows.push(h('div', {class:'day',key:'day-' + date + '-' + (m.client || m.id)}, t(...day(m.at))))
      previous = date
    }
    const key = m.client ? 'c-' + m.client : 'm-' + m.id
    const person = m.author ? people.get(m.author) : null
    if (m.kind === 'system') rows.push(system(ui,m,person,key))
    else if (m.kind === 'owner') rows.push(mine(ui,m,tags,key))
    else {
      const live = person && ui.states.get(person.tag)
      const state = person && latest.get(m.author) === m && live !== 'paused' ? live : 'idle'
      rows.push(reply(ui,m,person,tags,key,state))
    }
  }
  const active = liveTurn(ui)
  if (active) rows.push(active)
  const scroll = e => {
    following = bottom(e.currentTarget)
    if (following) byId('newMessages').hidden = true
  }
  return h('div', {class:'stream',key:'stream'},
    h('div',{id:'log',key:room.id,class:'log',role:'log','aria-label':t('transcript'),onscroll:scroll},
      box('ks-thread__column',rows)),
    button('newMessages','down',() => {
      const log = byId('log')
      followBottom(log)
      byId('newMessages').hidden = true
    },'line',{id:'newMessages',hidden:true}))
}

let following = true
let pinnedTop
function followBottom(log) {
  following = true
  log.scrollTop = log.scrollHeight
  pinnedTop = log.scrollTop
}

let observer
function observe(log) {
  observer?.disconnect()
  observer = new ResizeObserver(() => {
    if (following) followBottom(log)
  })
  observer.observe(log)
  // Rewrapping a column can change the scroll height without resizing the viewport.
  observer.observe(log.firstElementChild)
}

// Capture before the layout changes, including changes to the height of the composer.
export function rememberScroll() {
  const old = byId('log')
  const follow = !old || bottom(old)
  const last = old?.firstElementChild?.lastElementChild?.renderKey
  return () => {
    const log = byId('log')
    if (!log) {
      observer?.disconnect()
      return
    }
    if (log !== old) observe(log)
    following = log !== old || follow
    if (following) {
      followBottom(log)
      byId('newMessages').hidden = true
    } else if (last !== log.firstElementChild?.lastElementChild?.renderKey) byId('newMessages').hidden = false
  }
}
