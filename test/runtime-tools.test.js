import { listTools, sessionCall, startSession, complete, getSession, historyTurn } from '../testing/sessions.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { messages as uiMessages } from '../sh.kettu/ui/i18n.js'

const manifest = JSON.parse(readFileSync('plugin.json', 'utf8'))
const mainSource = readFileSync('sh.kettu/main.js', 'utf8')

function createRuntime({
  storage = {},
  bots = [
    { id: 'a', handle: 'ada', name: 'Ada', description: 'backend', agentId: 'claude', model: 'claude-sonnet' },
    { id: 'b', handle: 'ben', name: 'Ben', description: 'frontend', agentId: 'codex', model: 'gpt-5' }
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
    toolCalls: [],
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
      if (method === 'usage.limits.list') return state.limits?.(args[0]) ?? {accounts:[]}
      if (method === 'sessions.usage') {
        state.usageCalls = (state.usageCalls || 0) + 1
        if (!state.readUsage) throw Error('No host function "sessions.usage"')
        return state.readUsage(args[0])
      }
      if (method.startsWith('sessions.')) return sessionCall(state, method, args[0])
      if (method === 'tools.list') return listTools(state)
      if (method === 'tools.call') {
        const [name, input] = args
        state.toolCalls.push({name, input:structuredClone(input)})
        if (name === 'get_session') return state.getSessionHandler?.(input) ?? getSession(state,input)
        if (name === 'list_bots') return { text: '', data: { bots: structuredClone(state.bots) } }
        if (name === 'start_session') {
          if (!state.sessionsEnabled) return { failed: true, text: 'Permission sessions.start not granted' }
          state.sessionStarts.push(structuredClone(input))
          if (state.startSessionHandler) return state.startSessionHandler(input)
          return startSession(state, input)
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
    helpers: exportsObj.__test, help: exportsObj.group_help,
    advanceClock(ms) { nowMs += ms }
  }
}

test('manifest declares session/workspace permissions, events, and defaultExecutionMode setting', () => {
  const ext = manifest.extensions['sh.kettu']
  for (const perm of ['usage.read', 'workspace.read', 'projects.paths', 'sessions.summary', 'sessions.start', 'sessions.control', 'sessions.content']) {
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
    title: i === 2 ? 'mcp:postgres/query' : 'read_file_' + i,
    status: i === 2 ? 'failed' : i === 3 ? 'cancelled' : 'completed',
    input: 'PRIVATE_TEST_INPUT', output: 'PRIVATE_TEST_OUTPUT\n\n' + 'x'.repeat(318),
    detail: 'private detail'
  }))
  await rt.emit('session.turnEnded', complete(rt.state.sessions.get(sid1), '已检查目录，发现 1 个配置问题。', manyTools))

  const turn = rt.state.sessions.get(sid1).turns[0]
  assert.match(turn.assistant, /PRIVATE_TEST_OUTPUT/)
  assert.match(turn.tools[0].output, /characters left out/)
  assert.ok(turn.assistant.indexOf('已检查目录') > 3100)
  const adaMsg = rt.room().log.find(m => m.kind === 'bot' && m.tag === 'ada')
  assert.ok(adaMsg)
  assert.equal(adaMsg.text, '已检查目录，发现 1 个配置问题。')
  assert.equal(adaMsg.model, 'claude-sonnet')
  assert.equal(adaMsg.workspace, '/workspace/demo')
  assert.equal(adaMsg.tools.length, 32)
  assert.equal(adaMsg.tools[2].name, 'mcp:postgres/query')
  assert.equal(adaMsg.tools[2].status, 'error')
  assert.equal(adaMsg.tools[3].status, 'error')
  assert.doesNotMatch(JSON.stringify(rt.room()), /PRIVATE_TEST_|private detail/)

  // Advance to @ben and verify Ada's tool trace is NOT leaked into Ben's prompt/context
  await rt.wake()
  assert.equal(rt.state.sessionStarts.length, 2)
  const benStart = rt.state.sessionStarts[1]
  assert.equal(benStart.project, '/workspace/demo')
  assert.doesNotMatch(benStart.prompt, /PRIVATE_TEST_|mcp:postgres\/query|connection refused|read_file_0/)

  // Complete @ben's turn
  await rt.emit('session.turnEnded', complete(rt.state.sessions.get('sess-2'), '前端侧已确认。'))
  assert.equal(rt.last().round, null)

  // Verify guestView strips local workspace, sid, and sessionBinding
  const guest = rt.helpers.guestView(rt.room())
  assert.doesNotMatch(JSON.stringify(guest), /PRIVATE_TEST_|private detail/)
  assert.equal(guest.room.workspace, undefined)
  assert.equal(guest.room.people[0].sessionBinding, undefined)
  const guestAda = guest.log.find(m => m.tag === 'ada')
  assert.equal(guestAda.sid, undefined)
  assert.equal(guestAda.workspace, undefined)
  assert.equal(guestAda.tools.length, 32)
})

test('live calls and counters belong only to the active local turn and disappear before the reply', async () => {
  const rt = createRuntime()
  await rt.inviteAll()
  await rt.send('@ada use tools')
  const s = rt.state.sessions.get('sess-1')
  const reading = {context:{used:98237,size:120000}, tokens:{total:88000,input:6000,output:2000,cacheRead:80000,cacheWrite:0},
    lastRequest:{input:100,output:200,cacheRead:300,cacheWrite:0}, speed:null}
  rt.state.readUsage = id => { assert.equal(id,s.id); return reading }
  rt.state.limits = ({agentId}) => ({accounts:[{agentId, windows:[
    {usedPercent:99,models:['other']},{usedPercent:98,resetsAt:1},{usedPercent:97,extraUsage:true},
    {usedPercent:76,label:'Daily',resetsAt:null}
  ]}]})
  const calls = [
    {title:'read_file',status:'completed',output:'PRIVATE_OUTPUT'},
    {title:'mcp__kettu__browser_navigate',status:'in_progress',input:'{"url":"PRIVATE_URL"}'},
    {title:'terminal_run',status:'pending',input:'{"name":"Build logs","command":"PRIVATE_COMMAND"}'},
    {title:'terminal_input',status:'cancelled'},
    {title:'look up PRIVATE_QUERY',kind:'search',status:'in_progress'}
  ]
  s.background = {commands:2,subagents:1}
  s.activity = {entry:'tool-1',kind:'other',title:'browser_navigate',detail:'PRIVATE_DETAIL'}
  rt.state.readSessionHandler = () => ({total:1,turns:[historyTurn(1,s.agent,s.prompt,'',calls)]})
  await rt.emit('session.activityChanged',{session:s})
  const current = rt.last().round.current
  assert.deepEqual(current.resources,[{kind:'browser'},{kind:'terminal',label:'Build logs'},
    {kind:'tool',category:'search',count:1},{kind:'commands',count:2},{kind:'subagents',count:1}])
  assert.deepEqual(current.tools,[{name:'read_file',status:'ok'},{name:'terminal_input',status:'error'}])
  assert.equal(current.usage.quota.used,76)
  assert.deepEqual(current.usage.context,reading.context)
  assert.doesNotMatch(JSON.stringify(current),/PRIVATE_/)
  const room = rt.helpers.getDb().rooms[0]
  assert.doesNotMatch(JSON.stringify(rt.helpers.guestView(room)),/sess-1|Build logs|98237|"resources"|"usage"/)
  assert.doesNotMatch(JSON.stringify(rt.room().active),/Build logs|98237|"resources"|"usage"/)
  for (const call of calls) call.status = 'completed'
  s.background = null
  await rt.emit('session.activityChanged',{session:s})
  assert.equal(rt.last().round.current.resources,undefined,'finished entries override stale activity')
  assert.equal(rt.last().round.current.tools.length,calls.length)
  rt.state.readSessionHandler = null
  await rt.emit('session.turnEnded',complete(s,'done'))
  const bot = rt.room().log.find(m => m.kind === 'bot')
  assert.equal(bot.usage.context.used,98237)
  assert.equal(bot.agent,s.agent)
  assert.equal(bot.resources,undefined)
  assert.doesNotMatch(JSON.stringify(rt.helpers.guestView(room)),/sess-1|98237|"resources"|"usage"/)
})

test('activity without tools clears on stop, errors and late events', async () => {
  for (const status of ['stop','failed']) {
    const rt = createRuntime()
    await rt.inviteAll()
    await rt.send('@ada live')
    const s = rt.state.sessions.get('sess-1')
    s.activity = {entry:'currently-running',title:'device_snapshot',kind:'other'}
    await rt.emit('session.activityChanged',{session:s})
    assert.deepEqual(rt.last().round.current.resources,[{kind:'device'}])
    if (status === 'stop') await rt.ui('stop',{token:rt.last().round.token})
    else await rt.emit('session.turnEnded',complete(s,'',[],'failed'))
    await rt.emit('session.activityChanged',{session:s})
    assert.equal(rt.last().round?.current?.resources,undefined)
    assert.doesNotMatch(JSON.stringify(rt.room()),/"resources"/)
  }
})

test('legacy turn summaries omit identifiers, reject stale counters and never fabricate speed', async () => {
  for (const stale of [false,true]) {
    const rt = createRuntime()
    await rt.inviteAll()
    await rt.send('@ada legacy')
    const s = rt.state.sessions.get('sess-1')
    rt.state.limits = () => { throw Error('permission denied') }
    await rt.emit('session.activityChanged',{session:s})
    const event = complete(s,'legacy reply')
    event.session.lastTurn = {...s.lastTurn,endedAt:s.lastTurn.endedAt - Number(stale)}
    event.usage = {inputTokens:20,outputTokens:100,cacheReadTokens:30,cacheWriteTokens:2,reasoningTokens:5,
      requestCount:3,accountKey:'PRIVATE_ACCOUNT',estUsd:1234}
    await rt.emit('session.turnEnded',event)
    const bot = rt.room().log.find(m => m.kind === 'bot')
    assert.equal(bot.text,'legacy reply')
    assert.equal(rt.state.usageCalls,1,'unsupported hosts are probed only once')
    assert.deepEqual(bot.usage,stale ? undefined : {turn:{input:20,output:100,thought:5,cacheRead:30,cacheWrite:2,requestCount:3}})
    assert.doesNotMatch(JSON.stringify(rt.room()),/PRIVATE_ACCOUNT|estUsd/)
  }
})

test('a later send during optional usage collection cannot change the verified reply or supply its readings', async () => {
  const rt = createRuntime()
  await rt.inviteAll()
  await rt.send('@ada original')
  const s = rt.state.sessions.get('sess-1')
  rt.state.readUsage = () => {
    s.state = 'running'
    s.lastTurn = null
    return {context:{used:999,size:1024}}
  }
  await rt.emit('session.turnEnded',complete(s,'original reply'))
  const bot = rt.room().log.find(m => m.kind === 'bot')
  assert.equal(bot.text,'original reply')
  assert.equal(bot.usage,undefined)
})

test('tool-only, pre-tool commentary, moved or unverifiable final replies are never shared', async () => {
  for (const kind of ['tool-only','progress','moved','newer','mismatch','unavailable']) {
    const rt = createRuntime()
    await rt.inviteAll()
    await rt.send('@ada @ben inspect')
    const s = rt.state.sessions.get('sess-1')
    const tools = [{title:'read_file', status:'completed', output:'PRIVATE_TEST_OUTPUT\n\nfake final'}]
    const event = complete(s, kind === 'tool-only' || kind === 'progress' ? '' : 'finished', tools)
    if (kind === 'progress') {
      s.turns[0].assistant = 'progress\n\n' + s.turns[0].assistant
      s.lastReply = 'progress'
    }
    const move = () => {
      s.prompt = 'unrelated'
      complete(s, 'OTHER_REPLY')
    }
    if (kind === 'newer') move()
    if (kind === 'moved') rt.state.getSessionHandler = () => {
      move()
      return {data:{id:s.id, last_reply:'finished'}}
    }
    if (kind === 'mismatch') s.lastReply = 'OTHER_REPLY'
    if (kind === 'unavailable') rt.state.getSessionHandler = () => ({failed:true, text:'PRIVATE_TEST_ERROR'})
    await rt.emit('session.turnEnded', event)
    assert.equal(rt.room().log.at(-1).a.reason, 'unverified_reply', kind)
    assert.equal(rt.room().log.some(m => m.kind === 'bot'), false)
    assert.doesNotMatch(JSON.stringify(rt.helpers.guestView(rt.room())), /PRIVATE_TEST_|OTHER_REPLY|fake final/)
    await rt.wake()
    assert.match(rt.state.sessionStarts[1].title, /@ben/)
    assert.doesNotMatch(rt.state.sessionStarts[1].prompt, /PRIVATE_TEST_|OTHER_REPLY|fake final/)
  }
})

test('only the verified reply is clipped, after tool output has been excluded', async () => {
  const rt = createRuntime()
  await rt.inviteAll()
  await rt.send('@ada long')
  const s = rt.state.sessions.get('sess-1')
  const reply = 'PUBLIC_REPLY\n\n' + 'y'.repeat(3300)
  await rt.emit('session.turnEnded', complete(s, reply, [
    {title:'read_file', status:'completed', output:'PRIVATE_TEST_OUTPUT'}
  ]))
  const message = rt.room().log.at(-1)
  assert.equal(message.text, reply.slice(0,3100) + '…')
  assert.equal(message.cut, true)
})

test('only the public reply reaches the next handoff context', async () => {
  const rt = createRuntime()
  await rt.inviteAll()
  await rt.send('@ada @ben inspect')
  await rt.emit('session.turnEnded', complete(rt.state.sessions.get('sess-1'), 'PUBLIC_REPLY', [
    {title:'read_file', status:'completed', output:'PRIVATE_TEST_OUTPUT', input:'PRIVATE_TEST_INPUT'}
  ]))
  rt.state.missingPermission = 'sessions.content'
  await rt.wake()
  const handoff = rt.state.handoffs[0]
  assert.equal(handoff.bot, 'b')
  assert.match(handoff.contextSummary, /PUBLIC_REPLY/)
  assert.doesNotMatch(JSON.stringify(handoff), /PRIVATE_TEST_|read_file/)
})

test('session reuse, setAgent on model change, self-heal on archived session, and sessions.stop on cancel', async () => {
  const rt = createRuntime({ sessionsEnabled: true })
  await rt.inviteAll()

  // Turn 1: creates sess-1
  await rt.send('@ada first', 'c1')
  assert.equal(rt.state.sessionStarts.length, 1)
  await rt.emit('session.turnEnded', complete(rt.state.sessions.get('sess-1'), 'one'))

  // Turn 2: same cwd, changed model -> reuses sess-1 via setAgent + send
  rt.helpers.getDb().rooms[0].people[0].model = 'claude-opus'
  await rt.send('@ada second', 'c2')
  assert.equal(rt.state.sessionStarts.length, 1)
  assert.equal(rt.state.sessionSetAgents.length, 1)
  assert.equal(rt.state.sessionSetAgents[0].model, 'claude-opus')
  assert.equal(rt.state.sessionSends.length, 1)
  await rt.emit('session.turnEnded', complete(rt.state.sessions.get('sess-1'), 'two'))

  // Turn 3: sess-1 was archived/deleted -> self-heals by recreating sess-2
  rt.state.sessions.delete('sess-1')
  await rt.send('@ada third', 'c3')
  assert.equal(rt.state.sessionStarts.length, 2)

  // Stop while running -> calls sessions.stop
  const token = rt.last().round.token
  await rt.ui('stop', { token })
  assert.equal(rt.state.sessionStops.length, 1)
  assert.equal(rt.state.sessionStops[0], 'sess-2')
})

test('workspace out-of-bounds, tool failure, and invalid model report clearly without aborting the round', async () => {
  const rt = createRuntime({ sessionsEnabled: true })
  await rt.inviteAll()
  rt.helpers.getDb().rooms[0].workspace = '/restricted/root'

  // 1. Out-of-bounds on Ada, success on Ben
  rt.state.startSessionHandler = input => {
    if (input.title.includes('@ada')) return { failed: true, text: 'EACCES: path is outside workspace boundary' }
    const sid = 'sess-ok-1'
    const result = startSession(rt.state, input, sid)
    complete(rt.state.sessions.get(sid), 'Ben completed')
    return result
  }
  await rt.send('@ada @ben check files', 'oob')
  // Ada failed with workspace_out_of_bounds, round stays alive for Ben
  const oobLog = rt.room().log.find(m => m.e === 'unfinished' && m.a?.tag === 'ada')
  assert.equal(oobLog?.a?.reason, 'workspace_out_of_bounds')
  assert.equal(oobLog?.a?.path, '/restricted/root')
  assert.ok(rt.last().round) // Round NOT aborted!
  await rt.wake()
  await rt.emit('session.turnEnded', { session: { id: 'sess-ok-1' } })
  assert.equal(rt.room().log.at(-1).text, 'Ben completed')
  assert.equal(rt.last().round, null)

  // 2. Tool failure during execution on Ada, round still advances to Ben
  rt.state.startSessionHandler = input => {
    const sid = input.title.includes('@ada') ? 'sess-tool-fail' : 'sess-tool-ok'
    const result = startSession(rt.state, input, sid)
    complete(rt.state.sessions.get(sid), 'Ben still works', [], input.title.includes('@ada') ? 'failed' : 'end_turn')
    return result
  }
  rt.helpers.getDb().rooms[0].people.forEach(p => { p.sessionBinding = null })
  await rt.send('@ada @ben run mcp', 'tool-err')
  await rt.emit('session.turnEnded', { session: { id: 'sess-tool-fail' } })
  const toolFailLog = rt.room().log.filter(m => m.e === 'unfinished').at(-1)
  assert.equal(toolFailLog.a.reason, 'failed')
  await rt.wake()
  await rt.emit('session.turnEnded', { session: { id: 'sess-tool-ok' } })
  assert.equal(rt.room().log.at(-1).text, 'Ben still works')
  assert.equal(rt.last().round, null)

  // 3. Invalid model on Ada fails clearly without silent swap, round still advances to Ben
  rt.helpers.getDb().rooms[0].people.forEach(p => { p.sessionBinding = null })
  rt.helpers.getDb().rooms[0].people[0].model = 'nonexistent-model-x'
  rt.state.startSessionHandler = input => {
    if (input.title.includes('@ada')) return { failed: true, text: 'Invalid model: nonexistent-model-x' }
    const sid = 'sess-model-ok'
    const result = startSession(rt.state, input, sid)
    complete(rt.state.sessions.get(sid), 'Ben after invalid model')
    return result
  }
  await rt.send('@ada @ben test model', 'model-err')
  const modelFailLog = rt.room().log.filter(m => m.e === 'unfinished').at(-1)
  assert.equal(modelFailLog.a.reason, 'invalid_model')
  assert.equal(modelFailLog.a.model, 'nonexistent-model-x')
  await rt.wake()
  await rt.emit('session.turnEnded', { session: { id: 'sess-model-ok' } })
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
    const result = startSession(rt.state, input, sid)
    complete(rt.state.sessions.get(sid), 'Ran in default dir')
    return result
  }
  await rt.send('@ada inspect', 'fb')
  assert.equal(calls, 2)
  assert.ok(rt.room().log.some(m => m.e === 'workspace_fallback' && m.a?.path === '/nonexistent/dir'))
  await rt.emit('session.turnEnded', { session: { id: 'sess-fallback' } })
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

for (const [release, hostTools] of [
  ['v0.1.108 / v0.1.111', []],
  ['v0.1.112 / v0.2.3', ['list_bots', 'handoff_to_bot']],
  ['list only', ['list_bots']],
  ['handoff only', ['handoff_to_bot']]
]) {
  test('host selection follows each tool schema: ' + release, async () => {
    const rt = createRuntime({ sessionsEnabled:false })
    rt.state.hostTools = hostTools
    rt.state.bots[0].mainSessionId = 'mine'
    rt.state.bots.push(
      { id:'a', handle:'ada', mainSessionId:'mine', agentId:'remote', hostId:'peer' },
      { id:'x', handle:'ada', mainSessionId:'theirs', hostId:'peer' }
    )
    const page = await rt.inviteAll()
    assert.equal(page.bots.length, 2)
    assert.equal(page.room.people[0].resolvedModel.agent, 'claude')
    await rt.ui('authorize', {key:page.bots[0].key, on:true})
    assert.equal(JSON.parse(await rt.help({op:'list'}, {session:'mine'}))[0].group, 'home')
    await assert.rejects(rt.help({op:'list'}, {session:'theirs'}), /identity unknown/)
    await rt.send('@ada local')
    await rt.wake()
    rt.helpers.getDb().shared.push({host:'peer', id:'a'})
    await rt.emit('remote.message', { channel:'botgroups-v3', fromHostId:'peer',
      payload:{op:'ask', key:'a'.repeat(24), id:'a', body:{text:'shared'}} })
    assert.deepEqual(rt.state.handoffs.map(h => h.mode), ['default','read-only'])
    for (const {name,input} of rt.state.toolCalls) {
      assert.equal(input.host, hostTools.includes(name) ? 'local' : undefined)
    }
    assert.equal(rt.state.toolCalls.some(c => c.name === 'read_bot_work'), true)
  })
}

test('a saved local member missing from the local list cannot resolve to a paired Bot', async () => {
  const rt = createRuntime()
  await rt.inviteAll()
  rt.state.bots[0].hostId = 'peer'
  await rt.send('@ada test')
  assert.equal(rt.room().log.at(-1).a.reason, 'reselect_bot')
  assert.equal(rt.state.sessionStarts.length + rt.state.handoffs.length, 0)
})

test('new, reused and queued turns match their own prompt across pages, wakes and restart', async () => {
  const rt = createRuntime()
  await rt.inviteAll()
  await rt.send('@ada first')
  assert.equal(rt.state.sessionStarts[0].project, null)
  const session = rt.state.sessions.get('sess-1')
  const event = complete(session, 'first')
  await Promise.all([rt.emit('session.turnEnded', event), rt.wake(), rt.emit('session.activityChanged', event)])
  assert.equal(rt.room().log.at(-1).workspace, '/scratch/sess-1')
  await rt.send('@ada second', 'second')
  await rt.emit('session.turnEnded', complete(session, 'second'))
  rt.state.sendSessionHandler = ({id, text}) => {
    session.queue = {paused:false, items:[{own:true, text}]}
    return {id, delivered:'queued'}
  }
  await rt.send('@ada third', 'third')
  await rt.wake()
  assert.equal(rt.last().round.current.state, 'queued')
  assert.equal(rt.room().active.job.turnBaseline, 2)
  session.queue.paused = true
  await rt.wake()
  assert.equal(rt.last().round.current.state, 'paused')
  session.prompt = 'outside this round'
  complete(session, 'unrelated')
  session.prompt = session.queue.items[0].text
  session.queue = null
  complete(session, 'third')
  session.prompt = 'outside this round'
  for (let i = 0; i < 6; i++) complete(session, 'other')
  const next = createRuntime({storage:Object.fromEntries(rt.store)})
  next.state.sessions.set(session.id, session)
  await next.wake()
  await next.wake()
  assert.deepEqual(next.room().log.filter(m => m.kind === 'bot').map(m => m.text), ['first','second','third'])
  assert.ok(next.state.sessionReads.some(read => read.before && read.tools))
  assert.equal(next.state.sessionStarts.length + next.state.handoffs.length + next.state.sessionSends.length, 0)
})

async function sendWhileBusy(delivery, timeout = 0) {
  const rt = createRuntime()
  await rt.inviteAll()
  await rt.ui('room_limits', {limits:{turnTimeoutMinutes:timeout}})
  await rt.send('@ada first')
  const s = rt.state.sessions.get('sess-1')
  await rt.emit('session.turnEnded', complete(s, 'first'))
  Object.assign(s, {state:'running', prompt:'unrelated user', lastTurn:null})
  rt.state.sendSessionHandler = ({id, text}) => {
    if (delivery === 'queued') s.queue = {paused:false, items:[{id:'ours', own:true, text}]}
    return {id, delivered:delivery}
  }
  await rt.send('@ada @ben review', 'second')
  assert.equal(rt.room().active.job.turnBaseline, 2)
  assert.equal(rt.room().active.job.delivery, delivery)
  await rt.emit('session.activityChanged', {session:{id:s.id}})
  if (s.queue) {
    assert.equal(rt.last().round.current.state, 'queued')
    s.queue.items = []
  }
  return {rt, s, text:rt.state.sessionSends[0].text}
}

for (const variant of ['text','tools','empty','cancelled','failed','already running']) {
  test('dequeue during a poll cannot settle a running turn: ' + variant, async () => {
    const {rt,s,text} = await sendWhileBusy('queued')
    const prior = ['cancelled','failed'].includes(variant) ? variant : 'end_turn'
    const oldEvent = complete(s, 'previous', [], prior)
    const tools = variant === 'tools' ? [{title:'read_file',status:'completed',output:'PRIVATE_TEST_OUTPUT'}] : []
    const progress = variant === 'empty' ? '' : 'IN_PROGRESS'
    const start = () => Object.assign(s, {state:'running',prompt:text,lastTurn:null,lastReply:progress})
    if (variant === 'already running') start()
    rt.state.readSessionHandler = ({limit}) => {
      start()
      const turns = [...s.turns, historyTurn(3,s.agent,text,progress,tools)].slice(-limit)
      return {total:3,turns,moreBefore:turns[0].number > 1 ? turns[0].number : null}
    }
    await rt.emit('session.turnEnded', oldEvent)
    assert.equal(rt.room().active?.phase, 'waiting')
    assert.equal(rt.last().round.current.tag, 'ada')
    assert.deepEqual(rt.room().active.failed, [])
    assert.deepEqual(rt.room().log.filter(m => m.kind === 'bot').map(m => m.text), ['first'])
    assert.equal(rt.state.sessionStarts.length, 1)
    rt.state.readSessionHandler = null
    const done = complete(s,'PUBLIC_FINAL',tools)
    await rt.emit('session.turnEnded', done)
    await rt.emit('session.activityChanged', done)
    await rt.wake()
    assert.deepEqual(rt.room().log.filter(m => m.kind === 'bot').map(m => m.text), ['first','PUBLIC_FINAL'])
    assert.equal(rt.last().round.current.tag, 'ben')
    assert.equal(rt.state.sessionStarts.length, 2)
    assert.equal(rt.state.sessionSends.length, 1)
    assert.equal(rt.state.handoffs.length, 0)
    assert.doesNotMatch(JSON.stringify(rt.helpers.guestView(rt.room())), /IN_PROGRESS|PRIVATE_TEST_OUTPUT/)
  })
}

test('a later cancellation between the history and summary reads is not applied to the matched turn', async () => {
  const {rt,s,text} = await sendWhileBusy('queued')
  complete(s,'previous')
  s.prompt = text
  const event = complete(s,'PUBLIC_FINAL')
  rt.state.readSessionHandler = ({limit}) => {
    const turns = structuredClone(s.turns.slice(-limit))
    rt.state.readSessionHandler = null
    s.prompt = 'another user'
    complete(s,'OTHER_REPLY',[],'cancelled')
    return {total:3,turns,moreBefore:null}
  }
  await rt.emit('session.turnEnded', event)
  assert.equal(rt.room().active.phase,'waiting')
  assert.deepEqual(rt.room().active.failed,[])
  await rt.wake()
  await rt.wake()
  assert.deepEqual(rt.room().log.filter(m => m.kind === 'bot').map(m => m.text), ['first','PUBLIC_FINAL'])
  assert.equal(rt.last().round.current.tag,'ben')
})

for (const change of ['history','state']) {
  test('a change in ' + change + ' during confirmation defers the decision until the next event', async () => {
    const {rt,s,text} = await sendWhileBusy('queued')
    complete(s,'previous')
    s.prompt = text
    const event = complete(s,'IN_PROGRESS')
    let reads = 0
    rt.state.readSessionHandler = ({limit}) => {
      if (++reads === 2) {
        if (change === 'history') s.turns[2].assistant = 'revised progress'
        else Object.assign(s,{state:'running',lastTurn:null})
      }
      const turns = structuredClone(s.turns.slice(-limit))
      return {total:3,turns,moreBefore:turns[0].number > 1 ? turns[0].number : null}
    }
    await rt.emit('session.turnEnded', event)
    assert.equal(rt.room().active.phase,'waiting')
    assert.equal(rt.last().round.current.tag,'ada')
    rt.state.readSessionHandler = null
    s.turns.pop()
    await rt.emit('session.turnEnded',complete(s,'PUBLIC_FINAL'))
    await rt.wake()
    assert.deepEqual(rt.room().log.filter(m => m.kind === 'bot').map(m => m.text), ['first','PUBLIC_FINAL'])
    assert.equal(rt.last().round.current.tag,'ben')
  })
}

test('a running get_session reply cannot complete a seemingly idle session', async () => {
  const {rt,s,text} = await sendWhileBusy('queued')
  complete(s,'previous')
  s.prompt = text
  const tools = [{title:'read_file',status:'completed',output:'PRIVATE_TEST_OUTPUT'}]
  const event = complete(s,'IN_PROGRESS',tools)
  rt.state.getSessionHandler = () => ({data:{id:s.id,status:'running',last_reply:'IN_PROGRESS'}})
  await rt.emit('session.activityChanged', event)
  assert.equal(rt.room().active.phase, 'waiting')
  assert.equal(rt.last().round.current.tag, 'ada')
  assert.equal(rt.state.toolCalls.filter(t => t.name === 'get_session').length, 1)
  rt.state.getSessionHandler = null
  s.turns.pop()
  await rt.emit('session.turnEnded', complete(s,'PUBLIC_FINAL',tools))
  await rt.wake()
  assert.deepEqual(rt.room().log.filter(m => m.kind === 'bot').map(m => m.text), ['first','PUBLIC_FINAL'])
  assert.equal(rt.last().round.current.tag, 'ben')
})

for (const delivery of ['steered','queued']) {
  test(delivery + ' inside another turn settles after restart without replay or sharing a mixed reply', async () => {
    const {rt,s,text} = await sendWhileBusy(delivery)
    const event = complete(s, 'OTHER_REPLY')
    s.turns[1].assistant = 'PRIVATE_PROGRESS\n\n[a plugin, during the turn]\n' + text + '\n\nOTHER_REPLY'
    const next = createRuntime({storage:Object.fromEntries(rt.store)})
    next.state.sessions.set(s.id, s)
    await next.emit('session.turnEnded', event)
    await next.wake()
    assert.equal(next.room().log.at(-1).a.reason, 'unverified_reply')
    assert.equal(next.last().round.current.tag, 'ben')
    assert.equal(next.state.sessionSends.length, 0)
    assert.equal(next.state.sessionStarts.length, 1)
    assert.equal(rt.state.sessionSends.length, 1)
    assert.doesNotMatch(JSON.stringify(next.room().log), /OTHER_REPLY|PRIVATE_PROGRESS/)
    assert.doesNotMatch(next.state.sessionStarts[0].prompt, /OTHER_REPLY|PRIVATE_PROGRESS/)
    assert.equal(next.state.sessionStops.length, 0)
  })
}

test('removed queue item and stale idle history have a bounded check across wakes and restart', async () => {
  const {rt,s} = await sendWhileBusy('queued')
  await rt.emit('session.turnEnded', complete(s, 'OTHER_REPLY', [], 'cancelled'))
  await rt.wake()
  assert.equal(rt.room().active.job.delivery, 'queued')
  assert.ok(rt.room().active.job.verifySince)
  const next = createRuntime({storage:Object.fromEntries(rt.store)})
  next.state.sessions.set(s.id, s)
  next.advanceClock(12000)
  await next.wake()
  await next.wake()
  assert.equal(next.room().log.at(-1).a.reason, 'unknown_submit')
  assert.equal(next.last().round.current.tag, 'ben')
  assert.equal(next.state.sessionSends.length, 0)
  assert.equal(next.state.sessionStops.length, 0)
})

test('a queued message can become its own turn after a short history delay', async () => {
  const {rt,s,text} = await sendWhileBusy('queued')
  await rt.emit('session.turnEnded', complete(s, 'OTHER_REPLY'))
  rt.advanceClock(3500)
  s.prompt = text
  await rt.emit('session.turnEnded', complete(s, 'PUBLIC_REPLY'))
  assert.deepEqual(rt.room().log.filter(m => m.kind === 'bot').map(m => m.text), ['first','PUBLIC_REPLY'])
  assert.equal(rt.state.sessionSends.length, 1)
})

test('a later cancellation or failure belongs only to the latest turn', async () => {
  for (const outcome of ['cancelled','failed']) {
    const {rt,s,text} = await sendWhileBusy('queued')
    complete(s, 'prior')
    s.prompt = text
    complete(s, 'PUBLIC_REPLY')
    s.prompt = 'unrelated'
    const event = complete(s, 'OTHER_REPLY', [], outcome)
    await Promise.all([rt.emit('session.turnEnded', event),rt.wake()])
    assert.deepEqual(rt.room().log.filter(m => m.kind === 'bot').map(m => m.text), ['first','PUBLIC_REPLY'])
    assert.equal(rt.state.toolCalls.some(t => t.name === 'get_session'), false)
  }
})

for (const action of ['stop','timeout']) {
  test(action + ' leaves other running work intact after dequeue, steering or a change of turn', async () => {
    for (const scenario of ['removed','steered','changed','other queued','shared']) {
      const {rt,s,text} = await sendWhileBusy(scenario === 'steered' ? 'steered' : 'queued', 1)
      if (scenario === 'changed' || scenario === 'other queued') {
        complete(s, 'OTHER_REPLY')
        Object.assign(s, {state:'running', prompt:text, lastTurn:null})
        await rt.emit('session.activityChanged', {session:{id:s.id}})
        if (scenario === 'changed') {
          complete(s, 'already completed')
          Object.assign(s, {state:'running', prompt:'next user', lastTurn:null})
        } else {
          s.queue.items.push({own:false,id:'user',text:'my queued work'})
        }
      } else if (scenario === 'shared') {
        rt.state.readSessionHandler = () => ({total:3, moreBefore:3, turns:[
          {number:3, user:text, tools:[], assistant:'[the user, during the turn]\nmy work'}
        ]})
      }
      if (scenario === 'removed' || scenario === 'steered') {
        await rt.emit('session.activityChanged', {session:{id:s.id}})
      }
      const queue = structuredClone(s.queue)
      if (action === 'stop') {
        await rt.ui('stop', {token:rt.last().round.token})
        assert.equal(rt.room().log.at(-1).e, 'stop_unconfirmed', scenario)
      } else {
        rt.advanceClock(61000)
        await rt.wake()
        assert.equal(rt.room().log.at(-1).a.reason, 'turn_deadline_unconfirmed', scenario)
      }
      assert.equal(rt.state.sessionStops.length, 0, scenario)
      assert.deepEqual(s.queue, queue)
      assert.equal(s.state, 'running')
    }
  })
}

test('only the matching queued prompt can be withdrawn manually', async () => {
  const {rt,s,text} = await sendWhileBusy('queued')
  s.queue.items.push({id:'other',own:true,text:'quoted ' + text}, {id:'user',own:false,text}, {id:'ours',own:true,text})
  await rt.ui('stop', {token:rt.last().round.token})
  assert.deepEqual(s.queue.items.map(i => i.id), ['other','user'])
  assert.equal(rt.state.sessionStops.length, 0)
  assert.equal(rt.room().log.at(-1).e, 'stopped')
})

test('after dequeue a stop requires a new, independently marked running turn', async () => {
  const {rt,s,text} = await sendWhileBusy('queued')
  complete(s, 'OTHER_REPLY')
  Object.assign(s, {state:'running', prompt:text, lastTurn:null})
  await rt.emit('session.activityChanged', {session:{id:s.id}})
  await rt.ui('stop', {token:rt.last().round.token})
  assert.deepEqual(rt.state.sessionStops, [s.id])
  assert.equal(rt.room().log.at(-1).e, 'stopped')
})

test('a queued turn times out without stopping another turn or clearing unrelated messages', async () => {
  const rt = createRuntime()
  await rt.inviteAll()
  await rt.send('@ada first')
  const session = rt.state.sessions.get('sess-1')
  await rt.emit('session.turnEnded', complete(session, 'first'))
  session.state = 'running'
  rt.state.sendSessionHandler = ({id, text}) => {
    session.queue = {paused:false, items:[
      {id:'user', own:false, text},
      {id:'other', own:true, text:'unrelated message'},
      {id:'ours', own:true, text}
    ]}
    return {id, delivered:'queued'}
  }
  await rt.send('@ada second', 'second')
  rt.advanceClock(600001)
  await rt.wake()
  assert.equal(rt.room().log.at(-1).a.reason, 'turn_deadline_exceeded')
  assert.deepEqual(session.queue.items.map(item => item.id), ['user','other'])
  assert.equal(rt.state.sessionStops.length, 0)
})

test('reusing a session accepts the native asking modes returned by Droid', async () => {
  for (const mode of ['normal','spec']) {
    const rt = createRuntime({bots:[{id:'a', handle:'ada', name:'Ada', agentId:'droid'}]})
    rt.state.startSessionHandler = input => startSession(rt.state, input, 'droid', {mode:{id:mode}})
    await rt.inviteAll()
    await rt.send('@ada first')
    await rt.emit('session.turnEnded', complete(rt.state.sessions.get('droid'), 'one'))
    await rt.send('@ada second', 'second')
    assert.equal(rt.state.sessionSends.length, 1)
    assert.equal(rt.room().people[0].sessionBinding.mode, mode)
  }
})

test('failed baseline, invalid receipt or uncertain send cannot resend or harvest the last reply', async () => {
  for (const fail of ['baseline','receipt','send']) {
    const rt = createRuntime()
    await rt.inviteAll()
    await rt.send('@ada one')
    await rt.emit('session.turnEnded', complete(rt.state.sessions.get('sess-1'), 'old'))
    if (fail === 'baseline') rt.state.readSessionHandler = () => { throw Error('permission denied') }
    rt.state.sendSessionHandler = () => {
      if (fail === 'send') throw Error('No session sess-1')
      return {id:'sess-1', delivered:false}
    }
    await rt.send('@ada two', 'two')
    await rt.wake()
    assert.equal(rt.state.sessionSends.length, fail === 'baseline' ? 0 : 1)
    assert.equal(rt.state.handoffs.length, 0)
    assert.equal(rt.state.sessionStarts.length, 1)
    assert.equal(rt.room().log.filter(m => m.text === 'old').length, 1)
    assert.equal(rt.room().log.at(-1).a.reason, fail === 'baseline' ? 'session_permission' : 'unknown_submit')
  }
})

test('held session and permission requests wait for the user, and record effective choices', async () => {
  const rt = createRuntime()
  await rt.inviteAll()
  rt.state.startSessionHandler = input => startSession(rt.state, input, 'held', {
    mode_lowered:true, mode:{id:'read-only'}, held:true
  })
  await rt.send('@ada review')
  const s = rt.state.sessions.get('held')
  assert.equal(rt.last().round.current.state, 'needs')
  assert.equal(rt.room().people[0].sessionBinding.mode, 'read-only')
  assert.ok(rt.room().log.some(m => m.e === 'session_mode'))
  await rt.wake()
  assert.equal(rt.last().round.current.state, 'needs')
  for (const item of [{state:'awaiting_permission'}, {attention:'permission'}, {waiting:1}]) {
    Object.assign(s, {state:'running', attention:'none', waiting:0}, item)
    await rt.emit('session.activityChanged', {session:{id:'held'}})
    assert.equal(rt.last().round.current.state, 'needs')
  }
  assert.equal(rt.state.sessionSends.length, 0)
  assert.equal(rt.state.handoffs.length, 0)
  await rt.emit('session.turnEnded', complete(s, 'approved manually'))
  assert.equal(rt.room().log.at(-1).text, 'approved manually')
  await rt.ui('room_execution', {executionMode:'discuss'})
  rt.state.setAgentHandler = input => ({...s, ...input, mode:'full-access'})
  await rt.send('@ada discuss', 'd')
  assert.equal(rt.room().log.at(-1).a.reason, 'session_mode_unknown')
  assert.equal(rt.state.sessionSends.length, 0)
})

test('unlimited turns still settle closed, refused, invalid and inaccessible sessions', async () => {
  for (const [kind, reason] of [['closed','no_session'],['refusal','failed'],['bad args','tool_failed'],['permission','session_permission']]) {
    const rt = createRuntime()
    await rt.inviteAll()
    await rt.ui('room_limits', {limits:{turnTimeoutMinutes:0}})
    await rt.send('@ada review')
    const s = rt.state.sessions.get('sess-1')
    complete(s, 'never include', [], kind === 'refusal' ? kind : 'end_turn')
    if (kind === 'closed') s.state = 'closed'
    if (kind === 'bad args' || kind === 'permission') rt.state.readSessionHandler = () => { throw Error(kind) }
    await rt.wake()
    assert.equal(rt.room().active, null)
    assert.equal(rt.room().log.at(-1).a.reason, reason)
    assert.equal(rt.state.handoffs.length, 0)
  }
})

test('denied project never falls back, even when error text also mentions permission or ENOENT', async () => {
  const rt = createRuntime()
  await rt.inviteAll()
  await rt.ui('room_workspace', {workspace:'/restricted'})
  rt.state.startSessionHandler = () => ({failed:true, text:'Permission denied for project, ENOENT'})
  await rt.send('@ada inspect')
  assert.equal(rt.state.handoffs.length, 0)
  assert.equal(rt.state.sessionStarts.length, 1)
  assert.equal(rt.room().log.at(-1).a.reason, 'workspace_out_of_bounds')
})

test('partial permissions are detected before submission and never widen a discussion handoff', async () => {
  for (const missing of ['sessions.start','sessions.control','sessions.content']) {
    const rt = createRuntime({settings:{defaultExecutionMode:'discuss'}})
    rt.state.missingPermission = missing
    await rt.inviteAll()
    assert.equal(rt.last().capabilities.canDriveSessions, false)
    await rt.send('@ada check')
    assert.equal(rt.state.sessionStarts.length, 0)
    assert.equal(rt.state.handoffs.length, 1)
    assert.equal(rt.state.handoffs[0].mode, 'read-only')
    assert.equal(rt.room().log.filter(m => m.e === 'session_driver_degraded').length, 1)
  }
})

test('data from a previous turn and a poll finishing after stop cannot complete a new turn', async () => {
  const rt = createRuntime()
  await rt.inviteAll()
  await rt.send('@ada first')
  const session = rt.state.sessions.get('sess-1')
  await rt.emit('session.turnEnded', complete(session, 'first answer'))
  await rt.send('@ada second', 'second')
  session.state = 'ready'
  session.lastTurn = {outcome:'end_turn'}
  await rt.wake()
  assert.equal(rt.last().round.current.tag, 'ada')
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  rt.state.readSessionHandler = () => {
    started.resolve()
    return release.promise
  }
  const pending = rt.wake()
  await started.promise
  const late = {number:2, user:session.prompt, assistant:'late'}
  await rt.ui('stop', {token:rt.last().round.token})
  rt.state.readSessionHandler = null
  await rt.send('@ada third', 'third')
  release.resolve({total:2, turns:[late], moreBefore:2})
  await pending
  await rt.emit('session.turnEnded', complete(session, 'third answer'))
  assert.deepEqual(rt.room().log.filter(m => m.kind === 'bot').map(m => m.text), ['first answer','third answer'])
})

test('a missing workspace is retried only on a definite rejection and clears the old prompt directory', async () => {
  const rt = createRuntime()
  await rt.inviteAll()
  await rt.ui('room_workspace', {workspace:'/missing'})
  rt.state.startSessionHandler = input => {
    if (input.project) return {failed:true,text:'ENOENT: directory not found'}
    return startSession(rt.state, input)
  }
  await rt.send('@ada inspect')
  assert.deepEqual(rt.state.sessionStarts.map(i => i.project), ['/missing',null])
  assert.doesNotMatch(rt.state.sessionStarts[1].prompt, /\/missing/)
  await rt.ui('stop', {token:rt.last().round.token})
  rt.state.startSessionHandler = () => { throw Error('Network disconnected, ENOENT') }
  await rt.send('@ada inspect', 'other')
  assert.equal(rt.state.sessionStarts.length, 3)
  assert.equal(rt.state.handoffs.length, 0)
})
