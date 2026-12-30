import assert from 'node:assert/strict'
import { loadPlugin } from '@kettuai/plugin-api/testing'

export const bots = [
  { id: 'a', handle: 'ada', name: 'Ada', description: 'database', mainSessionId: 'ada-chat' },
  { id: 'b', handle: 'ben', name: 'Ben', description: 'frontend' },
  { id: 'c', handle: 'cy', name: 'Cy', description: 'testing' }
]

export function world({groups, sessionsEnabled = false, ...options} = {}) {
  const state = {
    bots: structuredClone(bots), hosts: [], status: 'running', reply: '', handoffs: [],
    projects: [], agents: [], providers: [], settings: {}, addedProjects: [],
    mcpServers: [], sessions: new Map(), sessionStarts: [], sessionSends: [],
    sessionSetAgents: [], sessionStops: [], sessionTools: [], sessionError: null,
    sessionsEnabled
  }
  const plugin = loadPlugin('.', {
    openPages: 1,
    now: new Date(2026, 11, 25, 9, 5).getTime(),
    remoteHosts: () => state.hosts,
    workspaceProjects: () => state.projects,
    workspaceAgents: () => state.agents,
    providersList: () => state.providers,
    settingsGet: key => state.settings[key],
    projectsAdd(input) {
      state.addedProjects.push(input)
      if (state.projectAddResult) return state.projectAddResult
      const key = 'proj-' + state.addedProjects.length
      const name = input.path.split(/[\\/]/).filter(Boolean).pop() || key
      const proj = { key, name, path: input.path }
      if (!state.projects.some(p => p.path === input.path)) state.projects.push(proj)
      return { status: 'added', project: proj }
    },
    toolsCall({ name, input }) {
      if (name === 'list_bots') return { text: '', data: { bots: state.bots } }
      if (name === 'start_session') {
        if (!state.sessionsEnabled) return { failed: true, text: 'Permission sessions.start not granted' }
        state.sessionStarts.push(input)
        if (state.startSessionError) {
          const err = typeof state.startSessionError === 'function' ? state.startSessionError(input) : state.startSessionError
          if (err) return { failed: true, text: err }
        }
        const sid = 'sess-' + state.sessionStarts.length
        state.sessions.set(sid, { id: sid, ...input, status: state.status })
        return { text: '', data: { sessionId: sid } }
      }
      if (name === 'handoff_to_bot') {
        state.handoffs.push(input)
        if (state.refusal) return { failed: true, text: state.refusal }
        return { text: '', data: { requestId: 'job-' + state.handoffs.length } }
      }
      if (name === 'read_bot_work') {
        if (state.read) return state.read(input)
        const request = { id: input.requestId, botId: input.botId, status: state.status }
        return { text: '', data: { request, reply: state.reply } }
      }
      throw Error('Unexpected tool ' + name)
    },
    ...options,
    // Unless a test asks for groups, a paired computer neither gets nor records the
    // traffic that lists and opens groups, like a version that knows only Bots and jobs.
    remoteStreamSend(entry) {
      if (!groups && ['watch','state','page'].includes(entry.payload?.op)) {
        plugin.remoteSent.splice(plugin.remoteSent.lastIndexOf(entry), 1)
        return
      }
      return options.remoteStreamSend?.(entry)
    }
  })
  const last = () => plugin.posted.at(-1).message
  async function ui(type, fields = {}, frame = 'one') {
    await plugin.emit('ui.message', {
      view: 'room', frame, params: {}, locale: 'en',
      message: { type, room: plugin.posted.at(-1)?.message.room?.id ?? 'home', ...fields }
    })
    return last()
  }
  async function invite(count = 2) {
    const { bots } = await ui('open')
    for (const bot of bots.slice(0, count)) {
      assert.equal((await ui('invite', { key: bot.key })).done, 'invite')
    }
    return last()
  }
  const send = (text, client = 'first') => ui('send', { text, client })
  const wake = () => plugin.emit('background.wake', { name: 'default', missed: 0, due: plugin.clock.now })
  const room = (id = last().room.id) => plugin.storage.get('groups-v3-' + id)
  const help = async (input, session = 'ada-chat') =>
    JSON.parse(await plugin.tool('group_help', input, {session}))
  const receive = (fromHostId, payload, channel = 'botgroups-v3') =>
    plugin.emit('remote.message', {channel, fromHostId, payload})
  async function answer(reply) {
    state.status = 'delivered'
    state.reply = reply
    await wake()
  }
  return { plugin, state, last, ui, invite, send, wake, room, help, receive, answer }
}

export function restart(w) {
  const next = world({storage: Object.fromEntries(w.plugin.storage), now: w.plugin.clock.now})
  next.state.bots = structuredClone(w.state.bots)
  return next
}

// With groups, both computers also list and open each other's groups, and know their own id.
export function pair({groups} = {}) {
  const net = {up:true}
  const pending = []
  const machines = {}
  function connect(from, to, storage) {
    const w = world({
      storage, groups,
      remoteStreamSend({hostId, channel, payload}) {
        if (!net.up) throw Error('Host is offline')
        if (hostId === to) pending.push(machines[to].receive(from, structuredClone(payload), channel))
      }
    })
    w.state.hosts = [{id:to, name:'Desk ' + to, platform:'linux', get online() { return net.up }}]
    if (groups) w.state.hosts.push({id:from, name:'Desk ' + from, platform:'linux', online:true, isSelf:true})
    machines[from] = w
    return w
  }
  const A = connect('A', 'B')
  const B = connect('B', 'A')
  B.state.bots = [{id:'r', handle:'rex', name:'Rex', description:'review', mainSessionId:'rex-chat'}]
  async function settle() {
    while (pending.length) await Promise.all(pending.splice(0))
  }
  async function share(on = true) {
    await B.ui('open')
    assert.equal((await B.ui('share', {host:'A', id:'r', on})).done, 'share')
  }
  async function join() {
    await share()
    await A.ui('scan')
    await settle()
    const rex = A.last().bots.find(b => b.host === 'B')
    assert.equal((await A.ui('invite', {key:rex.key})).done, 'invite')
    return rex
  }
  const restartA = () => connect('A', 'B', Object.fromEntries(A.plugin.storage))
  function restartB() {
    const next = connect('B', 'A', Object.fromEntries(machines.B.plugin.storage))
    next.state.bots = B.state.bots
    return next
  }
  return {A, B, net, settle, share, join, restartA, restartB}
}

export async function fullGroup(w, char) {
  w.state.bots = Array.from({length:32}, (_,i) => ({
    id:String(i), handle:'h'.repeat(30) + String(i).padStart(2,'0'),
    name:char.repeat(48), description:char.repeat(140)
  }))
  await w.invite(32)
  await w.ui('memory', {text:char.repeat(1500)})
}
