import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { language, messages as uiMessages, eventText as uiEventText } from '../sh.kettu/ui/i18n.js'

const mainSource = readFileSync('sh.kettu/main.js', 'utf8')
const manifest = JSON.parse(readFileSync('plugin.json', 'utf8'))

const defaultBots = [
  { id: 'a', handle: 'ada', name: 'Ada', description: 'database', mainSessionId: 'ada-chat' },
  { id: 'b', handle: 'ben', name: 'Ben', description: 'frontend' },
  { id: 'c', handle: 'cy', name: 'Cy', description: 'testing' },
  { id: 'd', handle: 'dan', name: 'Dan', description: 'docs' }
]

function createHarness(opts = {}) {
  const storage = new Map(Object.entries(structuredClone(opts.storage || {})))
  const settings = new Map(Object.entries(opts.settings || {}))
  const listeners = new Map()
  const posted = []
  const stoppedSessions = []
  const remoteSent = []
  const state = {
    bots: structuredClone(opts.bots || defaultBots),
    hosts: structuredClone(opts.hosts || []),
    status: 'running',
    reply: '',
    sessionId: null,
    handoffs: [],
    read: null,
    stopResult: { stopped: true },
    stopError: null
  }
  let nowMs = opts.now ?? new Date(2026, 11, 25, 9, 5).getTime()
  let randSeq = 1
  const timers = new Map()
  let timerSeq = 1

  const kettu = {
    on(event, handler) {
      listeners.set(event, handler)
    },
    async call(method, ...args) {
      if (method === 'storage.get') {
        const val = storage.get(args[0])
        return val === undefined ? null : structuredClone(val)
      }
      if (method === 'storage.set') {
        storage.set(args[0], structuredClone(args[1]))
        return
      }
      if (method === 'storage.delete') {
        storage.delete(args[0])
        return
      }
      if (method === 'settings.get') {
        if (opts.settingsError) throw Error('settings unavailable')
        return settings.has(args[0]) ? settings.get(args[0]) : null
      }
      if (method === 'random.bytes') {
        return (randSeq++).toString(16).padStart(24, '0')
      }
      if (method === 'crypto.sha256') {
        return { hex: createHash('sha256').update(args[0].data).digest('hex') }
      }
      if (method === 'ui.postMessage') {
        posted.push({ message: structuredClone(args[0]), target: args[1] })
        return
      }
      if (method === 'ui.setBadge' || method === 'views.refresh') return
      if (method === 'remote.hosts.list') return structuredClone(state.hosts)
      if (method === 'remote.stream.send') {
        remoteSent.push(structuredClone(args[0]))
        return
      }
      if (method === 'sessions.queue') return {paused:false, items:state.queue || []}
      if (method === 'sessions.stop') {
        stoppedSessions.push(args[0].id)
        if (state.stopError) throw state.stopError
        return { id: args[0].id, ...state.stopResult }
      }
      if (method === 'tools.list') return {tools:['list_bots','handoff_to_bot'].map(name => ({name, inputSchema:{type:'object'}}))}
      if (method === 'tools.call') {
        const [name, input] = args
        if (name === 'list_bots') return { text: '', data: { bots: structuredClone(state.bots) } }
        if (name === 'handoff_to_bot') {
          state.handoffs.push(structuredClone(input))
          return { text: '', data: { requestId: 'job-' + state.handoffs.length } }
        }
        if (name === 'read_bot_work') {
          if (state.read) return state.read(input)
          const request = {
            id: input.requestId,
            botId: input.botId,
            status: state.status,
            ...(state.sessionId ? { sessionId: state.sessionId } : {})
          }
          return { text: '', data: { request, reply: state.reply } }
        }
      }
      throw Error('Unexpected call: ' + method)
    }
  }

  const sandbox = {
    kettu,
    exports: {},
    Date: Object.assign(function (...a) { return new Date(...a) }, { now: () => nowMs }),
    setTimeout(fn, ms) {
      const id = timerSeq++
      timers.set(id, { fn, at: nowMs + ms })
      return id
    },
    clearTimeout(id) {
      timers.delete(id)
    },
    console,
    Math, JSON, Map, Set, WeakSet, Array, Object, Number, String, Boolean, Error, Promise, RegExp
  }
  vm.runInNewContext(mainSource, sandbox, { filename: 'sh.kettu/main.js' })

  const emit = (event, payload) => listeners.get(event)?.(payload)
  const last = () => posted.at(-1)?.message
  async function ui(type, fields = {}, frame = 'one') {
    await emit('ui.message', {
      view: 'room', frame, params: {}, locale: 'en',
      message: { type, room: last()?.room?.id ?? 'home', ...fields }
    })
    return last()
  }
  async function invite(count = 3) {
    const { bots } = await ui('open')
    for (const bot of bots.slice(0, count)) {
      assert.equal((await ui('invite', { key: bot.key })).done, 'invite')
    }
    return last()
  }
  const send = (text, client = 'msg-' + randSeq) => ui('send', { text, client })
  const wake = () => emit('background.wake', { name: 'default', missed: 0, due: nowMs })
  async function answer(reply) {
    state.status = 'delivered'
    state.reply = reply
    await wake()
  }
  const room = (id = last().room.id) => storage.get('groups-v3-' + id)
  const advanceTime = ms => { nowMs += ms }

  return {
    state, storage, settings, posted, stoppedSessions, remoteSent,
    emit, last, ui, invite, send, wake, answer, room, advanceTime,
    get now() { return nowMs }
  }
}

test('plugin.json declares limit settings with sensible defaults and sessions.control', () => {
  const ext = manifest.extensions['sh.kettu']
  assert.ok(ext.permissions.includes('sessions.control'))
  const byKey = new Map((ext.settings || []).map(s => [s.key, s]))
  assert.deepEqual(byKey.get('defaultMaxRounds'), {
    key: 'defaultMaxRounds',
    type: 'number',
    title: { en: 'Default max rounds', 'zh-CN': '默认轮次上限' },
    default: 3, min: 1, max: 50, step: 1
  })
  assert.deepEqual(byKey.get('defaultMaxMessages'), {
    key: 'defaultMaxMessages',
    type: 'number',
    title: { en: 'Default max messages', 'zh-CN': '默认消息上限' },
    default: 10, min: 1, max: 200, step: 1
  })
  assert.deepEqual(byKey.get('defaultTurnTimeoutMinutes'), {
    key: 'defaultTurnTimeoutMinutes',
    type: 'number',
    title: { en: 'Default per-turn timeout (0 = unlimited)', 'zh-CN': '默认单成员每回合超时（0 不限制）' },
    default: 10, min: 0, max: 1440, step: 1,
    unit: { en: 'min', 'zh-CN': '分钟' }
  })
})

test('limits have defaults, inherit plugin settings, validate bounds and update dynamically', async () => {
  const h = createHarness({
    settings: { defaultMaxRounds: 4, defaultMaxMessages: 12, defaultTurnTimeoutMinutes: 15 }
  })
  const opened = await h.ui('open')
  assert.deepEqual(opened.room.limits, { maxRounds: 4, maxMessages: 12, turnTimeoutMinutes: 15 })
  assert.deepEqual(opened.defaults.limits, { maxRounds: 4, maxMessages: 12, turnTimeoutMinutes: 15 })

  const updated = await h.ui('room_limits', { limits: { maxRounds: 2, maxMessages: 5, turnTimeoutMinutes: 0 } })
  assert.equal(updated.done, 'room_limits')
  assert.deepEqual(updated.room.limits, { maxRounds: 2, maxMessages: 5, turnTimeoutMinutes: 0 })

  // Invalid values are rejected with invalid_limits and leave stored limits unchanged.
  for (const bad of [
    { maxRounds: 0 }, { maxRounds: 51 }, { maxRounds: 1.5 }, { maxRounds: '2' },
    { maxMessages: 0 }, { maxMessages: 201 },
    { turnTimeoutMinutes: -1 }, { turnTimeoutMinutes: 1441 }, {}
  ]) {
    const res = await h.ui('room_limits', { limits: bad })
    assert.equal(res.error.code, 'invalid_limits', JSON.stringify(bad))
  }
  assert.deepEqual(h.room().limits, { maxRounds: 2, maxMessages: 5, turnTimeoutMinutes: 0 })

  // settings.changed updates defaults for rooms without explicit overrides.
  const created = await h.ui('create', { title: 'Custom', limits: { maxRounds: 6, maxMessages: 20, turnTimeoutMinutes: 30 } })
  assert.deepEqual(created.room.limits, { maxRounds: 6, maxMessages: 20, turnTimeoutMinutes: 30 })
  await h.emit('settings.changed', { key: 'defaultMaxMessages', secret: false, value: 25 })
  assert.equal(h.last().defaults.limits.maxMessages, 25)
  assert.equal(h.last().room.limits.maxMessages, 20)
})

test('maxRounds caps handoff depth and emits round_limit_reached cleanly', async () => {
  const h = createHarness()
  await h.invite(4)
  await h.ui('room_limits', { limits: { maxRounds: 2, maxMessages: 10 } })
  await h.send('@ada start')

  // depth 0 (round 1): can forward to ben (depth 1, round 2)
  assert.ok(h.state.handoffs[0].text.includes('最后单独写一行'))
  await h.answer('need frontend\n@ben check button?')
  await h.wake()

  // depth 1 (round 2): at maxRounds=2, prompt forbids forwarding and @cy is rejected
  assert.ok(h.state.handoffs[1].text.includes('已达本轮讨论上限'))
  await h.answer('still unsure\n@cy check tests?')
  const limitEvent = h.last().room.log.find(m => m.e === 'round_limit_reached')
  assert.ok(limitEvent)
  assert.deepEqual(limitEvent.a, { tag: 'cy', maxRounds: 2 })

  // Returns cleanly to ada without invoking cy
  await h.wake()
  await h.answer('final answer from ada')
  assert.equal(h.last().round, null)
  assert.deepEqual(h.state.handoffs.map(x => x.bot), ['a', 'b', 'a'])
})

test('maxMessages gracefully winds down @all and emits message_limit_reached', async () => {
  const h = createHarness()
  await h.invite(4)
  await h.ui('room_limits', { limits: { maxRounds: 3, maxMessages: 2 } })
  await h.send('@all review this')

  assert.equal(h.last().round.current.tag, 'ada')
  await h.answer('ada ok')
  await h.wake()
  assert.equal(h.last().round.current.tag, 'ben')
  await h.answer('ben ok')

  // After 2 messages, round ends gracefully with message_limit_reached; cy and dan are not called.
  assert.equal(h.last().round, null)
  assert.deepEqual(h.state.handoffs.map(x => x.bot), ['a', 'b'])
  const notice = h.last().room.log.at(-1)
  assert.equal(notice.e, 'message_limit_reached')
  assert.deepEqual(notice.a, { maxMessages: 2 })
})

test('turnTimeoutMinutes aborts timed-out member via sessions.stop and continues to next member', async () => {
  const h = createHarness()
  await h.invite(3)
  await h.ui('room_limits', { limits: { turnTimeoutMinutes: 2 } })
  h.state.sessionId = 'sess-ada-1'
  await h.send('@ada @ben status')

  // First poll attaches sid while still running
  h.state.status = 'running'
  await h.wake()
  assert.equal(h.last().round.current.tag, 'ada')
  assert.equal(h.last().round.current.sid, 'sess-ada-1')

  // Advance just under 2 minutes: still running
  h.advanceTime(119_000)
  await h.wake()
  assert.equal(h.last().round.current.tag, 'ada')
  assert.deepEqual(h.stoppedSessions, [])

  // Cross 2 minutes: sessions.stop is called, reason recorded, ben runs next
  h.advanceTime(2_000)
  await h.wake()
  assert.deepEqual(h.stoppedSessions, ['sess-ada-1'])
  const timeoutNotice = h.last().room.log.find(m => m.e === 'unfinished')
  assert.ok(timeoutNotice)
  assert.deepEqual(timeoutNotice.a, { tag: 'ada', reason: 'turn_deadline_exceeded', minutes: 2 })
  assert.deepEqual(h.last().round.failed, ['ada'])

  // Next wake dispatches ben unaffected
  h.state.sessionId = 'sess-ben-1'
  await h.wake()
  assert.equal(h.last().round.current.tag, 'ben')
  await h.answer('ben finished fine')
  assert.equal(h.last().round, null)
  assert.equal(h.last().room.log.at(-1).text, 'ben finished fine')
})

test('turnTimeoutMinutes records turn_deadline_unconfirmed when sessions.stop fails and still advances', async () => {
  const h = createHarness()
  await h.invite(2)
  await h.ui('room_limits', { limits: { turnTimeoutMinutes: 1 } })
  h.state.sessionId = 'sess-ada-err'
  h.state.stopError = Error('permission denied')
  await h.send('@ada @ben check')
  await h.wake()
  h.advanceTime(61_000)
  await h.wake()

  assert.deepEqual(h.stoppedSessions, ['sess-ada-err'])
  const notice = h.last().room.log.find(m => m.e === 'unfinished')
  assert.deepEqual(notice.a, { tag: 'ada', reason: 'turn_deadline_unconfirmed', minutes: 1 })
  await h.wake()
  assert.equal(h.last().round.current.tag, 'ben')
})

test('turnTimeoutMinutes=0 disables waiting timeout and shows unlimited indicator', async () => {
  const h = createHarness()
  await h.invite(2)
  await h.ui('room_limits', { limits: { turnTimeoutMinutes: 0 } })
  await h.send('@ada long task')

  // Even after 2 hours, waiting turn does not time out.
  h.advanceTime(2 * 60 * 60 * 1000)
  await h.wake()
  assert.equal(h.last().round.current.tag, 'ada')
  assert.equal(h.last().room.log.filter(m => m.e === 'unfinished').length, 0)

  // Native history view indicates unlimited duration.
  const zhView = await h.emit('view.data', { view: 'history', locale: 'zh-CN', params: { group: 'home' } })
  assert.match(zhView.rows[0].subtitle, /不限时长/)
  const enView = await h.emit('view.data', { view: 'history', locale: 'en', params: { group: 'home' } })
  assert.match(enView.rows[0].subtitle, /No time limit/)

  await h.answer('completed after 2 hours')
  assert.equal(h.last().round, null)
  assert.equal(h.last().room.log.at(-1).text, 'completed after 2 hours')
})

test('remote shared job TTL renews on active poll so >20m / unlimited turns do not expire', async () => {
  const h = createHarness({ hosts: [{ id: 'peer', name: 'Desk', online: true }] })
  await h.ui('open')
  await h.ui('share', { host: 'peer', id: 'a', on: true })
  const key = 'a'.repeat(24)

  await h.emit('remote.message', {
    channel: 'botgroups-v3', fromHostId: 'peer',
    payload: { op: 'ask', key, id: 'a', body: { text: 'long remote job' } }
  })
  assert.equal(h.remoteSent.at(-1).payload.status, 'running')

  // Poll every 10 minutes for 30 minutes (> 20m initial TTL)
  for (let i = 0; i < 3; i++) {
    h.advanceTime(10 * 60_000)
    await h.emit('remote.message', {
      channel: 'botgroups-v3', fromHostId: 'peer',
      payload: { op: 'poll', key }
    })
    assert.equal(h.remoteSent.at(-1).payload.status, 'running')
  }

  h.state.status = 'delivered'
  h.state.reply = 'remote done at 30m'
  await h.emit('remote.message', {
    channel: 'botgroups-v3', fromHostId: 'peer',
    payload: { op: 'poll', key }
  })
  assert.equal(h.remoteSent.at(-1).payload.status, 'delivered')
  assert.equal(h.remoteSent.at(-1).payload.text, 'remote done at 30m')
})

test('UI i18n renders all new limit and timeout events cleanly in Chinese and English', () => {
  const cases = [
    [{ e: 'round_limit_reached', a: { maxRounds: 3 } }, /3 轮/, /3 rounds/],
    [{ e: 'message_limit_reached', a: { maxMessages: 10 } }, /10 条/, /10 messages/],
    [{ e: 'unfinished', a: { tag: 'ada', reason: 'turn_deadline_exceeded', minutes: 5 } }, /5 分钟.*已中止/, /5 min\. Turn stopped/],
    [{ e: 'unfinished', a: { tag: 'ada', reason: 'turn_deadline_unconfirmed', minutes: 5 } }, /5 分钟.*迟到回复/, /5 min.*late replies/]
  ]
  for (const [entry, zhRe, enRe] of cases) {
    language('zh-CN')
    assert.match(uiEventText(entry), zhRe)
    language('en')
    assert.match(uiEventText(entry), enRe)
    assert.doesNotMatch(uiEventText(entry), /\p{Script=Han}/u)
  }
  for (const key of ['limits', 'maxRounds', 'maxMessages', 'turnTimeout', 'turnTimeoutHint', 'unlimited', 'invalid_limits']) {
    assert.ok(uiMessages[key], key)
    assert.doesNotMatch(uiMessages[key][1], /\p{Script=Han}/u, key)
  }
})

test('lowering maxMessages mid-round takes effect immediately and winds down gracefully', async () => {
  const h = createHarness()
  await h.invite(4)
  await h.ui('room_limits', { limits: { maxMessages: 10 } })
  await h.send('@all check')
  assert.equal(h.last().round.current.tag, 'ada')

  // Lower maxMessages to 1 while ada is running
  await h.ui('room_limits', { limits: { maxMessages: 1 } })
  await h.answer('ada done')

  // Round ends gracefully after ada without dispatching ben/cy/dan
  assert.equal(h.last().round, null)
  assert.deepEqual(h.state.handoffs.map(x => x.bot), ['a'])
  assert.equal(h.last().room.log.at(-1).e, 'message_limit_reached')
  assert.deepEqual(h.last().room.log.at(-1).a, { maxMessages: 1 })
})

test('paired computer can update room_limits through guest page commands', async () => {
  const h = createHarness({ hosts: [{ id: 'peer', name: 'Desk', online: true }] })
  await h.invite(2)
  await h.emit('remote.message', {
    channel: 'botgroups-v3', fromHostId: 'peer',
    payload: {
      op: 'page', key: 'b'.repeat(24), room: 'home',
      m: { type: 'room_limits', limits: { maxRounds: 5, maxMessages: 15, turnTimeoutMinutes: 0 } }
    }
  })
  assert.deepEqual(h.room().limits, { maxRounds: 5, maxMessages: 15, turnTimeoutMinutes: 0 })
  const stateReply = h.remoteSent.at(-1).payload
  assert.equal(stateReply.extra?.done, 'room_limits')
  assert.deepEqual(stateReply.view?.room?.limits, { maxRounds: 5, maxMessages: 15, turnTimeoutMinutes: 0 })
})

test('user stop also calls sessions.stop when the active turn has a session id', async () => {
  const h = createHarness()
  await h.invite(2)
  h.state.sessionId = 'sess-stop-1'
  await h.send('@ada @ben work')
  await h.wake()
  const token = h.last().round.token
  await h.ui('stop', { token })
  assert.deepEqual(h.stoppedSessions, ['sess-stop-1'])
  assert.equal(h.last().round, null)
  assert.equal(h.last().room.log.at(-1).e, 'stopped')
})

test('paused, quota and approval waits respect the deadline and require a positive stop receipt', async () => {
  for (const timeout of [0,10]) {
    const h = createHarness()
    await h.invite(1)
    await h.ui('room_limits', {limits:{turnTimeoutMinutes:timeout}})
    await h.send('@ada task')
    const continuesAt = Date.UTC(2027,0,1)
    const request = {status:'paused', sessionId:'work'}
    h.state.read = ({requestId:id, botId}) => ({data:{request:{id,botId,...request},reply:'finished'}})
    await h.wake()
    assert.equal(h.last().round.current.state, 'paused')
    request.status = 'running'
    request.continuesAt = continuesAt
    await h.wake()
    assert.equal(h.last().round.current.state, 'quota')
    assert.equal(h.last().round.current.continuesAt, continuesAt)
    const history = await h.emit('view.data', {view:'history', locale:'en', params:{group:'home'}})
    assert.match(history.rows[0].title, /quota.*2027-01-01/)
    h.state.stopResult = {}
    h.advanceTime(601000)
    await h.wake()
    if (timeout) {
      assert.equal(h.room().log.at(-1).a.reason, 'turn_deadline_unconfirmed')
      request.status = 'delivered'
      await h.wake()
      assert.equal(h.room().log.some(m => m.text === 'finished'), false)
    } else {
      delete request.continuesAt
      for (const [status, state] of [['waiting_user','needs'], ['running','working']]) {
        request.status = status
        await h.wake()
        assert.equal(h.last().round.current.state, state)
        assert.equal(h.last().round.current.continuesAt, undefined)
      }
      request.status = 'delivered'
      await h.wake()
      assert.equal(h.room().log.at(-1).text, 'finished')
    }
    assert.equal(h.state.handoffs.length, 1)
  }
})

test('timeout stops the handoff work and leaves its separate approval session alone', async () => {
  const h = createHarness()
  await h.invite(1)
  await h.send('@ada wait')
  h.state.read = ({requestId:id, botId}) => ({data:{request:{
    id, botId, status:'waiting_user', sessionId:'work', escalatedSessionId:'review'
  }}})
  await h.wake()
  assert.equal(h.last().round.current.sid, 'review')
  h.advanceTime(601000)
  await h.wake()
  assert.deepEqual(h.stoppedSessions, ['work'])
  assert.equal(h.room().log.at(-1).a.reason, 'turn_deadline_exceeded')
})

test('a stale work link or another queued message prevents a handoff stop', async () => {
  for (const changed of ['done','reassigned','queued']) {
    const h = createHarness()
    await h.invite(1)
    h.state.sessionId = 'work'
    await h.send('@ada work')
    await h.wake()
    if (changed === 'done') h.state.status = 'delivered'
    if (changed === 'reassigned') h.state.sessionId = 'new-work'
    if (changed === 'queued') h.state.queue = [{id:'other',own:false,text:'other work'}]
    await h.ui('stop', {token:h.last().round.token})
    assert.deepEqual(h.stoppedSessions, [])
    assert.equal(h.room().log.at(-1).e, 'stop_unconfirmed')
  }
})
