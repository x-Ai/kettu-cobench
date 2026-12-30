import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { messages as uiMessages } from '../sh.kettu/ui/i18n.js'

const manifest = JSON.parse(readFileSync('plugin.json', 'utf8'))
const mainSource = readFileSync('sh.kettu/main.js', 'utf8')

// Lightweight QuickJS-compatible host harness for running sh.kettu/main.js directly
// under node --test without external package dependencies.
function createRuntime({
  storage = {},
  bots = [
    { id: 'a', handle: 'ada', name: 'Ada', description: 'backend', agent: 'claude', model: 'claude-sonnet' },
    { id: 'b', handle: 'ben', name: 'Ben', description: 'frontend', agent: 'codex', model: 'gpt-5' }
  ],
  projects = [{ projectKey: 'proj-1', projectName: 'Demo', projectPath: '/workspace/demo' }],
  mcpServers = [
    { id: 'mcp-fs', name: 'filesystem', enabled: true },
    { id: 'mcp-db', name: 'postgres', enabled: true },
    { id: 'mcp-off', name: 'disabled-srv', enabled: false }
  ],
  sessionsEnabled = true,
  settings = { defaultExecutionMode: 'work' }
} = {}) {
  const store = new Map(Object.entries(storage).map(([k, v]) => [k, structuredClone(v)]))
  const handlers = new Map()
  const posted = []
  const remoteSent = []
  let nowMs = new Date(2026, 11, 25, 9, 5).getTime()
  let randSeq = 0

  const state = {
    bots: structuredClone(bots),
    projects: structuredClone(projects),
    mcpServers: structuredClone(mcpServers),
    settings: { ...settings },
    sessionsEnabled,
    handoffs: [],
    handoffStatus: 'running',
    handoffReply: '',
    sessionStarts: [],
    sessionSends: [],
    sessionSetAgents: [],
    sessionStops: [],
    sessionReads: [],
    sessions: new Map(),
    startSessionHandler: null,
    sendSessionHandler: null,
    setAgentHandler: null,
    readSessionHandler: null
  }

  const kettu = {
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, [])
      handlers.get(event).push(fn)
    },
    async call(method, ...args) {
      if (method === 'storage.get') return store.has(args[0]) ? structuredClone(store.get(args[0])) : null
      if (method === 'storage.set') { store.set(args[0], structuredClone(args[1])); return }
      if (method === 'storage.delete') { store.delete(args[0]); return }
      if (method === 'random.bytes') return (++randSeq).toString(16).padStart((args[0] || 12) * 2, '0')
      if (method === 'ui.postMessage') { posted.push({ message: structuredClone(args[0]), target: args[1] }); return }
      if (method === 'ui.setBadge' || method === 'views.refresh') return
      if (method === 'remote.hosts.list') return []
      if (method === 'remote.stream.send') { remoteSent.push(structuredClone(args[0])); return }
      if (method === 'settings.get') return state.settings[args[0]]
      if (method === 'workspace.projects') return structuredClone(state.projects)
      if (method === 'workspace.mcpServers') return structuredClone(state.mcpServers)
      if (method === 'sessions.list') {
        if (!state.sessionsEnabled) throw Error('Permission sessions.summary not granted')
        return [...state.sessions.values()]
      }
      if (method === 'sessions.setAgent') {
        if (!state.sessionsEnabled) throw Error('Permission sessions.control not granted')
        state.sessionSetAgents.push(structuredClone(args[0]))
        if (state.setAgentHandler) return state.setAgentHandler(args[0])
        const s = state.sessions.get(args[0].id)
        if (!s) throw Error('Session not found')
        Object.assign(s, args[0])
        return { ok: true }
      }
      if (method === 'sessions.send') {
        if (!state.sessionsEnabled) throw Error('Permission sessions.control not granted')
        state.sessionSends.push(structuredClone(args[0]))
        if (state.sendSessionHandler) return state.sendSessionHandler(args[0])
        const s = state.sessions.get(args[0].id)
        if (!s) throw Error('Session not found')
        s.prompts.push(args[0].text)
        s.status = 'running'
        return { ok: true }
      }
      if (method === 'sessions.read') {
        if (!state.sessionsEnabled) throw Error('Permission sessions.content not granted')
        state.sessionReads.push(structuredClone(args[0]))
        if (state.readSessionHandler) return state.readSessionHandler(args[0])
        const s = state.sessions.get(args[0].id)
        if (!s) throw Error('Session not found')
        return structuredClone(s.readResult || { status: s.status, seq: s.seq || 0, messages: s.messages || [] })
      }
      if (method === 'sessions.stop') {
        state.sessionStops.push(structuredClone(args[0]))
        const s = state.sessions.get(args[0].id)
        if (s) s.status = 'cancelled'
        return { ok: true }
      }
      if (method === 'tools.call') {
        const [name, input] = args
        if (name === 'list_bots') return { text: '', data: { bots: structuredClone(state.bots) } }
        if (name === 'start_session') {
          if (!state.sessionsEnabled) return { failed: true, text: 'Permission sessions.start not granted' }
          state.sessionStarts.push(structuredClone(input))
          if (state.startSessionHandler) return state.startSessionHandler(input)
          const sid = 'sess-' + state.sessionStarts.length
          state.sessions.set(sid, { id: sid, ...structuredClone(input), prompts: [input.prompt], status: 'running', seq: 0, messages: [] })
          return { text: '', data: { sessionId: sid } }
        }
        if (name === 'handoff_to_bot') {
          state.handoffs.push(structuredClone(input))
          return { text: '', data: { requestId: 'job-' + state.handoffs.length } }
        }
        if (name === 'read_bot_work') {
          return { text: '', data: { request: { id: input.requestId, botId: input.botId, status: state.handoffStatus }, reply: state.handoffReply } }
        }
        throw Error('Unexpected tool: ' + name)
      }
      throw Error('Unexpected kettu.call: ' + method)
    }
  }

  const exportsObj = {}
  const timers = new Set()
  const sandbox = {
    kettu,
    exports: exportsObj,
    Date: Object.assign(function (...a) { return a.length ? new Date(...a) : new Date(nowMs) }, {
      now: () => nowMs,
      parse: Date.parse,
      UTC: Date.UTC
    }),
    setTimeout(fn, ms) {
      const id = { fn, ms }
      timers.add(id)
      return id
    },
    clearTimeout(id) { timers.delete(id) },
    console,
    Math, JSON, Array, Object, Map, Set, WeakSet, Promise, Error, Number, String, Boolean, RegExp
  }
  sandbox.Date.prototype = Date.prototype

  const inspectTrailer = `
;exports.__test = {
  messages,
  normalizeWorkspacePath,
  isPathWithinBoundary,
  resolveMemberWorkspace,
  sanitizeToolCalls,
  executionModeToPermissionMode,
  guestView,
  fit,
  getDb: () => db,
  getCapabilities: () => ({ ...capabilities })
};`

  vm.runInNewContext(mainSource + inspectTrailer, sandbox, { filename: 'sh.kettu/main.js' })

  async function emit(event, payload) {
    const list = handlers.get(event) || []
    for (const fn of list) await fn(payload)
  }
  const last = () => posted.at(-1)?.message
  async function ui(type, fields = {}) {
    await emit('ui.message', {
      view: 'room', frame: 'one', params: {}, locale: 'zh-CN',
      message: { type, room: last()?.room?.id ?? 'home', ...fields }
    })
    return last()
  }
  async function inviteAll() {
    const page = await ui('open')
    for (const b of page.bots) await ui('invite', { key: b.key })
    return last()
  }
  const send = (text, client = 'c1') => ui('send', { text, client })
  const wake = () => emit('background.wake', { name: 'default', missed: 0, due: nowMs })
  const room = (id = 'home') => store.get('groups-v3-' + id)

  return {
    state, store, posted, remoteSent, emit, ui, inviteAll, send, wake, room, last,
    helpers: exportsObj.__test,
    advanceClock(ms) { nowMs += ms }
  }
}

test('manifest declares session/workspace permissions, events, and defaultExecutionMode setting', () => {
  const ext = manifest.extensions['sh.kettu']
  for (const perm of ['workspace.read', 'projects.paths', 'sessions.summary', 'sessions.start', 'sessions.control', 'sessions.content']) {
    assert.ok(ext.permissions.includes(perm), 'missing permission ' + perm)
  }
  assert.ok(ext.events.includes('session.turnEnded'))
  assert.ok(ext.events.includes('session.activityChanged'))
  const setting = ext.settings.find(s => s.key === 'defaultExecutionMode')
  assert.equal(setting?.default, 'work')
})

test('bilingual dictionaries in main.js and ui/i18n.js have matching placeholders and no Chinese in English', () => {
  const rt = createRuntime()
  const copy = rt.helpers.messages
  const placeholders = text => (text.match(/\{\w+\}/g) || []).sort()
  for (const [key, pair] of Object.entries(copy)) {
    assert.equal(pair.length, 2, key)
    assert.doesNotMatch(pair[1], /\p{Script=Han}/u, key)
    assert.deepEqual(placeholders(pair[0]), placeholders(pair[1]), key)
  }
  for (const key of [
    'invalid_execution_mode', 'invalid_workspace', 'workspace_out_of_bounds',
    'workspace_denied', 'workspace_fallback', 'tool_failed', 'invalid_model',
    'session_driver_degraded', 'execution_work', 'execution_discuss'
  ]) {
    assert.ok(uiMessages[key], 'missing UI i18n key: ' + key)
    assert.deepEqual(placeholders(uiMessages[key][0]), placeholders(uiMessages[key][1]), key)
    assert.doesNotMatch(uiMessages[key][1], /\p{Script=Han}/u, key)
  }
})

test('workspace path normalization, boundary check, and 4-level resolution with cross-host isolation', () => {
  const { normalizeWorkspacePath, isPathWithinBoundary, resolveMemberWorkspace } = createRuntime().helpers
  assert.equal(normalizeWorkspacePath(''), '')
  assert.equal(normalizeWorkspacePath('  /Users/dev/app/// '), '/Users/dev/app')
  assert.equal(normalizeWorkspacePath('/'), '/')
  assert.equal(normalizeWorkspacePath('C:\\\\'), 'C:\\')
  assert.equal(normalizeWorkspacePath('~/work/repo/'), '~/work/repo')
  for (const bad of ['./rel', '../escape', '/repo/../etc', '/a\u0000b', '/a\nb', '/' + 'x'.repeat(1025)]) {
    assert.throws(() => normalizeWorkspacePath(bad), err => err?.problem?.code === 'invalid_workspace')
  }
  assert.equal(isPathWithinBoundary('/repo/src/index.js', '/repo'), true)
  assert.equal(isPathWithinBoundary('/repo', '/repo'), true)
  assert.equal(isPathWithinBoundary('/repo2/src', '/repo'), false)
  assert.equal(isPathWithinBoundary('/etc/passwd', '/repo'), false)

  const room = {
    workspace: '/room/dir',
    project: { key: 'p1', name: 'P1', path: '/proj/cached' }
  }
  const snap = [{ key: 'p1', name: 'P1', path: '/proj/live' }]
  // Level 1: member workspace wins (does not follow room)
  assert.deepEqual(structuredClone(resolveMemberWorkspace(room, { host: 'local', workspace: '/member/dir' }, snap)), {
    path: '/member/dir', source: 'member', projectKey: null, followsRoom: false
  })
  // Level 2: room workspace (retains bound projectKey for metadata)
  assert.deepEqual(structuredClone(resolveMemberWorkspace(room, { host: 'local' }, snap)), {
    path: '/room/dir', source: 'room', projectKey: 'p1', followsRoom: true
  })
  // Level 3: room project (live snapshot overrides cached path)
  assert.deepEqual(structuredClone(resolveMemberWorkspace({ workspace: '', project: room.project }, { host: 'local' }, snap)), {
    path: '/proj/live', source: 'project', projectKey: 'p1', followsRoom: true
  })
  // Cross-host isolation: remote member NEVER inherits local room/project workspace
  assert.deepEqual(structuredClone(resolveMemberWorkspace(room, { host: 'peer-host' }, snap)), {
    path: null, source: 'default', projectKey: null, followsRoom: false
  })
  assert.deepEqual(structuredClone(resolveMemberWorkspace(room, { host: 'peer-host', workspace: '/remote/own' }, snap)), {
    path: '/remote/own', source: 'member', projectKey: null, followsRoom: false
  })
})

test('v1 storage migration keeps existing rooms in read-only discuss mode while new rooms default to work mode', async () => {
  const rt = createRuntime({
    storage: {
      'groups-v3': { rooms: ['legacy'], selected: 'legacy', shared: [], jobs: [] },
      'groups-v3-legacy': { id: 'legacy', title: 'Old Group', people: [], aliases: [], log: [], memory: '', active: null, pending: [], seq: 0, note: '' }
    }
  })
  const page = await rt.ui('open')
  assert.equal(page.room.id, 'legacy')
  assert.equal(page.room.executionMode, 'discuss')
  const created = await rt.ui('create', { title: 'Fresh Group', keys: [] })
  assert.equal(created.room.executionMode, 'work')
  // Toggle executionMode locally
  const toggled = await rt.ui('room_execution', { executionMode: 'discuss' })
  assert.equal(toggled.room.executionMode, 'discuss')
  const invalid = await rt.ui('room_execution', { executionMode: 'yolo' })
  assert.equal(invalid.error?.code, 'invalid_execution_mode')
})

test('session engine injects bound directory and MCP list, harvests tool summaries, and isolates traces from subsequent prompts', async () => {
  const rt = createRuntime({ sessionsEnabled: true })
  await rt.inviteAll()
  // Bind room workspace directly on persisted room state
  rt.helpers.getDb().rooms[0].workspace = '/workspace/demo'

  await rt.send('@ada @ben 检查项目目录并运行工具')
  assert.equal(rt.state.sessionStarts.length, 1)
  const firstStart = rt.state.sessionStarts[0]
  assert.equal(firstStart.project, '/workspace/demo')
  assert.equal(firstStart.mode, 'default')
  assert.equal(firstStart.model, 'claude-sonnet')
  assert.match(firstStart.prompt, /工作模式/)
  assert.match(firstStart.prompt, /\/workspace\/demo/)
  assert.match(firstStart.prompt, /filesystem、postgres/)
  assert.doesNotMatch(firstStart.prompt, /disabled-srv/)

  // Simulate session completion with 35 tool calls (should cap at 32) including one failed tool call
  const sid1 = 'sess-1'
  const manyTools = Array.from({ length: 35 }, (_, i) => ({
    name: i === 2 ? 'mcp:postgres/query' : 'read_file_' + i,
    status: i === 2 ? 'error' : 'ok',
    durationMs: 12 + i,
    detail: i === 2 ? 'connection refused' : 'ok'
  }))
  rt.state.sessions.get(sid1).readResult = {
    status: 'delivered',
    reply: '已检查目录，发现 1 个配置问题。',
    model: 'claude-sonnet',
    tools: manyTools
  }

  // Trigger session.turnEnded event (no need to wait for 3.5s poll)
  await rt.emit('session.turnEnded', { sessionId: sid1 })

  const adaMsg = rt.room().log.find(m => m.kind === 'bot' && m.tag === 'ada')
  assert.ok(adaMsg)
  assert.equal(adaMsg.model, 'claude-sonnet')
  assert.equal(adaMsg.workspace, '/workspace/demo')
  assert.equal(adaMsg.tools.length, 32)
  assert.equal(adaMsg.tools[2].name, 'mcp:postgres/query')
  assert.equal(adaMsg.tools[2].status, 'error')
  assert.equal(adaMsg.tools[2].detail, 'connection refused')

  // Advance to @ben and verify Ada's tool trace is NOT leaked into Ben's prompt/context
  await rt.wake()
  assert.equal(rt.state.sessionStarts.length, 2)
  const benStart = rt.state.sessionStarts[1]
  assert.equal(benStart.project, '/workspace/demo')
  assert.doesNotMatch(benStart.prompt, /mcp:postgres\/query|connection refused|read_file_0/)

  // Complete @ben's turn
  rt.state.sessions.get('sess-2').readResult = { status: 'delivered', reply: '前端侧已确认。' }
  await rt.emit('session.turnEnded', { sessionId: 'sess-2' })
  assert.equal(rt.last().round, null)

  // Verify guestView strips local workspace, sid, and sessionBinding
  const guest = rt.helpers.guestView(rt.room())
  assert.equal(guest.room.workspace, undefined)
  assert.equal(guest.room.people[0].sessionBinding, undefined)
  const guestAda = guest.log.find(m => m.tag === 'ada')
  assert.equal(guestAda.sid, undefined)
  assert.equal(guestAda.workspace, undefined)
  assert.equal(guestAda.tools.length, 32)
})

test('session reuse, setAgent on model change, self-heal on archived session, and sessions.stop on cancel', async () => {
  const rt = createRuntime({ sessionsEnabled: true })
  await rt.inviteAll()

  // Turn 1: creates sess-1
  await rt.send('@ada first', 'c1')
  assert.equal(rt.state.sessionStarts.length, 1)
  rt.state.sessions.get('sess-1').readResult = { status: 'delivered', reply: 'one', seq: 1 }
  await rt.emit('session.turnEnded', { sessionId: 'sess-1' })

  // Turn 2: same cwd, changed model -> reuses sess-1 via setAgent + send
  rt.helpers.getDb().rooms[0].people[0].model = 'claude-opus'
  await rt.send('@ada second', 'c2')
  assert.equal(rt.state.sessionStarts.length, 1)
  assert.equal(rt.state.sessionSetAgents.length, 1)
  assert.equal(rt.state.sessionSetAgents[0].model, 'claude-opus')
  assert.equal(rt.state.sessionSends.length, 1)
  rt.state.sessions.get('sess-1').readResult = { status: 'delivered', reply: 'two', seq: 2 }
  await rt.emit('session.turnEnded', { sessionId: 'sess-1' })

  // Turn 3: sess-1 was archived/deleted -> self-heals by recreating sess-2
  rt.state.sessions.delete('sess-1')
  await rt.send('@ada third', 'c3')
  assert.equal(rt.state.sessionStarts.length, 2)

  // Stop while running -> calls sessions.stop
  const token = rt.last().round.token
  await rt.ui('stop', { token })
  assert.equal(rt.state.sessionStops.length, 1)
  assert.equal(rt.state.sessionStops[0].id, 'sess-2')
})

test('workspace out-of-bounds, tool failure, and invalid model report clearly without aborting the round', async () => {
  const rt = createRuntime({ sessionsEnabled: true })
  await rt.inviteAll()
  rt.helpers.getDb().rooms[0].workspace = '/restricted/root'

  // 1. Out-of-bounds on Ada, success on Ben
  rt.state.startSessionHandler = input => {
    if (input.title.includes('@ada')) return { failed: true, text: 'EACCES: path is outside workspace boundary' }
    const sid = 'sess-ok-1'
    rt.state.sessions.set(sid, { id: sid, status: 'running', readResult: { status: 'delivered', reply: 'Ben completed' } })
    return { text: '', data: { sessionId: sid } }
  }
  await rt.send('@ada @ben check files', 'oob')
  // Ada failed with workspace_out_of_bounds, round stays alive for Ben
  const oobLog = rt.room().log.find(m => m.e === 'unfinished' && m.a?.tag === 'ada')
  assert.equal(oobLog?.a?.reason, 'workspace_out_of_bounds')
  assert.equal(oobLog?.a?.path, '/restricted/root')
  assert.ok(rt.last().round) // Round NOT aborted!
  await rt.wake()
  await rt.emit('session.turnEnded', { sessionId: 'sess-ok-1' })
  assert.equal(rt.room().log.at(-1).text, 'Ben completed')
  assert.equal(rt.last().round, null)

  // 2. Tool failure during execution on Ada, round still advances to Ben
  rt.state.startSessionHandler = input => {
    const sid = input.title.includes('@ada') ? 'sess-tool-fail' : 'sess-tool-ok'
    rt.state.sessions.set(sid, {
      id: sid, status: 'running',
      readResult: input.title.includes('@ada')
        ? { status: 'failed', error: 'MCP server crash: exit code 1' }
        : { status: 'delivered', reply: 'Ben still works' }
    })
    return { text: '', data: { sessionId: sid } }
  }
  rt.helpers.getDb().rooms[0].people.forEach(p => { p.sessionBinding = null })
  await rt.send('@ada @ben run mcp', 'tool-err')
  await rt.emit('session.turnEnded', { sessionId: 'sess-tool-fail' })
  const toolFailLog = rt.room().log.filter(m => m.e === 'unfinished').at(-1)
  assert.equal(toolFailLog.a.reason, 'tool_failed')
  assert.match(toolFailLog.a.detail, /MCP server crash/)
  await rt.wake()
  await rt.emit('session.turnEnded', { sessionId: 'sess-tool-ok' })
  assert.equal(rt.room().log.at(-1).text, 'Ben still works')
  assert.equal(rt.last().round, null)

  // 3. Invalid model on Ada fails clearly without silent swap, round still advances to Ben
  rt.helpers.getDb().rooms[0].people.forEach(p => { p.sessionBinding = null })
  rt.helpers.getDb().rooms[0].people[0].model = 'nonexistent-model-x'
  rt.state.startSessionHandler = input => {
    if (input.title.includes('@ada')) return { failed: true, text: 'Invalid model: nonexistent-model-x' }
    const sid = 'sess-model-ok'
    rt.state.sessions.set(sid, { id: sid, status: 'running', readResult: { status: 'delivered', reply: 'Ben after invalid model' } })
    return { text: '', data: { sessionId: sid } }
  }
  await rt.send('@ada @ben test model', 'model-err')
  const modelFailLog = rt.room().log.filter(m => m.e === 'unfinished').at(-1)
  assert.equal(modelFailLog.a.reason, 'invalid_model')
  assert.equal(modelFailLog.a.model, 'nonexistent-model-x')
  await rt.wake()
  await rt.emit('session.turnEnded', { sessionId: 'sess-model-ok' })
  assert.equal(rt.room().log.at(-1).text, 'Ben after invalid model')
  assert.equal(rt.last().round, null)
})

test('missing bound directory falls back once to default directory with deduplicated notice', async () => {
  const rt = createRuntime({ sessionsEnabled: true })
  await rt.inviteAll()
  rt.helpers.getDb().rooms[0].workspace = '/nonexistent/dir'

  let calls = 0
  rt.state.startSessionHandler = input => {
    calls++
    if (input.project === '/nonexistent/dir') return { failed: true, text: 'ENOENT: directory not found' }
    const sid = 'sess-fallback'
    rt.state.sessions.set(sid, { id: sid, status: 'running', readResult: { status: 'delivered', reply: 'Ran in default dir' } })
    return { text: '', data: { sessionId: sid } }
  }
  await rt.send('@ada inspect', 'fb')
  assert.equal(calls, 2)
  assert.ok(rt.room().log.some(m => m.e === 'workspace_fallback' && m.a?.path === '/nonexistent/dir'))
  await rt.emit('session.turnEnded', { sessionId: 'sess-fallback' })
  assert.equal(rt.room().log.at(-1).text, 'Ran in default dir')
})

test('missing session permissions gracefully degrade to handoff engine, and cross-host ask stays read-only', async () => {
  const rt = createRuntime({ sessionsEnabled: false })
  await rt.inviteAll()
  assert.equal(rt.helpers.getCapabilities().canDriveSessions, false)

  // Local work mode degrades to handoff_to_bot with mode: 'default'
  await rt.send('@ada run local', 'deg1')
  assert.equal(rt.state.handoffs.length, 1)
  assert.equal(rt.state.handoffs[0].mode, 'default')
  rt.state.handoffStatus = 'delivered'
  rt.state.handoffReply = 'Local handoff ok'
  await rt.wake()
  assert.equal(rt.room().log.at(-1).text, 'Local handoff ok')

  // Cross-host ask ALWAYS runs with mode: 'read-only'
  rt.helpers.getDb().shared.push({ host: 'peer-x', id: 'a' })
  await rt.emit('remote.message', {
    channel: 'botgroups-v3',
    fromHostId: 'peer-x',
    payload: { op: 'ask', key: '0123456789abcdef01234567', id: 'a', body: { text: 'remote q', contextSummary: '[]' } }
  })
  assert.equal(rt.state.handoffs.length, 2)
  assert.equal(rt.state.handoffs[1].mode, 'read-only')
})
