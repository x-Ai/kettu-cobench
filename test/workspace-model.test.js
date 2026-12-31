import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import crypto from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { messages as uiMessages } from '../sh.kettu/ui/i18n.js'
import { dialogContent } from '../sh.kettu/ui/dialogs.js'
import { infoPanel } from '../sh.kettu/ui/panel.js'
import { operations } from '../sh.kettu/ui/actions.js'

const mainSource = readFileSync('sh.kettu/main.js', 'utf8')
const manifest = JSON.parse(readFileSync('plugin.json', 'utf8'))

function createSandbox(opts = {}) {
  const storage = new Map(Object.entries(opts.storage || {}))
  const handlers = new Map()
  const posted = []
  const remoteSent = []
  const toolCalls = []
  const addedProjects = []
  let nowMs = opts.now ?? new Date(2026, 11, 25, 9, 5).getTime()
  let seq = 0

  const state = {
    bots: structuredClone(opts.bots || [
      { id: 'a', handle: 'ada', name: 'Ada', description: 'database', agent: 'codex', model: 'gpt-5', effort: 'high' },
      { id: 'b', handle: 'ben', name: 'Ben', description: 'frontend' },
      { id: 'c', handle: 'cy', name: 'Cy', description: 'testing' }
    ]),
    hosts: structuredClone(opts.hosts || []),
    projects: structuredClone(opts.projects || [
      { key: 'proj-alpha', name: 'Alpha', path: '/Users/dev/alpha' },
      { key: 'proj-beta', name: 'Beta', path: '/Users/dev/beta' }
    ]),
    agents: structuredClone(opts.agents || [
      { id: 'codex', name: 'Codex', defaultModel: 'gpt-5', models: ['gpt-5', 'gpt-5-mini'] }
    ]),
    providers: structuredClone(opts.providers || [
      { id: 'openai', name: 'OpenAI', models: [{ id: 'gpt-5', name: 'GPT-5' }, { id: 'o4-mini', name: 'o4-mini' }] },
      { id: 'anthropic', name: 'Anthropic', models: [{ id: 'claude-sonnet-4', name: 'Claude Sonnet 4' }] }
    ]),
    settings: { ...(opts.settings || {}) },
    projectsError: opts.projectsError || null,
    providersError: opts.providersError || null,
    projectAddResult: opts.projectAddResult || null,
    projectAddError: opts.projectAddError || null
  }

  const kettu = {
    on(event, fn) {
      handlers.set(event, fn)
    },
    async call(method, ...args) {
      if (method === 'storage.get') return storage.has(args[0]) ? structuredClone(storage.get(args[0])) : null
      if (method === 'storage.set') { storage.set(args[0], structuredClone(args[1])); return }
      if (method === 'storage.delete') { storage.delete(args[0]); return }
      if (method === 'random.bytes') return (++seq).toString(16).padStart(24, '0')
      if (method === 'crypto.sha256') return { hex: crypto.createHash('sha256').update(args[0].data).digest('hex') }
      if (method === 'ui.postMessage') { posted.push({ message: structuredClone(args[0]), target: args[1] }); return }
      if (method === 'ui.setBadge' || method === 'views.refresh') return
      if (method === 'remote.hosts.list') return structuredClone(state.hosts)
      if (method === 'remote.stream.send') { remoteSent.push(structuredClone(args[0])); return }
      if (method === 'workspace.projects') {
        if (state.projectsError) throw state.projectsError
        return structuredClone(state.projects)
      }
      if (method === 'workspace.agents') return structuredClone(state.agents)
      if (method === 'providers.list') {
        if (state.providersError) throw state.providersError
        return structuredClone(state.providers)
      }
      if (method === 'settings.get') return state.settings[args[0]]
      if (method === 'projects.add') {
        addedProjects.push(structuredClone(args[0]))
        if (state.projectAddError) throw state.projectAddError
        if (state.projectAddResult) return structuredClone(state.projectAddResult)
        const path = args[0].path
        const name = path.split(/[\\/]/).filter(Boolean).pop() || 'project'
        const proj = { key: 'proj-' + addedProjects.length, name, path }
        if (!state.projects.some(p => p.path === path)) state.projects.push(proj)
        return { outcome: 'added', added: true, project: { ...proj, projectKey: proj.key, projectName: name } }
      }
      if (method === 'tools.list') return {tools:['list_bots','handoff_to_bot'].map(name => ({name, inputSchema:{type:'object'}}))}
      if (method === 'tools.call') {
        const [name, input] = args
        toolCalls.push({ name, input: structuredClone(input) })
        if (name === 'list_bots') return { text: '', data: { bots: structuredClone(state.bots) } }
        if (name === 'update_bot') throw Error('update_bot must never be called')
        throw Error('Unexpected tool ' + name)
      }
      throw Error('Unexpected kettu.call: ' + method)
    }
  }

  const exportsObj = {}
  const ctx = vm.createContext({
    kettu,
    exports: exportsObj,
    Date: class extends Date { static now() { return nowMs } },
    setTimeout,
    clearTimeout,
    Promise,
    Map,
    Set,
    WeakSet,
    JSON,
    Math,
    Number,
    String,
    Array,
    Object,
    RegExp,
    Error
  })

  const extraExports = `
exports.__test = {
  normalizeWorkspacePath,
  resolveMemberWorkspace,
  normalizeMemberModelConfig,
  resolveMemberModel,
  guestView,
  messages
}
`
  vm.runInContext(mainSource + '\n' + extraExports, ctx)

  const last = () => posted.at(-1)?.message
  async function ui(type, fields = {}, frame = 'one') {
    await handlers.get('ui.message')({
      view: 'room', frame, params: {}, locale: 'en',
      message: { type, room: last()?.room?.id ?? 'home', ...fields }
    })
    return last()
  }
  async function invite(count = 2) {
    const page = await ui('open')
    for (const bot of page.bots.slice(0, count)) {
      const res = await ui('invite', { key: bot.key })
      assert.equal(res.done, 'invite')
    }
    return last()
  }
  async function emit(event, payload) {
    const res = await handlers.get(event)(payload)
    return res === undefined ? undefined : structuredClone(res)
  }

  return {
    state, storage, posted, remoteSent, toolCalls, addedProjects, last, ui, invite, emit,
    testApi: {
      ...exportsObj.__test,
      resolveMemberWorkspace: (...args) => structuredClone(exportsObj.__test.resolveMemberWorkspace(...args)),
      guestView: (...args) => structuredClone(exportsObj.__test.guestView(...args))
    }
  }
}

test('plugin.json declares required permissions, events, project slot and setting', () => {
  const ext = manifest.extensions['sh.kettu']
  for (const perm of ['workspace.read', 'projects.paths', 'projects.add', 'providers.read']) {
    assert.ok(ext.permissions.includes(perm), 'missing permission ' + perm)
  }
  assert.ok(ext.events.includes('workspace.changed'))
  const slot = ext.slots.find(s => s.id === 'project-group')
  assert.ok(slot)
  assert.equal(slot.slot, 'menu.item')
  assert.deepEqual(slot.when, { in: ['project'] })
  const setting = ext.settings.find(s => s.key === 'autoCreateForNewProject')
  assert.ok(setting)
  assert.equal(setting.type, 'boolean')
  assert.equal(setting.default, false)
})

test('bilingual dictionaries align and UI assets obey token/security rules', () => {
  const { testApi } = createSandbox()
  const fields = s => (s.match(/\{\w+\}/g) || []).sort()
  const nativeOnly = new Set(['compose_quota','sent','no_groups','create_hint','read','write','switch_group',
    'group','roster','full','replyTo','method','history','missing_message','none_available','eligible',
    'remove_confirm','target','automatic','stop_confirm','invite_hint','first_hint','next','queued','host','live','incomplete'])

  for (const [key, pair] of Object.entries(testApi.messages)) {
    assert.equal(pair.length, 2, 'script key ' + key)
    assert.ok(pair.every(v => typeof v === 'string' && v.trim()), 'script key ' + key)
    assert.deepEqual(fields(pair[0]), fields(pair[1]), 'script placeholders ' + key)
    assert.doesNotMatch(pair[1], /\p{Script=Han}/u, 'script English ' + key)
    if (!nativeOnly.has(key)) assert.ok(uiMessages[key], 'missing in ui i18n: ' + key)
  }
  for (const [key, pair] of Object.entries(uiMessages)) {
    assert.equal(pair.length, 2, 'ui key ' + key)
    assert.ok(pair.every(v => typeof v === 'string' && v.trim()), 'ui key ' + key)
    assert.deepEqual(fields(pair[0]), fields(pair[1]), 'ui placeholders ' + key)
    assert.doesNotMatch(pair[1], /\p{Script=Han}/u, 'ui English ' + key)
  }

  const dir = 'sh.kettu/ui/'
  for (const name of readdirSync(dir)) {
    const file = readFileSync(dir + name, 'utf8')
    if (name.endsWith('.css')) {
      const css = file.replace(/\/\*[\s\S]*?\*\//g, '')
      if (name !== 'bot-avatar.css') {
        assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklch|oklab|color)\s*\(/i, name)
      }
      assert.doesNotMatch(css, /(?:^|[\s:,(])(?:white|black|red|blue|orange|gray|grey|green)(?=[\s;,)])/i, name)
      assert.doesNotMatch(css, /(?:box|text)-shadow\s*:|font(?:-size)?\s*:[^;]*\dpx/i, name)
    } else if (name.endsWith('.js')) {
      assert.doesNotMatch(file, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval|new Function|DOMParser)\b/, name)
      for (const [, key] of file.matchAll(/\b(?:t|button)\('(\w+)'/g)) {
        assert.ok(uiMessages[key], `missing UI key '${key}' referenced in ${name}`)
      }
    }
  }
})

test('normalizeWorkspacePath validates and normalizes paths strictly', () => {
  const { testApi } = createSandbox()
  const norm = testApi.normalizeWorkspacePath
  assert.equal(norm(''), '')
  assert.equal(norm('   '), '')
  assert.equal(norm(null), '')
  assert.equal(norm('/Users/dev/repo/'), '/Users/dev/repo')
  assert.equal(norm('///'), '/')
  assert.equal(norm('~/work/app///'), '~/work/app')
  assert.equal(norm('~/'), '~/')
  assert.equal(norm('C:\\work\\repo\\'), 'C:\\work\\repo')
  assert.equal(norm('C:\\'), 'C:\\')
  for (const bad of ['./src', '../repo', 'relative/path', '/bad\0path', '/bad\npath', '/' + 'a'.repeat(1025)]) {
    assert.throws(() => norm(bad), e => e.problem?.code === 'invalid_workspace', String(bad))
  }
})

test('resolveMemberWorkspace follows 4-level priority and enforces cross-machine isolation', () => {
  const { testApi } = createSandbox()
  const projects = [{ key: 'proj-alpha', name: 'Alpha', path: '/live/alpha' }]
  const room = {
    project: { key: 'proj-alpha', name: 'Alpha', path: '/cached/alpha' },
    workspace: '/room/override'
  }
  const localWithOverride = { host: 'local', workspace: '/member/own' }
  const localFollow = { host: 'local', workspace: '' }
  const remoteFollow = { host: 'peer-1', workspace: '' }
  const remoteWithOverride = { host: 'peer-1', workspace: '/remote/own' }

  // 1. Member override wins
  assert.deepEqual(testApi.resolveMemberWorkspace(room, localWithOverride, projects), {
    path: '/member/own', source: 'member', projectKey: null, followsRoom: false
  })
  // 2. Room explicit workspace wins over project
  assert.deepEqual(testApi.resolveMemberWorkspace(room, localFollow, projects), {
    path: '/room/override', source: 'room', projectKey: 'proj-alpha', followsRoom: true
  })
  // 3. Project live snapshot wins over cached path when room.workspace is empty
  const roomProjOnly = { project: room.project, workspace: '' }
  assert.deepEqual(testApi.resolveMemberWorkspace(roomProjOnly, localFollow, projects), {
    path: '/live/alpha', source: 'project', projectKey: 'proj-alpha', followsRoom: true
  })
  // 3b. Project cached path fallback when project not in live snapshot
  assert.deepEqual(testApi.resolveMemberWorkspace(roomProjOnly, localFollow, []), {
    path: '/cached/alpha', source: 'project', projectKey: 'proj-alpha', followsRoom: true
  })
  // 4. Default when neither workspace nor project is set
  assert.deepEqual(testApi.resolveMemberWorkspace({ project: null, workspace: '' }, localFollow, projects), {
    path: null, source: 'default', projectKey: null, followsRoom: true
  })
  // Cross-machine boundary: remote member skips room workspace and project
  assert.deepEqual(testApi.resolveMemberWorkspace(room, remoteFollow, projects), {
    path: null, source: 'default', projectKey: null, followsRoom: false
  })
  assert.deepEqual(testApi.resolveMemberWorkspace(room, remoteWithOverride, projects), {
    path: '/remote/own', source: 'member', projectKey: null, followsRoom: false
  })
})

test('room_workspace and member_config persist workspace and independent models without update_bot', async () => {
  const s = createSandbox()
  await s.invite(2)
  const [ada, ben] = s.last().room.people

  // Initial resolved model for Ada falls back to Bot default (gpt-5 from list_bots)
  assert.deepEqual(ada.resolvedModel, { agent: 'codex', model: 'gpt-5', effort: 'high', source: 'bot' })
  assert.deepEqual(ben.resolvedModel, { agent: null, model: null, effort: null, source: 'default' })

  // Bind project to room
  const bound = await s.ui('room_workspace', { projectKey: 'proj-alpha', workspace: '' })
  assert.equal(bound.done, 'room_workspace')
  assert.equal(bound.room.project.key, 'proj-alpha')
  assert.equal(bound.room.effectiveWorkspace, '/Users/dev/alpha')
  assert.equal(bound.room.people[0].resolvedWorkspace.source, 'project')
  assert.equal(bound.room.people[0].resolvedWorkspace.path, '/Users/dev/alpha')

  // Reject invalid workspace path
  const badWs = await s.ui('room_workspace', { workspace: 'relative/bad' })
  assert.equal(badWs.error.code, 'invalid_workspace')

  // Set member-specific workspace + known model on Ben
  const cfgOk = await s.ui('member_config', {
    key: ben.key, workspace: '/Users/dev/ben-dir/', model: 'claude-sonnet-4', effort: 'medium'
  })
  assert.equal(cfgOk.done, 'member_config')
  assert.equal(cfgOk.notice, undefined)
  const benAfter = cfgOk.room.people.find(p => p.key === ben.key)
  assert.equal(benAfter.workspace, '/Users/dev/ben-dir')
  assert.equal(benAfter.model, 'claude-sonnet-4')
  assert.equal(benAfter.effort, 'medium')
  assert.equal(benAfter.resolvedWorkspace.source, 'member')
  assert.equal(benAfter.resolvedModel.source, 'member')

  // Soft validation: unknown model saves with warning notice
  const cfgWarn = await s.ui('member_config', { key: ada.key, model: 'custom/my-local-llm' })
  assert.equal(cfgWarn.done, 'member_config')
  assert.equal(cfgWarn.notice, 'model_unverified')
  assert.equal(cfgWarn.room.people.find(p => p.key === ada.key).model, 'custom/my-local-llm')

  // Hard validation: invalid model format rejected
  const cfgBad = await s.ui('member_config', { key: ada.key, model: 'bad model with spaces' })
  assert.equal(cfgBad.error.code, 'invalid_model')

  // Hard validation: invalid effort rejected
  const cfgBadEffort = await s.ui('member_config', { key: ada.key, effort: 'ultra' })
  assert.equal(cfgBadEffort.error.code, 'invalid_effort')

  // Verify update_bot was NEVER called
  assert.equal(s.toolCalls.some(c => c.name === 'update_bot'), false)

  // Verify guestView strips local workspace paths
  const rawRoom = s.storage.get('groups-v3-home')
  const gv = s.testApi.guestView(rawRoom)
  assert.equal(gv.room.projectName, 'Alpha')
  assert.equal(gv.room.hasProject, true)
  assert.equal(gv.room.workspace, undefined)
  assert.equal(gv.room.project, undefined)
  assert.equal(gv.room.people[0].workspace, undefined)
  assert.equal(gv.room.people[0].resolvedWorkspace, undefined)
  assert.equal(gv.room.people[1].model, 'claude-sonnet-4')
})

test('provider catalog failure degrades gracefully to free-text model input without warning', async () => {
  const s = createSandbox({ providersError: Error('providers unavailable'), agents: [] })
  await s.invite(1)
  const [ada] = s.last().room.people
  assert.equal(s.last().capabilities.canReadProviders, false)
  const res = await s.ui('member_config', { key: ada.key, model: 'any/custom-model' })
  assert.equal(res.done, 'member_config')
  assert.equal(res.notice, undefined)
  assert.equal(res.room.people[0].model, 'any/custom-model')
})

test('Channel A: slot.run project-group idempotently creates and reopens project rooms', async () => {
  const s = createSandbox()
  await s.ui('open')
  const first = await s.emit('slot.run', {
    slot: 'menu.item', id: 'project-group', in: 'project', locale: 'en',
    project: { projectKey: 'proj-alpha', projectName: 'Alpha', projectPath: '/Users/dev/alpha' }
  })
  assert.deepEqual(first, { open: { view: 'room' } })
  const createdRoomId = s.last().room.id
  assert.equal(s.last().room.title, 'Alpha')
  assert.equal(s.last().room.project.key, 'proj-alpha')
  assert.equal(s.last().groups.length, 2)

  // Switch back to home, then trigger slot.run again -> must reopen existing room, not duplicate
  await s.ui('pick', { id: 'home' })
  assert.equal(s.last().room.id, 'home')
  await s.emit('slot.run', {
    slot: 'menu.item', id: 'project-group', in: 'project', locale: 'en',
    project: { projectKey: 'proj-alpha', projectName: 'Alpha', projectPath: '/Users/dev/alpha' }
  })
  assert.equal(s.last().room.id, createdRoomId)
  assert.equal(s.last().groups.length, 2)
})

test('Channel B: add_project_and_create registers directory and handles declined/expired', async () => {
  const s = createSandbox()
  await s.ui('open')
  const created = await s.ui('add_project_and_create', { path: '/Users/dev/gamma/', title: 'Gamma Team' })
  assert.equal(created.done, 'add_project_and_create')
  assert.equal(s.addedProjects.length, 1)
  assert.equal(s.addedProjects[0].path, '/Users/dev/gamma')
  assert.equal(created.room.title, 'Gamma Team')
  assert.equal(created.room.project.path, '/Users/dev/gamma')

  // Declined preserves existing room and returns clear error
  s.state.projectAddResult = { outcome: 'declined', added: false, project: null }
  const declined = await s.ui('add_project_and_create', { path: '/Users/dev/delta' })
  assert.equal(declined.error.code, 'project_add_declined')

  // Expired returns clear error
  s.state.projectAddResult = { outcome: 'expired', added: false, project: null }
  const expired = await s.ui('add_project_and_create', { path: '/Users/dev/epsilon' })
  assert.equal(expired.error.code, 'project_add_expired')
})

test('Channel C: workspace.changed tracks new projects without bulk-creating for existing ones', async () => {
  // Default autoCreateForNewProject = false
  const s = createSandbox()
  await s.ui('open')
  assert.equal(s.storage.size, 0) // opening default room still does not write storage!

  // Adding a brand new project surfaces recentProjects instead of silently creating a room
  s.state.projects.push({ key: 'proj-new', name: 'NewApp', path: '/Users/dev/newapp' })
  await s.emit('workspace.changed', { lists: ['projects'] })
  assert.equal(s.last().groups.length, 1)
  assert.deepEqual(s.last().recentProjects.map(p => p.key), ['proj-new'])

  // User clicks quick action open_project_room
  const opened = await s.ui('open_project_room', { projectKey: 'proj-new' })
  assert.equal(opened.done, 'open_project_room')
  assert.equal(opened.room.title, 'NewApp')
  assert.equal(opened.recentProjects.length, 0)

  // With autoCreateForNewProject = true, new project auto-creates a bound group
  s.state.settings.autoCreateForNewProject = true
  s.state.projects.push({ key: 'proj-auto', name: 'AutoApp', path: '/Users/dev/autoapp' })
  await s.emit('workspace.changed', { lists: ['projects'] })
  assert.equal(s.last().room.title, 'AutoApp')
  assert.equal(s.last().room.project.key, 'proj-auto')
})

test('legacy v1 storage migrates cleanly to v2 without losing existing data', async () => {
  const legacyStorage = {
    'groups-v3': { rooms: ['home'], selected: 'home', shared: [], jobs: [] },
    'groups-v3-home': {
      id: 'home', title: 'Legacy Room', memory: 'notes', seq: 1, pending: [],
      people: [{ key: '["local","a"]', id: 'a', host: 'local', label: '本机', handle: 'ada', tag: 'ada', name: 'Ada', role: 'db' }],
      log: [{ id: 1, at: 1000, who: '我', text: 'hello', tag: '', kind: 'owner' }]
    }
  }
  const s = createSandbox({ storage: legacyStorage })
  const page = await s.ui('open')
  assert.equal(page.room.title, 'Legacy Room')
  assert.equal(page.room.project, null)
  assert.equal(page.room.workspace, '')
  assert.equal(page.room.people[0].resolvedWorkspace.source, 'default')
  assert.equal(page.room.people[0].resolvedModel.model, 'gpt-5')
})

test('UI dialogs and panel keep backward-compatible command shapes and support new fields', () => {
  const sent = []
  globalThis.kettu = { postMessage: m => sent.push(m) }
  try {
    const ui = {
      data: {
        room: {
          id: 'home', title: 'My group', project: null, workspace: '', effectiveWorkspace: '',
          people: [{
            key: '["local","a"]', id: 'a', host: 'local', label: '本机', tag: 'ada', name: 'Ada',
            role: 'db', state: 'ok', canAsk: false, workspace: '', agent: null, model: null, effort: null,
            resolvedWorkspace: { path: null, source: 'default', projectKey: null, followsRoom: true },
            resolvedModel: { agent: null, model: null, effort: null, source: 'default' }
          }],
          log: [], memory: '', pending: []
        },
        projects: [{ key: 'proj-alpha', name: 'Alpha', path: '/Users/dev/alpha' }],
        models: { fetchedAt: 1, agents: [], providers: [{ id: 'openai', name: 'OpenAI', models: [{ id: 'gpt-5', name: 'GPT-5' }] }] },
        capabilities: { canAddProject: true, canReadProjects: true, canReadProjectPaths: true, canReadProviders: true, canDriveSessions: true },
        bots: [{ key: '["local","a"]', id: 'a', host: 'local', handle: 'ada', name: 'Ada', role: 'db' }],
        hosts: []
      },
      info: true, tab: 'people', states: new Map(),
      draw() {}, closeSide() {}, openDialog() {}, closeDialog() {}, mention() {}
    }
    ui.ops = operations(ui)

    // Even without a project the command includes the displayed mode and limits
    ui.dialog = { type: 'create', room: 'home', query: '', name: 'Team', selected: new Map([['["local","a"]', 'Ada']]) }
    const nodes = dialogContent(ui)
    const foot = nodes.find(n => n.attrs?.key === 'footer')
    const createBtn = foot.children.at(-1)
    createBtn.attrs.onclick()
    assert.deepEqual(sent[0], { type: 'create', title: 'Team', keys: ['["local","a"]'], room: 'home',
      executionMode:'work', limits:{maxRounds:3, maxMessages:10, turnTimeoutMinutes:10} })
    ui.ops.receive({ done: 'create' })

    // Test panel renders member config and keeps role-only edit emitting {type:'role'}
    const renderPanel = infoPanel(ui)
    const tree1 = renderPanel()
    assert.ok(tree1)
  } finally {
    delete globalThis.kettu
  }
})

test('micah pack Bot avatars follow Kettu descriptor without leaking file names or packId', async () => {
  const micah = (avatarId) => ({
    kind: 'pack',
    packId: 'micah',
    avatarId,
    mode: 'fullBleed',
    file: 'avatar-idle.3127de711f47.svg',
    stateFiles: {
      idle: 'avatar-idle.3127de711f47.svg',
      working: 'avatar-working.e8b34d807a42.svg',
      needs: 'avatar-needs.08fd1d657cd1.svg',
      paused: 'avatar-paused.070cacad2b53.svg',
      done: 'avatar-done.9c51e581f4b2.svg'
    }
  })
  const w = createSandbox({
    bots: [
      { id: 'bot-1', handle: 'arbiter', name: '总评审', description: 'review', avatar: micah('leo') },
      { id: 'bot-2', handle: 'analyst', name: '代码理解与审计', description: 'audit', avatar: micah('zoe') },
      { id: 'bot-3', handle: 'other', name: 'Other', description: 'other', avatar: { kind: 'pack', packId: 'pixel-pets', avatarId: 'cat', file: 'avatar-idle.svg' } }
    ]
  })
  const page = await w.ui('open')
  assert.deepEqual(page.bots.map(b => b.avatar), [
    { kind: 'pack', pack: 'micah', avatar: 'leo' },
    { kind: 'pack', pack: 'micah', avatar: 'zoe' },
    null
  ])
  assert.doesNotMatch(JSON.stringify(page), /avatar-idle|stateFiles|rigFile|packId/)
  const invited = await w.ui('invite', { key: page.bots[0].key })
  assert.deepEqual(invited.room.people[0].avatar, { kind: 'pack', pack: 'micah', avatar: 'leo' })
  // Changing the Bot's micah avatar in Kettu updates on next open/refresh
  w.state.bots[0].avatar = micah('aria')
  const refreshed = await w.ui('open')
  assert.deepEqual(refreshed.room.people[0].avatar, { kind: 'pack', pack: 'micah', avatar: 'aria' })
})

test('only confirmed project results with a usable project can bind or change selection', async () => {
  const s = createSandbox()
  await s.ui('open')
  await s.ui('create', {title:'Keep'})
  const before = structuredClone(s.storage)
  const project = {projectKey:'registered', projectName:'Gamma', name:'Gamma', path:'/repo/gamma'}
  for (const result of [
    {outcome:'declined', added:false, project:null},
    {outcome:'expired', added:false, project:null},
    {outcome:'unknown', project}, {status:'added', project}, {},
    {outcome:'added', added:true, project:null},
    {outcome:'added', added:false, project},
    {outcome:'added', added:true, project:{...project, path:'relative'}}
  ]) {
    s.state.projectAddResult = result
    const failed = await s.ui('add_project_and_create', {path:project.path})
    assert.ok(failed.error)
    assert.deepEqual(s.storage, before)
    assert.equal(failed.room.title, 'Keep')
    assert.equal(failed.groups.length, 2)
  }
  s.state.projectAddError = Error('Permission denied')
  assert.equal((await s.ui('add_project_and_create', {path:project.path})).error.code, 'project_add_unavailable')
  assert.deepEqual(s.storage, before)
  s.state.projectAddError = null
  s.state.projectAddResult = {outcome:'already_registered', added:false, project}
  const opened = await s.ui('add_project_and_create', {path:project.path})
  assert.equal(opened.room.project.key, 'registered')
  assert.equal(opened.groups.length, 3)
})

test('a menu entry without a project context cannot be mistaken for a project key', async () => {
  const s = createSandbox()
  await s.ui('open')
  const menu = {slot:'menu.item', id:'project-group', in:'project', locale:'en'}
  assert.deepEqual(await s.emit('slot.run', {...menu, in:'session'}), {})
  assert.deepEqual(await s.emit('slot.run', {...menu, id:'other'}), {})
  await assert.rejects(s.emit('slot.run', menu), /项目/)
  await assert.rejects(s.emit('slot.run', {...menu, project:{projectKey:'bad', projectPath:'../bad'}}), /项目/)
  assert.equal(s.storage.size, 0)
})
