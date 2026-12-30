import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const mainSource = readFileSync('sh.kettu/main.js', 'utf8')

function createIntegratedRuntime(opts = {}) {
  const storage = new Map(Object.entries(structuredClone(opts.storage || {})))
  const settings = new Map(Object.entries(opts.settings || {}))
  const listeners = new Map()
  const posted = []
  const remoteSent = []
  const toolCalls = []
  let nowMs = opts.now ?? new Date(2026, 11, 25, 9, 5).getTime()
  let randSeq = 0

  const state = {
    bots: structuredClone(opts.bots || [
      { id: 'a', handle: 'ada', name: 'Ada', description: 'backend', agent: 'claude', model: 'claude-3-7' },
      { id: 'b', handle: 'ben', name: 'Ben', description: 'frontend', agent: 'codex', model: 'gpt-5' },
      { id: 'c', handle: 'cy', name: 'Cy', description: 'qa' }
    ]),
    hosts: structuredClone(opts.hosts || []),
    projects: structuredClone(opts.projects || [
      { key: 'proj-main', name: 'MainRepo', path: '/repo/main' }
    ]),
    agents: structuredClone(opts.agents || [
      { id: 'claude', name: 'Claude', defaultModel: 'claude-3-7', models: ['claude-3-7', 'claude-sonnet-4'] },
      { id: 'codex', name: 'Codex', defaultModel: 'gpt-5', models: ['gpt-5', 'o4-mini'] }
    ]),
    providers: structuredClone(opts.providers || [
      { id: 'anthropic', name: 'Anthropic', models: [{ id: 'claude-sonnet-4', name: 'Claude Sonnet 4' }] },
      { id: 'openai', name: 'OpenAI', models: [{ id: 'gpt-5', name: 'GPT-5' }, { id: 'o4-mini', name: 'o4-mini' }] }
    ]),
    mcpServers: structuredClone(opts.mcpServers || [
      { id: 'mcp-pg', name: 'postgres', enabled: true },
      { id: 'mcp-off', name: 'disabled-mcp', enabled: false }
    ]),
    sessionsEnabled: opts.sessionsEnabled ?? true,
    sessions: new Map(),
    sessionStarts: [],
    sessionSends: [],
    sessionSetAgents: [],
    sessionStops: [],
    handoffs: [],
    addedProjects: [],
    startSessionHandler: null,
    readSessionHandler: null,
    stopSessionHandler: null,
    settingsGetFails: false
  }

  const kettu = {
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, [])
      listeners.get(event).push(fn)
    },
    async call(method, ...args) {
      if (method === 'storage.get') return storage.has(args[0]) ? structuredClone(storage.get(args[0])) : null
      if (method === 'storage.set') { storage.set(args[0], structuredClone(args[1])); return }
      if (method === 'storage.delete') { storage.delete(args[0]); return }
      if (method === 'random.bytes') return (++randSeq).toString(16).padStart(24, '0')
      if (method === 'crypto.sha256') return { hex: createHash('sha256').update(args[0].data).digest('hex') }
      if (method === 'ui.postMessage') { posted.push({ message: structuredClone(args[0]), target: args[1] }); return }
      if (method === 'ui.setBadge' || method === 'views.refresh') return
      if (method === 'remote.hosts.list') return structuredClone(state.hosts)
      if (method === 'remote.stream.send') { remoteSent.push(structuredClone(args[0])); return }
      if (method === 'settings.get') {
        if (state.settingsGetFails) throw Error('settings unavailable')
        return settings.has(args[0]) ? settings.get(args[0]) : undefined
      }
      if (method === 'workspace.projects') return structuredClone(state.projects)
      if (method === 'workspace.agents') return structuredClone(state.agents)
      if (method === 'providers.list') return structuredClone(state.providers)
      if (method === 'workspace.mcpServers') return structuredClone(state.mcpServers)
      if (method === 'projects.add') {
        state.addedProjects.push(structuredClone(args[0]))
        const path = args[0].path
        const name = path.split(/[\\/]/).filter(Boolean).pop() || 'proj'
        const proj = { key: 'proj-added-' + state.addedProjects.length, name, path }
        if (!state.projects.some(p => p.path === path)) state.projects.push(proj)
        return { status: 'added', project: proj }
      }
      if (method === 'sessions.list') {
        if (!state.sessionsEnabled) throw Error('Permission sessions.summary not granted')
        return [...state.sessions.values()]
      }
      if (method === 'sessions.setAgent') {
        if (!state.sessionsEnabled) throw Error('Permission sessions.control not granted')
        state.sessionSetAgents.push(structuredClone(args[0]))
        const s = state.sessions.get(args[0].id)
        if (!s) throw Error('Session not found')
        Object.assign(s, args[0])
        return { ok: true }
      }
      if (method === 'sessions.send') {
        if (!state.sessionsEnabled) throw Error('Permission sessions.control not granted')
        state.sessionSends.push(structuredClone(args[0]))
        const s = state.sessions.get(args[0].id)
        if (!s) throw Error('Session not found')
        s.status = 'running'
        s.lastPrompt = args[0].text
        return { ok: true }
      }
      if (method === 'sessions.read') {
        if (!state.sessionsEnabled) throw Error('Permission sessions.content not granted')
        if (state.readSessionHandler) return state.readSessionHandler(args[0])
        const s = state.sessions.get(args[0].id)
        if (!s) throw Error('Session not found')
        return {
          status: s.status,
          seq: s.seq || 0,
          reply: s.reply || '',
          model: s.model,
          tools: s.tools || []
        }
      }
      if (method === 'sessions.stop') {
        state.sessionStops.push(args[0].id)
        if (state.stopSessionHandler) return state.stopSessionHandler(args[0])
        const s = state.sessions.get(args[0].id)
        if (s) s.status = 'cancelled'
        return { stopped: true }
      }
      if (method === 'tools.call') {
        const [name, input] = args
        toolCalls.push({ name, input: structuredClone(input) })
        if (name === 'list_bots') return { text: '', data: { bots: structuredClone(state.bots) } }
        if (name === 'start_session') {
          if (!state.sessionsEnabled) return { failed: true, text: 'Permission sessions.start not granted' }
          state.sessionStarts.push(structuredClone(input))
          if (state.startSessionHandler) return state.startSessionHandler(input)
          const sid = 'sess-' + state.sessionStarts.length
          state.sessions.set(sid, { id: sid, ...structuredClone(input), status: 'running', seq: 0, reply: '', tools: [] })
          return { text: '', data: { sessionId: sid } }
        }
        if (name === 'handoff_to_bot') {
          state.handoffs.push(structuredClone(input))
          return { text: '', data: { requestId: 'req-' + state.handoffs.length } }
        }
        if (name === 'read_bot_work') {
          return { text: '', data: { request: { id: input.requestId, botId: input.botId, status: 'running' }, reply: '' } }
        }
        throw Error('Unexpected tool: ' + name)
      }
      throw Error('Unexpected kettu.call: ' + method)
    }
  }

  class FakeDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(nowMs)
      else super(...args)
    }
    static now() { return nowMs }
  }

  const sandbox = {
    kettu,
    exports: {},
    Date: FakeDate,
    setTimeout: () => 1,
    clearTimeout: () => {},
    console
  }
  vm.createContext(sandbox)
  vm.runInContext(mainSource, sandbox, { filename: 'sh.kettu/main.js' })

  async function emit(event, payload) {
    const fns = listeners.get(event) || []
    let result
    for (const fn of fns) result = await fn(payload)
    return result
  }
  const last = () => posted.at(-1)?.message
  async function ui(type, fields = {}, frame = 'f1') {
    await emit('ui.message', {
      view: 'room', frame, params: {}, locale: 'zh-CN',
      message: { type, room: last()?.room?.id ?? 'home', ...fields }
    })
    return last()
  }
  const wake = () => emit('background.wake', { name: 'default', missed: 0, due: nowMs })
  const advanceTime = ms => { nowMs += ms }
  const room = (id = last()?.room?.id) => storage.get('groups-v3-' + id)

  return { state, storage, settings, posted, remoteSent, toolCalls, emit, ui, wake, advanceTime, last, room, sandbox }
}

test('E2E: project binding + 4-level workspace + independent models + session tools/MCP isolation', async () => {
  const rt = createIntegratedRuntime({
    settings: {
      defaultExecutionMode: 'work',
      defaultMaxRounds: 4,
      defaultMaxMessages: 12,
      defaultTurnTimeoutMinutes: 15
    }
  })

  // Open via project menu slot (Channel A)
  const slotRes = await rt.emit('slot.run', {
    slot: 'project-group',
    project: { key: 'proj-main', name: 'MainRepo', path: '/repo/main' }
  })
  assert.equal(slotRes?.open?.view, 'room')

  let msg = await rt.ui('open')
  assert.equal(msg.room.project.key, 'proj-main')
  assert.equal(msg.room.executionMode, 'work')
  assert.deepEqual(msg.room.limits, { maxRounds: 4, maxMessages: 12, turnTimeoutMinutes: 15 })

  const adaKey = msg.bots.find(b => b.handle === 'ada').key
  const benKey = msg.bots.find(b => b.handle === 'ben').key
  await rt.ui('invite', { key: adaKey })
  await rt.ui('invite', { key: benKey })

  // Ada gets dedicated workspace + independent model + effort; Ben follows project & Bot default
  await rt.ui('member_config', {
    key: adaKey,
    workspace: '/repo/backend/',
    model: 'claude-sonnet-4',
    effort: 'high'
  })

  // Verify update_bot is never invoked
  assert.equal(rt.toolCalls.some(c => c.name === 'update_bot'), false)

  // Send @all
  await rt.ui('send', { text: '@all check build and schema', client: 'c1' })
  assert.equal(rt.state.sessionStarts.length, 1)
  assert.equal(rt.state.sessionStarts[0].project, '/repo/backend')
  assert.equal(rt.state.sessionStarts[0].model, 'claude-sonnet-4')
  assert.equal(rt.state.sessionStarts[0].effort, 'high')
  assert.equal(rt.state.sessionStarts[0].mode, 'default')
  assert.match(rt.state.sessionStarts[0].prompt, /\/repo\/backend/)
  assert.match(rt.state.sessionStarts[0].prompt, /postgres/)
  assert.doesNotMatch(rt.state.sessionStarts[0].prompt, /disabled-mcp/)

  // Ada delivers with tool + MCP call summary
  const s1 = rt.state.sessions.get('sess-1')
  s1.status = 'delivered'
  s1.reply = 'Backend schema verified.'
  s1.tools = [
    { name: 'read_file', status: 'ok', durationMs: 12 },
    { name: 'mcp:postgres/query', status: 'ok', durationMs: 45 }
  ]
  await rt.emit('session.turnEnded', { sessionId: 'sess-1' })

  // Advance to Ben
  await rt.wake()
  assert.equal(rt.state.sessionStarts.length, 2)
  assert.equal(rt.state.sessionStarts[1].project, '/repo/main')
  assert.equal(rt.state.sessionStarts[1].model, 'gpt-5')
  // Tool traces from Ada must NOT leak into Ben's prompt
  assert.doesNotMatch(rt.state.sessionStarts[1].prompt, /mcp:postgres\/query/)
  assert.doesNotMatch(rt.state.sessionStarts[1].prompt, /read_file/)

  const s2 = rt.state.sessions.get('sess-2')
  s2.status = 'delivered'
  s2.reply = 'Frontend build green.'
  await rt.emit('session.turnEnded', { sessionId: 'sess-2' })

  const stored = rt.room()
  const adaMsg = stored.log.find(m => m.tag === 'ada')
  assert.equal(adaMsg.model, 'claude-sonnet-4')
  assert.equal(adaMsg.workspace, '/repo/backend')
  assert.equal(adaMsg.tools.length, 2)

  // Override room workspace: Ben gets new session for /repo/override, Ada reuses sess-1 on /repo/backend
  await rt.ui('room_workspace', { workspace: '/repo/override' })
  await rt.ui('send', { text: '@ada ping', client: 'c2' })
  assert.equal(rt.state.sessionStarts.length, 2, 'Ada reuses existing session for unchanged member workspace')
  assert.equal(rt.state.sessionSends.length, 1)
  assert.equal(rt.state.sessionSends[0].id, 'sess-1')
  s1.status = 'delivered'
  s1.reply = 'Pong from backend.'
  await rt.emit('session.turnEnded', { sessionId: 'sess-1' })

  await rt.ui('send', { text: '@ben ping', client: 'c3' })
  assert.equal(rt.state.sessionStarts.length, 3, 'Ben starts a fresh session when room workspace overrides project')
  assert.equal(rt.state.sessionStarts[2].project, '/repo/override')
})

test('E2E: changing model calls setAgent on reused session, clearing model starts fresh session', async () => {
  const rt = createIntegratedRuntime({
    bots: [{ id: 'a', handle: 'ada', name: 'Ada', description: 'backend' }]
  })
  const open = await rt.ui('open')
  const adaKey = open.bots[0].key
  await rt.ui('invite', { key: adaKey })
  await rt.ui('member_config', { key: adaKey, model: 'claude-sonnet-4' })

  await rt.ui('send', { text: '@ada turn 1', client: 'c1' })
  assert.equal(rt.state.sessionStarts.length, 1)
  assert.equal(rt.state.sessionStarts[0].model, 'claude-sonnet-4')
  rt.state.sessions.get('sess-1').status = 'delivered'
  rt.state.sessions.get('sess-1').reply = 'done 1'
  await rt.emit('session.turnEnded', { sessionId: 'sess-1' })

  // Switch to another explicit model -> reuse sess-1 + setAgent
  await rt.ui('member_config', { key: adaKey, model: 'o4-mini' })
  await rt.ui('send', { text: '@ada turn 2', client: 'c2' })
  assert.equal(rt.state.sessionStarts.length, 1)
  assert.equal(rt.state.sessionSetAgents.length, 1)
  assert.equal(rt.state.sessionSetAgents[0].model, 'o4-mini')
  rt.state.sessions.get('sess-1').status = 'delivered'
  rt.state.sessions.get('sess-1').reply = 'done 2'
  await rt.emit('session.turnEnded', { sessionId: 'sess-1' })

  // Clear model override back to default -> must start fresh session instead of keeping stale o4-mini
  await rt.ui('member_config', { key: adaKey, model: null })
  await rt.ui('send', { text: '@ada turn 3', client: 'c3' })
  assert.equal(rt.state.sessionStarts.length, 2)
  assert.equal(rt.state.sessionStarts[1].model, undefined)
})

test('E2E: session-engine turnTimeoutMinutes (positive aborts via sessions.stop & continues; 0 never times out)', async () => {
  const rt = createIntegratedRuntime()
  const open = await rt.ui('open')
  await rt.ui('invite', { key: open.bots[0].key })
  await rt.ui('invite', { key: open.bots[1].key })

  // 1. Positive timeout = 2 minutes
  await rt.ui('room_limits', { limits: { turnTimeoutMinutes: 2 } })
  await rt.ui('send', { text: '@all audit repo', client: 'c1' })
  assert.equal(rt.state.sessionStarts.length, 1)

  // Advance past 2 minutes -> Ada is aborted via sessions.stop
  rt.advanceTime(2 * 60000 + 1000)
  await rt.wake()
  assert.deepEqual(rt.state.sessionStops, ['sess-1'])
  const timeoutNotice = rt.room().log.find(m => m.e === 'unfinished' && m.a?.reason === 'turn_deadline_exceeded')
  assert.ok(timeoutNotice)

  // Next wake advances to Ben who completes normally
  await rt.wake()
  assert.equal(rt.state.sessionStarts.length, 2)
  rt.state.sessions.get('sess-2').status = 'delivered'
  rt.state.sessions.get('sess-2').reply = 'Ben completed.'
  await rt.emit('session.turnEnded', { sessionId: 'sess-2' })
  assert.equal(rt.room().active, null)

  // 2. Unlimited timeout = 0 minutes (Ada reuses sess-1 via sessions.send)
  await rt.ui('room_limits', { limits: { turnTimeoutMinutes: 0 } })
  await rt.ui('send', { text: '@ada long task', client: 'c2' })
  assert.equal(rt.state.sessionSends.length, 1)
  assert.equal(rt.state.sessionSends[0].id, 'sess-1')
  rt.advanceTime(45 * 60000)
  await rt.wake()
  assert.equal(rt.state.sessionStops.length, 1, '0 timeout must not stop long-running session')
  assert.ok(rt.room().active, 'turn stays active after 45m when timeout is 0')

  rt.state.sessions.get('sess-1').status = 'delivered'
  rt.state.sessions.get('sess-1').reply = 'Long task finished.'
  await rt.emit('session.turnEnded', { sessionId: 'sess-1' })
  assert.equal(rt.room().active, null)
})

test('E2E: maxMessages emits message_limit_reached only once when handoff and queue both hit cap', async () => {
  const rt = createIntegratedRuntime()
  const open = await rt.ui('open')
  await rt.ui('invite', { key: open.bots[0].key })
  await rt.ui('invite', { key: open.bots[1].key })
  await rt.ui('invite', { key: open.bots[2].key })
  await rt.ui('room_limits', { limits: { maxMessages: 1, maxRounds: 3 } })

  await rt.ui('send', { text: '@all review', client: 'c1' })
  const s1 = rt.state.sessions.get('sess-1')
  s1.status = 'delivered'
  s1.reply = 'Need Cy to check.\n@cy please verify tests?'
  await rt.emit('session.turnEnded', { sessionId: 'sess-1' })

  const limitNotices = rt.room().log.filter(m => m.e === 'message_limit_reached')
  assert.equal(limitNotices.length, 1, 'should not emit duplicate message_limit_reached notices')
  assert.equal(rt.room().active, null)
})

test('E2E: clear history and delete room stop active session turn', async () => {
  const rt = createIntegratedRuntime()
  const open = await rt.ui('open')
  await rt.ui('invite', { key: open.bots[0].key })

  await rt.ui('send', { text: '@ada running', client: 'c1' })
  assert.equal(rt.state.sessionStarts.length, 1)
  await rt.ui('clear', { confirmed: true })
  assert.deepEqual(rt.state.sessionStops, ['sess-1'])

  await rt.ui('send', { text: '@ada running again', client: 'c2' })
  assert.equal(rt.state.sessionStarts.length, 2)
  await rt.ui('delete', { confirmed: true })
  assert.deepEqual(rt.state.sessionStops, ['sess-1', 'sess-2'])
})

test('E2E: add_project_and_create forwards executionMode/limits and settings.changed drives workspace.changed auto-create', async () => {
  const rt = createIntegratedRuntime({
    settings: { autoCreateForNewProject: false, defaultExecutionMode: 'work' }
  })
  await rt.ui('open')

  await rt.ui('add_project_and_create', {
    path: '/repo/new-svc',
    title: 'New Svc',
    executionMode: 'discuss',
    limits: { maxRounds: 5, maxMessages: 25, turnTimeoutMinutes: 0 }
  })
  const created = rt.room()
  assert.equal(created.project.path, '/repo/new-svc')
  assert.equal(created.executionMode, 'discuss')
  assert.deepEqual(created.limits, { maxRounds: 5, maxMessages: 25, turnTimeoutMinutes: 0 })

  // Enable autoCreateForNewProject via settings.changed even if settings.get fails
  rt.state.settingsGetFails = true
  await rt.emit('settings.changed', { key: 'autoCreateForNewProject', value: true })
  rt.state.projects.push({ key: 'proj-auto', name: 'AutoProj', path: '/repo/auto' })
  await rt.emit('workspace.changed', { lists: ['projects'] })

  const autoRoom = rt.last().groups.find(g => g.title === 'AutoProj')
  assert.ok(autoRoom, 'new project auto-created a room using cached setting')
})

test('E2E: cross-host guestView strips sensitive local fields and guestAct enforces remote boundaries', async () => {
  const rt = createIntegratedRuntime({
    hosts: [{ id: 'peer-1', name: 'Peer Mac', online: true }]
  })
  const open = await rt.ui('open')
  await rt.ui('invite', { key: open.bots[0].key })
  await rt.ui('room_workspace', { projectKey: 'proj-main', workspace: '/repo/secret-path' })
  await rt.ui('member_config', { key: open.bots[0].key, workspace: '/repo/ada-private', model: 'claude-sonnet-4' })

  await rt.ui('send', { text: '@ada check', client: 'c1' })
  const s1 = rt.state.sessions.get('sess-1')
  s1.status = 'delivered'
  s1.reply = 'Checked.'
  s1.tools = [{ name: 'read_file', status: 'ok', durationMs: 5 }]
  await rt.emit('session.turnEnded', { sessionId: 'sess-1' })

  // Peer watches the room
  await rt.emit('remote.message', {
    channel: 'botgroups-v3',
    fromHostId: 'peer-1',
    payload: { op: 'watch', room: 'home', have: {} }
  })

  const stateMsg = rt.remoteSent.find(m => m.payload?.op === 'state' && m.payload?.view)
  assert.ok(stateMsg)
  const guestRoom = stateMsg.payload.view.room
  assert.equal(guestRoom.projectName, 'MainRepo')
  assert.equal(guestRoom.hasProject, true)
  assert.equal(guestRoom.workspace, undefined)
  assert.equal(guestRoom.effectiveWorkspace, undefined)
  assert.equal(guestRoom.people[0].workspace, undefined)
  assert.equal(guestRoom.people[0].resolvedWorkspace, undefined)
  assert.equal(guestRoom.people[0].sessionBinding, undefined)

  const logMsg = rt.remoteSent.find(m => m.payload?.op === 'state' && Array.isArray(m.payload?.log))
  const botEntry = logMsg.payload.log.find(m => m.kind === 'bot')
  assert.equal(botEntry.sid, undefined)
  assert.equal(botEntry.workspace, undefined)
  assert.equal(botEntry.tools.length, 1)

  // Remote peer cannot escalate executionMode or modify workspace, but CAN update room_limits
  const sendGuestCmd = (key, m) => rt.emit('remote.message', {
    channel: 'botgroups-v3',
    fromHostId: 'peer-1',
    payload: { op: 'page', key, room: 'home', m, have: {} }
  })
  await sendGuestCmd('aaaaaaaaaaaaaaaaaaaaaaaa', { type: 'room_execution', executionMode: 'discuss' })
  const execReply = rt.remoteSent.find(m => m.payload?.key === 'aaaaaaaaaaaaaaaaaaaaaaaa')
  assert.equal(execReply.payload.extra.error.code, 'far_only')

  await sendGuestCmd('bbbbbbbbbbbbbbbbbbbbbbbb', { type: 'room_workspace', workspace: '/tmp/hack' })
  const wsReply = rt.remoteSent.find(m => m.payload?.key === 'bbbbbbbbbbbbbbbbbbbbbbbb')
  assert.equal(wsReply.payload.extra.error.code, 'far_only')

  await sendGuestCmd('cccccccccccccccccccccccc', { type: 'room_limits', limits: { maxRounds: 6, turnTimeoutMinutes: 0 } })
  const limReply = rt.remoteSent.find(m => m.payload?.key === 'cccccccccccccccccccccccc')
  assert.equal(limReply.payload.extra.done, 'room_limits')
  assert.equal(rt.room('home').limits.maxRounds, 6)
  assert.equal(rt.room('home').limits.turnTimeoutMinutes, 0)
})
