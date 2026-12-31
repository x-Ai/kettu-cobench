import { sessionChecks } from './sdk.js'

export function listTools(state) {
  const tools = ['list_bots','handoff_to_bot'].map(name => ({
    name, permission:'bots.manage',
    inputSchema: {type:'object', properties:state.hostTools?.includes(name) ? {host:{type:'string'}} : {}}
  }))
  for (const [name, permission] of [
    ['start_session','sessions.start'], ['stop_session','sessions.control'], ['read_session_history','sessions.content']
  ]) {
    if (state.sessionsEnabled && state.missingPermission !== permission) {
      tools.push({name, permission, inputSchema:{type:'object'}})
    }
  }
  return {tools}
}

// Tool results use named choices. SessionInfo uses ids. Keep the two shapes distinct.
export function startSession(state, input, id = 'sess-' + state.sessionStarts.length, extra = {}) {
  if (input.project === undefined) throw Error('project is required without a caller project')
  const project = input.project ?? '/scratch/' + id
  const agent = input.agent || 'codex'
  const mode = extra.mode?.id || input.mode
  state.sessions.set(id, {
    id, agent, project, projectPath: project, mode, model: input.model ?? null, effort: input.effort ?? null,
    state: extra.held ? 'ready' : 'running', attention: 'none', waiting: 0, lastTurn: null,
    prompt: input.prompt, turns: []
  })
  return { text: '', data: {
    id, agent, project, mode: { id: mode, name: mode },
    ...(input.model && { model: { id: input.model, name: input.model } }),
    ...(input.effort && { effort: { id: input.effort, name: input.effort } }),
    ...extra
  } }
}

export function complete(session, assistant, tools = [], outcome = 'end_turn') {
  session.turns.push({ number: session.turns.length + 1, agent: session.agent, user: session.prompt, assistant, tools })
  session.state = outcome === 'failed' ? 'failed' : 'ready'
  session.lastTurn = { outcome, endedAt: Date.now(), durationMs: 42, changedFiles: null }
  session.waiting = 0
  session.attention = 'none'
  return { session: { id: session.id, state: session.state }, outcome }
}

export function sessionCall(state, method, input) {
  sessionChecks[method](input)
  if (!state.sessionsEnabled) throw Error('Session permission not granted')
  if (method === 'sessions.list') return { sessions: [...state.sessions.values()] }
  const id = method === 'sessions.get' ? input : input.id
  const s = state.sessions.get(id)
  if (!s) throw Error('No session ' + id)
  const info = () => {
    const { prompt, turns, ...summary } = s
    return structuredClone(summary)
  }
  if (method === 'sessions.get') return info()
  if (method === 'sessions.queue') return s.queue || {paused:false, items:[]}
  if (method === 'sessions.clearQueue') {
    const before = s.queue.items.length
    s.queue.items = s.queue.items.filter(item => !input.items.includes(item.id))
    return {id, cleared:before - s.queue.items.length}
  }
  if (method === 'sessions.read') {
    state.sessionReads.push(structuredClone(input))
    if (state.readSessionHandler) return state.readSessionHandler(input)
    const turns = s.turns.filter(t => !input.before || t.number < input.before).slice(-(input.limit || 5))
    return { total: s.turns.length, turns: structuredClone(turns), moreBefore: turns[0]?.number > 1 ? turns[0].number : null }
  }
  if (method === 'sessions.setAgent') {
    state.sessionSetAgents.push(structuredClone(input))
    if (state.setAgentHandler) return state.setAgentHandler(input)
    Object.assign(s, input)
    return info()
  }
  if (method === 'sessions.send') {
    state.sessionSends.push(structuredClone(input))
    if (state.sendSessionHandler) return state.sendSessionHandler(input)
    Object.assign(s, { state: 'running', prompt: input.text, lastTurn: null })
    return { id, delivered: 'sent' }
  }
  if (method === 'sessions.stop') {
    state.sessionStops.push(id)
    if (state.stopSessionHandler) return state.stopSessionHandler(input)
    complete(s, '', [], 'cancelled')
    return { id, stopped: true }
  }
  throw Error('Unexpected session call: ' + method)
}
