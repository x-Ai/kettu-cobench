import assert from 'node:assert/strict'
import { historyTurn } from '../testing/sessions.js'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { loadPluginFromSource } from '../testing/sdk.js'

import { bots, world } from '../testing/world.js'

test('opening the default room reads Bots without writing storage', async () => {
  const { ui, plugin } = world()
  const page = await ui('open')
  assert.equal(page.room.id, 'home')
  assert.deepEqual(page.bots.map(b => b.handle), ['ada', 'ben', 'cy'])
  assert.equal(plugin.storage.size, 0)
})

test('mentions retain order, timers and queue progress, including failed turns', async () => {
  const { plugin, state, invite, ui, send, wake, last } = world()
  const initial = await invite(3)
  assert.equal(initial.groups[0].last, null)
  assert.equal(initial.room.people[0].state, 'ok')
  assert.equal(initial.room.people[0].host, 'local')
  assert.equal((await ui('memory', { text: 'project' })).room.memoryAt, plugin.clock.now)
  const text = '@ben @ada @cy hi'.padEnd(1800,'x')
  const { round,room } = await send(text + 'overflow')
  assert.equal(room.log.at(-1).text, text)
  assert.ok(plugin.posted.some(p => p.message.accepted === 'first'))
  assert.ok(round.token)
  assert.deepEqual(round.route, { mode: 'mention', tags: ['ben','ada','cy'] })
  assert.deepEqual(round.current, { tag: 'ben', state: 'working', since: plugin.clock.now })
  assert.ok(plugin.posted.some(p => p.message.round?.current?.state === 'sending'))
  assert.deepEqual(round.queue, ['ada','cy'])
  const queued = await send('@ben again', 'second')
  assert.equal(queued.round.waiting, 1)
  assert.deepEqual(queued.room.pending, [queued.room.log.at(-1).id])
  for (const [status, expected] of [['waiting_user','needs'], ['waiting_host','host'], ['queued','queued']]) {
    state.status = status
    await wake()
    assert.equal(last().round.current.state, expected)
    assert.equal(last().groups[0].current, 'ben')
    assert.equal(last().groups[0].needs, expected === 'needs')
  }
  state.status = 'delivered'
  state.reply = 'ready'
  await wake()
  assert.deepEqual(last().round.done, ['ben'])
  await wake()
  state.status = 'failed'
  await wake()
  assert.deepEqual(last().round.failed, ['ada'])
  assert.deepEqual(last().round.queue, ['cy'])
  assert.deepEqual(last().groups[0].last, { tag:'ben', kind:'bot', text:'ready', at:plugin.clock.now })
  assert.deepEqual(state.handoffs.map(h => h.bot), ['b','a'])
  assert.doesNotMatch(state.handoffs[1].contextSummary, /again|加入群聊/)
})

test('same client is acknowledged even with a full queue and after reload', async () => {
  const { invite, send, plugin, state } = world()
  await invite()
  await send('@所有人 hi')
  for (let i = 0; i < 8; i++) await send('@ada next', 'next' + i)
  assert.equal((await send('more','extra')).error.code, 'queue_full')
  const again = await send('@所有人 hi')
  assert.equal(again.accepted, 'first')
  assert.equal(again.error, undefined)
  assert.deepEqual(again.round.route, { mode:'all', tags:['ada','ben'] })
  assert.equal(again.room.log.filter(x => x.client === 'first').length, 1)
  assert.equal(state.handoffs.length, 1)
  const restart = world({ storage:Object.fromEntries(plugin.storage) })
  assert.equal((await restart.send('@ada next','next2')).accepted, 'next2')
  assert.equal(restart.state.handoffs.length, 0)
})

for (const mode of ['model','keyword','no_match']) {
  test('automatic routing and context: ' + mode, async () => {
    const { invite, send, last, plugin, state } = world({
      modelsAsk() {
        if (mode === 'model') return { text:'{"tags":["ben"]}', json:{tags:['ben']} }
        throw Error('model unavailable')
      }
    })
    await invite()
    const question = mode === 'no_match' ? 'weather' : 'database'
    await send(question)
    const picking = plugin.posted.find(p => p.message.round?.selecting).message.round
    assert.equal(picking.current, null)
    assert.deepEqual(picking.route.tags, [])
    await plugin.advance(100)
    const { room, round } = last()
    assert.equal(plugin.questions.length, 1)
    assert.equal(room.log.at(-1).kind, 'system')
    if (mode === 'no_match') {
      assert.equal(room.log.at(-1).e, 'no_match')
      assert.equal(round, null)
      assert.equal(state.handoffs.length, 0)
      return
    }
    const expected = mode === 'model' ? 'ben' : 'ada'
    assert.deepEqual(round.route, {mode, tags:[expected]})
    assert.equal(round.current.tag, expected)
    assert.equal(room.log.at(-1).e, 'picked')
    assert.deepEqual(room.log.at(-1).a, {mode, tags:[expected]})
    assert.deepEqual(JSON.parse(state.handoffs[0].contextSummary).map(row => row[2]), [question])
    assert.equal(state.handoffs[0].mode, 'default')
  })
}

test('the 80-second selection deadline records a timeout and the role match', async () => {
  const w = world({ modelsAsk: () => new Promise(() => {}) })
  await w.invite()
  const [ada] = w.last().room.people
  await w.ui('role',{key:ada.key,role:'database specialist'})
  await w.ui('memory',{text:'Use the staging cluster'})
  const question = 'database ' + 'x'.repeat(800) + ' which table?'
  await w.send(question)
  const {prompt} = w.plugin.questions[0]
  for (const value of ['@ada','database specialist','@ben','frontend','Use the staging cluster',question]) {
    assert.ok(prompt.includes(value), value)
  }
  assert.equal((await view(w,'history','zh')).rows[0].title, '正在选成员')
  assert.equal((await view(w,'groups','zh')).rows[0].subtitle, '正在选成员…')
  w.plugin.clock.now += 81000
  await w.wake()
  assert.deepEqual(w.last().room.log.slice(-2).map(m => m.e), ['route_timeout','picked'])
  assert.deepEqual(w.last().round.route, { mode:'keyword', tags:['ada'] })
})

test('answers and follow-ups reference the right member, including declined requests', async () => {
  const w = world()
  await w.invite()
  await w.send('@ada hi')
  w.state.status = 'delivered'
  for (const reply of ['checking\n@ben what color?', 'blue\n@ada are you sure?', 'finished']) {
    if (!w.last().round.current) await w.wake()
    w.state.reply = reply
    await w.wake()
  }
  assert.deepEqual(w.state.handoffs.map(h => h.bot), ['a','b','a'])
  const log = w.last().room.log
  assert.deepEqual(log.filter(m => m.kind === 'bot').map(m => m.re),
    [undefined, {kind:'ask',tag:'ada'}, {kind:'back',tag:'ben'}])
  assert.equal(log.at(-2).e, 'not_forwarded')
  assert.equal(w.last().round, null)
})

test('stop, removal and revoked group_help each log the actual cause', async () => {
  const w = world()
  const [ada, ben] = (await w.invite()).room.people
  const {round} = await w.send('@all hi')
  assert.equal(round.route.mode, 'all')
  assert.equal((await w.ui('stop', {token:round.token})).room.log.at(-1).e, 'stopped')
  await w.ui('authorize', {key:ada.key, on:true})
  const post = () => w.plugin.tool('group_help', {
    op:'post', host:'local', group:'home', to:'ben', text:'help?'
  }, {session:'ada-chat'})
  assert.equal(JSON.parse(await post()).status, 'queued')
  const off = await w.ui('authorize', {key:ada.key, on:false})
  assert.equal(off.room.log.at(-1).e, 'help_disabled')
  await w.send('@ben now', 'second')
  const removed = await w.ui('remove', {key:ben.key})
  assert.deepEqual(removed.room.log.slice(-2).map(m => m.e), ['members_changed','removed'])
  assert.deepEqual(removed.room.log.at(-1).a, {tag:'ben'})
  assert.equal(removed.round, null)
})

test('old storage resumes without re-submitting or rewriting legacy events', async () => {
  const room = {
    id:'home', title:'Alpha', people:[{key:'["local","a"]', host:'local', label:'本机', tag:'ada', id:'a', name:'Ada'}],
    memory:'memo', note:'等待回复', seq:2, pending:[],
    log:[{kind:'system', id:1, text:'老通知', who:'群通知', tag:'', at:1},
      {kind:'owner', id:2, text:'question', who:'我', tag:'', at:2}],
    active:{token:'legacy', seq:2, question:'question', phase:'waiting', since:new Date(2026,11,25,9,4).getTime(),
      route:'智能选择 · @ada', job:{tag:'ada', request:'job-1', depth:0}, sent:1, limit:8, queue:[]}
  }
  const storage = { 'groups-v3':{rooms:['home'], selected:'home', shared:[], jobs:[]}, 'groups-v3-home':room }
  const w = world({storage})
  const page = await w.ui('open')
  assert.equal(page.room.memoryAt, null)
  assert.equal(page.room.memory, 'memo')
  assert.deepEqual(page.round.route, {mode:'model', tags:['ada']})
  assert.equal(page.round.current.state, 'working')
  w.state.status = 'delivered'
  w.state.reply = 'after restart'
  await w.wake()
  assert.equal(w.last().room.log[0].text, '老通知')
  assert.equal(w.last().room.log.at(-1).text, 'after restart')
  assert.equal(w.last().round, null)
  assert.equal(w.state.handoffs.length, 0)
})

test('roster failures are unknown, distinct from a confirmed missing Bot', async () => {
  const w = world()
  await w.invite(1)
  w.state.bots = null
  const failed = await w.ui('open')
  assert.deepEqual(failed.warning, {code:'bots_unavailable', a:{}})
  assert.equal(failed.room.people[0].state, 'unknown')
  w.state.bots = []
  const recovered = await w.ui('open')
  assert.ok(!recovered.warning)
  assert.equal(recovered.room.people[0].state, 'gone')
})

test('remote state requires a matching list, and wire format stays v3', async () => {
  const w = world()
  w.state.hosts = [{id:'peer', name:'Laptop', platform:'linux', online:true}]
  async function cards(bots) {
    const { channel, payload } = w.plugin.remoteSent.at(-1)
    assert.equal(channel, 'botgroups-v3')
    assert.equal(payload.op, 'list')
    await w.plugin.emit('remote.message', {channel, fromHostId:'peer', payload:{op:'cards', key:payload.key, bots}})
  }
  await w.ui('scan')
  await cards([bots[0]])
  const key = w.last().bots.find(b => b.host === 'peer').key
  assert.equal((await w.ui('invite', {key})).room.people[0].state, 'ok')
  assert.equal((await w.ui('scan')).room.people[0].state, 'unknown')
  await cards([])
  assert.equal(w.last().room.people[0].state, 'gone')
  w.state.hosts[0].online = false
  assert.equal((await w.ui('open')).room.people[0].state, 'offline')
})

test('send rejection identifies the client, and uncoded tool failures keep their text', async () => {
  const w = world()
  assert.deepEqual((await w.send('hi')).error, {code:'no_members', a:{}, client:'first'})
  await w.invite()
  assert.deepEqual((await w.send('@nobody')).error, {code:'unknown_tag', a:{tag:'nobody'}, client:'first'})
  w.state.refusal = 'Settings › Bots › allowAgentHandoff is off'
  const failure = (await w.send('@ada hello')).room.log.at(-1)
  assert.equal(failure.e, 'unfinished')
  assert.deepEqual(failure.a, {tag:'ada', reason:'raw', detail:w.state.refusal})
  w.state.refusal = 'x'.repeat(300) + 'private tail'
  await w.send('@ada again', 'second')
  const saved = w.plugin.storage.get('groups-v3-home').log.at(-1)
  assert.equal(saved.a.detail, 'x'.repeat(300))
})

function view(w, id, locale, group = 'home') {
  return w.plugin.hook('view.data', {view:id, locale, params:{group}})
}

function fromRoom(fields) {
  const room = {
    id:'home', title:'Alpha', memory:'', people:[], log:[], pending:[], seq:0, ...fields
  }
  return world({storage:{
    'groups-v3':{rooms:['home'], selected:'home', shared:[], jobs:[]},
    'groups-v3-home':room
  }})
}

function checkList(data) {
  assert.ok((data.actions || []).length <= 12)
  assert.ok((data.scope || []).length <= 4)
  for (const part of data.scope || []) assert.ok(part.length <= 80)
  assert.ok(data.rows.length <= 5000)
  assert.equal(new Set(data.rows.map(row => row.id)).size, data.rows.length)
  for (const row of data.rows) {
    assert.ok(row.id.length <= 128)
    assert.ok(row.title.length > 0 && row.title.length <= 200)
    assert.ok((row.subtitle || '').length <= 300)
    assert.ok((row.end || '').length <= 40)
    assert.ok((row.actions || []).length <= 4)
    assert.ok((row.badges || []).length <= 4)
    for (const badge of row.badges || []) assert.ok(badge.text.length <= 40)
    for (const action of [...(row.actions || []), ...(data.actions || [])]) {
      assert.ok(action.label.length <= 60)
    }
  }
}

for (const locale of ['zh-CN','en-US']) {
  const zh = locale === 'zh-CN'
  test('history guides the first conversation and follows live progress in ' + locale, async () => {
    const w = world()
    const history = () => view(w, 'history', locale)
    const first = await history()
    assert.deepEqual(first.scope, zh ? ['我的群聊','0 位成员'] : ['My group','0 members'])
    assert.deepEqual(first.rows, [])
    assert.equal(first.empty.title, zh ? '还没有成员' : 'No members yet')
    assert.equal(first.actions[0].disabled, true)
    await w.invite()
    const ready = await history()
    assert.deepEqual(ready.rows, [])
    assert.equal(ready.empty.title, zh ? '还没有消息' : 'No messages yet')
    assert.equal(ready.actions[0].primary, true)
    assert.equal(ready.actions[0].disabled, false)
    assert.deepEqual(ready.actions.map(a => a.open.view), ['compose','groups','members'])
    assert.deepEqual(ready.actions.map(a => a.label), zh ? ['发消息','切换群聊','群成员'] : ['Send a message','Switch group','Members'])
    await w.send('@ada @ben **hello**')
    const live = await history()
    checkList(live)
    const [status, owner, join] = live.rows
    assert.equal(status.icon, 'play')
    assert.equal(status.since, w.plugin.clock.now)
    assert.equal(status.title, zh ? 'ada 正在回复' : 'ada is replying')
    assert.equal(status.subtitle, zh ? '你点名 · ben 排队中' : 'Mentioned · ben is queued')
    assert.equal(status.badges[0].text, zh ? '进行中' : 'In progress')
    assert.equal(owner.icon, 'user')
    assert.equal(owner.title, zh ? '我' : 'You')
    assert.equal(owner.subtitle, '@ada @ben hello')
    assert.equal(owner.end, '09:05')
    assert.equal(join.icon, 'info')
    assert.equal(join.title, zh ? '@ben 加入群聊 · 本机' : '@ben joined · This computer')
    w.state.status = 'waiting_user'
    await w.wake()
    const waiting = (await history()).rows[0]
    assert.equal(waiting.title, zh ? 'ada 等你确认' : 'ada needs you')
    assert.equal(waiting.badges[0].tone, 'warning')
    w.state.status = 'delivered'
    w.state.reply = '# Title\n- **bold** [link](https://example.org) \x60code\x60\n' + 'x'.repeat(400)
    await w.wake()
    const reply = (await history()).rows[1]
    assert.equal(reply.title, 'Ada')
    assert.equal(reply.icon, 'sparkles')
    assert.equal(reply.end, '09:05')
    assert.equal(reply.subtitle.length, 300)
    assert.match(reply.subtitle, /^Title bold link code x+$/)
  })

  test('history preserves legacy notices, dates and bounded remote previews in ' + locale, async () => {
    const w = fromRoom({
      people:[{tag:'ben', host:'laptop', label:'L'.repeat(60)}],
      log:[
        {id:1, kind:'system', text:'旧版通知'},
        {id:2, kind:'owner', text:'old', at:new Date(2026,11,22).getTime()},
        {id:3, kind:'bot', tag:'ben', who:'Ben', source:'L'.repeat(60), text:'yes', at:new Date(2026,11,24,23,50).getTime()},
        {id:4, kind:'system', e:'unfinished', a:{tag:'ben', reason:'raw', detail:'x'.repeat(500)}}
      ]
    })
    const data = await view(w, 'history', locale)
    checkList(data)
    const [failure, remote, owner, legacy] = data.rows
    assert.equal(failure.title.length, 200)
    assert.equal(failure.icon, 'alert')
    assert.equal(failure.badges[0].tone, 'danger')
    assert.equal(remote.badges[0].text, 'L'.repeat(40))
    assert.equal(remote.end, zh ? '昨天' : 'Yesterday')
    assert.equal(owner.end, zh ? '12月22日' : '12/22')
    assert.equal(legacy.title, '旧版通知')
  })

  test('native missing group and unreadable storage give a next step in ' + locale, async () => {
    const broken = world({storage:{'groups-v3':{rooms:['lost']}}})
    for (const id of ['history','compose']) {
      await assert.rejects(view(world(), id, locale, 'missing'), zh ? /重新选择/ : /Pick another/)
    }
    for (const id of ['history','compose','groups']) {
      await assert.rejects(view(broken, id, locale), zh ? /重新加载/ : /Reload/)
    }
  })
}

const reasons = [
  'failed','expired','cancelled','approval_timeout','timeout','turn_deadline_exceeded','turn_deadline_unconfirmed',
  'left','empty','remote','unknown_submit','unverified_reply',
  'unavailable','missing_request','wrong_request','invalid_data','invalid_roster','invalid_page','raw'
]
const events = [
  ['joined',{tag:'ada',host:'local',label:'本机'}], ['removed',{tag:'ada'}],
  ['picked',{mode:'model',tags:['ada','ben']}], ['picked',{mode:'keyword',tags:['cy']}],
  ['no_match'], ['stopped'], ['stop_unconfirmed'], ['members_changed'], ['help_disabled'], ['not_forwarded'],
  ['round_limit_reached',{maxRounds:3}], ['message_limit_reached',{maxMessages:10}], ['route_timeout'],
  ['lead_unavailable',{tag:'ada',reason:'offline'}], ['lead_cleared',{tag:'ada',mode:'mention'}],
  ...reasons.map(reason => ['unfinished',{tag:'ada', reason, minutes:10, detail:'Original tool error'}])
]
const errors = [
  'bots_unavailable','hosts_unavailable','scan_failed','storage_read','storage_write','missing_group',
  'switched','name_required','group_limit','missing_host','refresh_local','refresh_members','already_joined',
  'member_limit','missing_member','stale_round','no_members','no_text','queue_full','invalid_client',
  'unknown_tag','invalid_mention','invalid_limits','reopen','unexpected'
]

test('all events and failure reasons render in both languages through history', async () => {
  const w = fromRoom({log:events.map(([e,a = {}],id) => ({kind:'system', text:'原文', id, e, a}))})
  const zh = (await view(w,'history','zh-Hant')).rows.reverse()
  const en = (await view(w,'history','fr')).rows.reverse()
  assert.equal(en.length, events.length)
  assert.equal(zh.length, events.length)
  for (const [i,[code]] of events.entries()) {
    assert.match(zh[i].title, /\p{Script=Han}/u)
    assert.doesNotMatch(en[i].title, /原文|\p{Script=Han}|undefined|\{\w+\}/u)
    assert.match(en[i].title, /[a-z]/i)
    for (const row of [zh[i], en[i]]) {
      assert.equal(row.icon, ['unfinished','no_match','lead_unavailable'].includes(code) ? 'alert' : 'info')
      if (code !== 'unfinished') assert.equal(row.badges, undefined)
    }
    if (code === 'unfinished') {
      assert.match(en[i].title, /^@ada did not finish: .+/)
      assert.equal(zh[i].badges[0].tone, 'danger')
    }
  }
  assert.equal(en[2].title, 'Picked by model: @ada, @ben')
  assert.equal(zh[3].title, '按职责匹配：@cy')
  assert.match(en.at(-1).title, /Original tool error$/)
  assert.equal(w.plugin.refreshes.length, 0)
})

test('dictionary entries have matching placeholders and every error has bilingual copy', async () => {
  // Expose the private table to the test only, without adding a production tool.
  const harness = loadPluginFromSource({
    manifest: JSON.parse(readFileSync('plugin.json','utf8')),
    source: readFileSync('sh.kettu/main.js','utf8') + '\nexports.group_help = () => JSON.stringify(messages)'
  })
  const copy = JSON.parse(await harness.tool('group_help', {op:'list'}))
  const fields = text => (text.match(/\{\w+\}/g) || []).sort()
  for (const [key, pair] of Object.entries(copy)) {
    assert.equal(pair.length, 2, key)
    assert.ok(pair.every(text => typeof text === 'string' && text.trim().length), key)
    assert.doesNotMatch(pair[1], /\p{Script=Han}/u, key)
    assert.deepEqual(fields(pair[0]), fields(pair[1]), key)
  }
  for (const key of [...errors, ...reasons, ...events.map(([e]) => e)]) {
    assert.ok(copy[key], key)
    if (errors.includes(key)) {
      assert.match(copy[key][0], /\p{Script=Han}/u, key)
      assert.match(copy[key][1], /[a-z]/i, key)
    }
  }
})

for (const locale of ['zh-TW','en']) {
  const zh = locale === 'zh-TW'
  test('groups lists previews, status, dates and navigation in ' + locale, async () => {
    const w = world()
    const groups = () => view(w, 'groups', locale)
    assert.equal((await groups()).rows[0].subtitle, zh ? '还没有成员' : 'No members yet')
    await w.invite()
    assert.equal((await groups()).rows[0].subtitle, zh ? '还没有消息' : 'No messages yet')
    await w.ui('rename', {title:'Engineering'})
    await w.send('@ada hi')
    const live = (await groups()).rows[0]
    assert.equal(live.title, 'Engineering')
    assert.equal(live.subtitle, zh ? 'ada 正在回复…' : 'ada is replying…')
    assert.equal(live.badges[0].tone, 'info')
    assert.equal(live.end, '09:05')
    assert.deepEqual(live.actions[0].open, {view:'history', params:{group:'home'}})
    assert.equal(live.actions[0].label, zh ? '进入' : 'Open')
    w.state.status = 'waiting_user'
    await w.wake()
    assert.equal((await groups()).rows[0].subtitle, zh ? 'ada 等你确认' : 'ada needs you')
    assert.equal((await groups()).rows[0].badges[0].text, zh ? '等你确认' : 'Needs you')
    await w.ui('stop', {token:w.last().round.token})
    const stopped = (await groups()).rows[0]
    assert.equal(stopped.subtitle, zh ? '我：@ada hi' : 'You: @ada hi')
    assert.equal(stopped.badges, undefined)
    await w.send('@ben hi','second')
    w.state.status = 'delivered'
    w.state.reply = '**Ready** ' + 'z'.repeat(500)
    await w.wake()
    await w.ui('create', {title:'Second'})
    const list = await groups()
    checkList(list)
    assert.equal(list.rows.length, 2)
    assert.equal(list.rows[1].subtitle.length, 300)
    assert.ok(list.rows[1].subtitle.startsWith(zh ? 'Ben：Ready ' : 'Ben: Ready '))
    assert.equal(list.actions[0].open.view,'new-group')
    const empty = world({storage:{'groups-v3':{rooms:[], shared:[], jobs:[]}}})
    const none = await view(empty, 'groups', locale)
    assert.deepEqual(none.rows, [])
    assert.equal(none.empty.title, zh ? '还没有群聊' : 'No groups yet')
    assert.match(none.empty.description, /Bot/)
  })
}

test('changes refresh all open native views, never from a data request', async () => {
  const w = world()
  await w.invite()
  w.plugin.refreshes.length = 0
  await w.send('@ada hi')
  assert.ok(w.plugin.refreshes.some(request => !request.view && !request.params))
  w.plugin.refreshes.length = 0
  for (const id of ['groups','history','compose']) await view(w, id, 'en')
  assert.deepEqual(w.plugin.refreshes, [])
  w.state.status = 'waiting_user'
  await w.wake()
  assert.ok(w.plugin.refreshes.some(request => !request.view && !request.params))
})

function submit(w, locale, text, group = 'home', action = 'send') {
  return w.plugin.hook('view.action', {view:'compose', action, locale, params:{group}, values:{text}})
}

for (const locale of ['zh-CN','en-GB']) {
  const zh = locale === 'zh-CN'
  test('compose explains missing members, lists handles and dispatches immediately in ' + locale, async () => {
    const w = world()
    const empty = await view(w, 'compose', locale)
    assert.ok(empty.submit.disabled)
    assert.match(empty.fields[0].description, zh ? /邀请 Bot/ : /Invite a Bot/)
    assert.match((await submit(w, locale, 'hello')).error, zh ? /没有成员/ : /no members/)
    await w.invite()
    await w.ui('rename', {title:'Alpha'})
    const form = await view(w, 'compose', locale)
    assert.deepEqual(form.scope, ['Alpha'])
    assert.equal(form.fields.length, 2)
    const [field] = form.fields
    assert.equal(field.type, 'text')
    assert.equal(field.key, 'text')
    assert.equal(field.required, true)
    assert.equal(field.label, zh ? '消息' : 'Message')
    assert.ok(field.lines >= 2 && field.lines <= 20)
    assert.equal(field.maxLength, 1800)
    assert.equal(field.description, zh ? '成员：@ada @ben。发给 Bot 会使用模型额度。'
      : 'Members: @ada @ben. Sending to Bots uses model quota.')
    assert.match(field.description, zh ? /模型额度/ : /model quota/)
    assert.match(field.placeholder, /@/)
    assert.equal(form.submit.label, zh ? '发送' : 'Send')
    assert.equal(form.submit.disabled, false)
    assert.ok(form.submit.primary)
    assert.ok(!('confirm' in form.submit))
    const text = '@ben ' + 'z'.repeat(1795)
    const result = await submit(w, locale, text)
    assert.equal(result.notice, zh ? '已发送' : 'Sent')
    assert.deepEqual(result.open, {view:'history', params:{group:'home'}})
    assert.equal(w.state.handoffs.length, 1)
    assert.deepEqual(w.last().room.pending, [])
    assert.equal(w.last().room.log.find(m => m.kind === 'owner').text, text)
    await w.plugin.advance(3600)
    assert.equal(w.state.handoffs.length, 1)
    assert.equal(w.state.handoffs[0].bot, 'b')
  })

  test('compose distinguishes invalid actions, text, mentions and a full queue in ' + locale, async () => {
    const w = world()
    await w.invite()
    assert.match((await submit(w, locale, 'hi', 'other')).error, zh ? /找不到这个群聊/ : /Group not found/)
    assert.match((await submit(w, locale, 'hi', 'home', 'other')).error, zh ? /操作不可用/ : /unavailable/)
    assert.match((await submit(w, locale, '  ')).error, zh ? /请输入消息/ : /Enter a message/)
    assert.match((await submit(w, locale, '@')).error, zh ? /群内代号/ : /handle/)
    assert.equal((await submit(w, locale, '@ghost')).error,
      zh ? '找不到 @ghost，请从列表里选' : 'No member @ghost. Pick one from the list')
    assert.ok((await submit(w, locale, '@' + 'a'.repeat(1700))).error.length <= 300)
    assert.ok(w.last().room.log.every(m => m.kind === 'system'))
    for (let i = 0; i < 9; i++) assert.ok((await submit(w, locale, '@ada hi ' + i)).notice)
    assert.match((await submit(w, locale, '@ada hi')).error, zh ? /待处理消息过多/ : /queue is full/)
    assert.equal(w.last().room.pending.length, 8)
  })
}

test('longest member lists keep full handles and quota text within view limits', async () => {
  const w = world()
  w.state.bots = Array.from({length:32}, (_, i) => ({
    id:String(i), handle:'a'.repeat(30) + String(i).padStart(2,'0'), name:'a'.repeat(48)
  }))
  await w.invite(32)
  for (const locale of ['zh','en','de']) {
    const field = (await view(w,'compose',locale)).fields[0]
    assert.ok(field.description.length <= 300)
    assert.match(field.description, /模型额度|model quota/)
    assert.match(field.description, /…[。.]/)
    for (const tag of field.description.match(/@\w+/g)) assert.equal(tag.length, 33)
  }
  await w.send('@all hi')
  for (const locale of ['zh','en']) {
    const data = await view(w,'history',locale)
    checkList(data)
    assert.ok(data.rows[0].subtitle.length >= 290)
  }
})

test('Kettu loads the localized catalog, original views and bilingual tool description', () => {
  const { entry, manifest } = world().plugin
  assert.equal(manifest.version, '0.0.1')
  assert.equal(entry.kettu, '>=0.1.108')
  assert.equal(manifest.license, 'AGPL-3.0-only')
  assert.equal(typeof manifest.description, 'string')
  assert.deepEqual(entry.views.map(v => v.id), ['room','history','groups','compose','message','members','invite','new-group'])
  for (const texts of [entry.title, entry.description, ...entry.views.map(v => v.title)]) {
    assert.match(texts['zh-CN'], /\p{Script=Han}/u)
    assert.match(texts.en, /[a-z]/i)
    assert.doesNotMatch(texts.en, /\p{Script=Han}/u)
  }
  const help = entry.tools.find(tool => tool.name === 'group_help')
  assert.equal(typeof help.description, 'string')
  assert.match(help.description, /密钥/)
  assert.match(help.description, /secrets/)
  assert.doesNotMatch(help.description, /\n/)
  assert.ok(help.description.length <= 4000)
})

test('a late retry stays idempotent when long replies evict the original from the log', async () => {
  const w = world()
  w.state.bots = Array.from({length:16}, (_, i) => ({id:String(i), handle:'bot' + i}))
  await w.invite(16)
  await w.ui('room_limits', { limits: { maxMessages: 20 } })
  await w.send('@all report')
  w.state.status = 'delivered'
  w.state.reply = 'x'.repeat(3100)
  for (let i = 0; i < 31; i++) await w.wake()
  assert.equal(w.last().round, null)
  assert.equal(w.state.handoffs.length, 16)
  assert.ok(w.last().room.log.every(m => m.kind === 'bot'))
  const restart = world({storage:Object.fromEntries(w.plugin.storage)})
  const retry = await restart.send('@all report')
  assert.equal(retry.accepted, 'first')
  assert.equal(restart.state.handoffs.length, 0)
  assert.equal(retry.room.seq, w.last().room.seq)
})

test('a failed request still resumes the asker but provides no answer to cite', async () => {
  const w = world()
  await w.invite()
  await w.send('@ada hi')
  w.state.status = 'delivered'
  w.state.reply = '@ben input?'
  await w.wake()
  await w.wake()
  w.state.status = 'expired'
  await w.wake()
  assert.deepEqual(w.last().room.log.at(-1).a, {tag:'ben',reason:'expired'})
  await w.wake()
  w.state.status = 'delivered'
  w.state.reply = 'no input available'
  await w.wake()
  assert.deepEqual(w.state.handoffs.map(job => job.bot), ['a','b','a'])
  assert.equal(w.last().room.log.at(-1).re, undefined)
})

test('group_help still returns ticket replies and the page labels who asked', async () => {
  const w = world()
  const [ada] = (await w.invite()).room.people
  await w.ui('authorize', {key:ada.key, on:true})
  const help = async input => JSON.parse(await w.plugin.tool('group_help',
    {host:'local',group:'home',...input}, {session:'ada-chat'}))
  const {ticket} = await help({op:'post',to:'ben',text:'what color?'})
  await w.wake()
  w.state.status = 'delivered'
  w.state.reply = 'blue'
  await w.wake()
  assert.deepEqual(w.last().room.log.at(-1).re, {kind:'ask', tag:'ada'})
  assert.deepEqual(await help({op:'read',ticket}), {status:'closed',replies:[['ben','blue']]})
})

test('terminal Bot statuses keep their cause and continue to the next member', async () => {
  for (const status of ['failed','expired','cancelled','approval_timeout','delivered']) {
    const w = world()
    await w.invite()
    await w.send('@ada @ben hi')
    w.state.status = status
    w.state.reply = ''
    await w.wake()
    const notice = w.last().room.log.at(-1)
    assert.equal(notice.e, 'unfinished')
    assert.deepEqual(notice.a, {tag:'ada',reason:status === 'delivered' ? 'empty' : status})
    await w.wake()
    assert.deepEqual(w.state.handoffs.map(h => h.bot), ['a','b'])
    assert.equal(w.last().round.current.tag, 'ben')
  }
})

test('interrupted handoff and waiting deadline never submit the same job again', async () => {
  const w = world()
  await w.invite()
  await w.send('@ada hi')
  const storage = Object.fromEntries(w.plugin.storage)
  const room = storage['groups-v3-home']
  room.active.phase = 'sending'
  delete room.active.state
  delete room.active.job.request
  const interrupted = world({storage})
  await interrupted.wake()
  assert.equal(interrupted.last().room.log.at(-1).a.reason, 'unknown_submit')
  assert.equal(interrupted.state.handoffs.length, 0)
  w.plugin.clock.now += 600001
  await w.wake()
  assert.equal(w.last().room.log.at(-1).a.reason, 'turn_deadline_unconfirmed')
  assert.equal(w.last().room.log.at(-1).a.minutes, 10)
  assert.equal(w.state.handoffs.length, 1)
})

test('paired-host and scan failures give distinct structured warnings', async () => {
  const unavailable = world({remoteHosts() { throw Error('offline') }})
  const open = await unavailable.ui('open')
  assert.deepEqual(open.warning, {code:'hosts_unavailable',a:{}})
  assert.equal(open.bots.length, 3)
  const silent = world({remoteStreamSend() { throw Error('no peer') }})
  silent.state.hosts = [{id:'peer',name:'Laptop',platform:'linux',online:true}]
  assert.deepEqual((await silent.ui('scan')).warning, {code:'scan_failed',a:{}})
})

test('page validation identifies the rejected operation without leaking raw exceptions', async () => {
  const w = world()
  w.state.hosts = [{id:'peer',name:'Desk',platform:'linux',online:true}]
  const [ada] = (await w.invite()).room.people
  const cases = [
    ['pick',{id:'lost'},'missing_group'],
    ['rename',{title:' '},'name_required'],
    ['share',{host:'unknown'},'missing_host'],
    ['share',{host:'peer',id:'missing',on:true},'refresh_local'],
    ['invite',{key:'missing'},'refresh_members'],
    ['invite',{key:ada.key},'already_joined'],
    ['remove',{key:'missing'},'missing_member'],
    ['send',{client:'c',room:'lost',text:'hi'},'switched'],
    ['send',{text:'hi'},'invalid_client'],
    ['send',{client:'c',text:' '},'no_text'],
    ['send',{client:'c',text:'@'},'invalid_mention']
  ]
  for (const [type, fields, code] of cases) {
    const start = w.plugin.posted.length
    const {error,shared} = await w.ui(type, fields, 'second')
    assert.deepEqual(w.plugin.posted.slice(start).map(p => p.frame), ['second'])
    if (type === 'share') assert.deepEqual(shared, [])
    assert.equal(error.code, code)
    assert.deepEqual(error.a, {})
    if (type === 'send') assert.equal(error.client, fields.client ?? '')
  }
  await w.send('@ada hi')
  assert.equal((await w.ui('stop', {token:'old'})).error.code, 'stale_round')
  const broken = world({storage:{'groups-v3':{rooms:['missing']}}})
  assert.deepEqual((await broken.send('hi')).error, {code:'storage_read',a:{},client:'first'})
})

test('Bot cards expose only normalized, portable avatar fields', async () => {
  const w = world()
  const legacy = {architect:'fox',sentinel:'penguin',scribe:'bear',courier:'rabbit',
    compass:'lion',anvil:'elephant',spark:'whale'}
  const preset = preset => ({kind:'preset',preset,palette:'indigo'})
  const letters = text => ({kind:'monogram',text,palette:'plum'})
  const invalid = [null, preset('__proto__'), preset('constructor'), preset(['bear']),
    {...preset('bear'), palette:'url(secret)'}, letters('  '), letters({}), letters('x'.repeat(20000)),
    letters('🐰🐰a'), {kind:'pack',file:'private.svg'}, {kind:'image',file:'private.png'}]
  const avatars = [...Object.keys(legacy).map(preset), {...letters('  🐰A '),file:'secret'}, ...invalid]
  w.state.bots = avatars.map((avatar,i) => ({id:String(i),handle:'b'+i,avatar}))
  const page = await w.ui('open')
  assert.deepEqual(page.bots.map(b => b.avatar),
    [...Object.values(legacy).map(preset), letters('🐰A'), ...invalid.map(() => null)])
})

// Kettu 0.1.109 moved its twelve built-in animals into the "origami" avatar pack, so list_bots
// now describes them as pack avatars with file names. The same figures must be recognized.
const packFiles = {file:'avatar-idle.a260d2b250bc.svg', rigFile:'avatar-rig.49d8defc0e60.json',
  stateFiles:{idle:'avatar-idle.a260d2b250bc.svg', working:'avatar-working.be5cb483c2d9.svg',
    needs:'avatar-needs.5f0316001eec.svg', paused:'avatar-paused.36926f769418.svg',
    done:'avatar-done.bc846214f794.svg'}}
const origami = (avatarId,palette,extra) =>
  ({kind:'pack',packId:'origami',avatarId,mode:'tinted',palette,...packFiles,...extra})
const packDetails = /avatar-idle|stateFiles|rigFile|packId/

test('Kettu 0.1.109 origami pack avatars show the same animals and palettes', async () => {
  const w = world()
  const shown = (preset,palette) => ({kind:'preset',preset,palette})
  const cases = [
    [origami('fox','fox'), shown('fox','fox')],
    [origami('penguin','cyan'), shown('penguin','cyan')],
    [origami('owl','indigo'), shown('owl','indigo')],
    [origami('whale','plum'), shown('whale','plum')],
    [origami('turtle','sage'), shown('turtle','sage')],
    [origami('rabbit','rose'), shown('rabbit','rose')],
    [origami('bear','slate'), shown('bear','slate')],
    // Without a usable palette the animal keeps the pack's own default.
    [origami('lamb',undefined), shown('lamb','cyan')],
    [origami('lion','url(secret)'), shown('lion','amber')],
    // Other packs and unknown figures have no drawing here.
    [origami('fox','fox',{packId:'pixel-pets'}), null],
    [origami('dragon','fox'), null],
    [origami('__proto__','fox'), null],
    [origami(['fox'],'fox'), null],
    [{kind:'pack',packId:'origami',palette:'fox'}, null]
  ]
  w.state.bots = cases.map(([avatar],i) => ({id:String(i),handle:'b'+i,avatar}))
  const page = await w.ui('open')
  assert.deepEqual(page.bots.map(b => b.avatar), cases.map(([,expected]) => expected))
  assert.doesNotMatch(JSON.stringify(page), packDetails)
})

test('members and shared cards follow an origami pack avatar without its file names', async () => {
  const w = world()
  const owl = {kind:'preset',preset:'owl',palette:'indigo'}
  w.state.hosts = [{id:'peer', name:'Laptop', platform:'linux', online:true}]
  w.state.bots = [{...bots[0],avatar:origami('fox','rose')},bots[1]]
  await w.invite()
  assert.deepEqual(w.last().room.people.map(b => b.avatar), [{kind:'preset',preset:'fox',palette:'rose'},null])
  // A Bot that changes its animal in Kettu is followed on the next refresh.
  w.state.bots = [{...bots[0],avatar:origami('owl','indigo')},bots[1]]
  assert.deepEqual((await w.ui('open')).room.people[0].avatar, owl)
  await w.ui('scan')
  const {channel,payload:{key}} = w.plugin.remoteSent.at(-1)
  await w.ui('share',{id:'a',host:'peer',on:true})
  const receive = payload => w.plugin.emit('remote.message',{channel,fromHostId:'peer',payload})
  await receive({op:'list',key})
  const sent = w.plugin.remoteSent.at(-1).payload
  assert.deepEqual(sent.bots[0].avatar, owl)
  assert.doesNotMatch(JSON.stringify(sent), packDetails)
  await receive({op:'cards',key,bots:[{...bots[2],avatar:origami('whale','plum')}]})
  assert.deepEqual(w.last().bots.find(b => b.host === 'peer').avatar, {kind:'preset',preset:'whale',palette:'plum'})
  assert.doesNotMatch(JSON.stringify(Object.fromEntries(w.plugin.storage)), packDetails)
})

test('roster refresh overrides saved avatars, including null, without updating old storage', async () => {
  const w = world()
  const original = {kind:'preset',preset:'fox',palette:'rose'}
  w.state.bots = [{...bots[0],avatar:original},bots[1]]
  await w.invite()
  const storage = Object.fromEntries(w.plugin.storage)
  const saved = storage['groups-v3-home'].people
  assert.deepEqual(saved[0].avatar, original)
  delete saved[1].avatar
  const restarted = world({storage})
  const next = {kind:'monogram',text:'B',palette:'amber'}
  restarted.state.bots = bots.map(b => ({...b,avatar:next}))
  assert.deepEqual((await restarted.ui('open')).room.people.map(b => b.avatar), [next,next])
  restarted.state.bots = [{...bots[0],avatar:{kind:'image',file:'a.png'}}]
  assert.equal((await restarted.ui('open')).room.people[0].avatar, null)
  restarted.state.bots = []
  assert.deepEqual((await restarted.ui('open')).room.people.map(b => b.avatar), [original,null])
  assert.deepEqual(Object.fromEntries(restarted.plugin.storage), storage)
})

test('shared cards filter files both ways and accept peers without avatars', async () => {
  const w = world()
  w.state.hosts = [{id:'peer', name:'Laptop', platform:'linux', online:true}]
  const avatar = {kind:'preset',preset:'rabbit',palette:'indigo'}
  w.state.bots = [{...bots[0],avatar:{...avatar,file:'secret.png'}}]
  await w.ui('scan')
  const {channel,payload:{key}} = w.plugin.remoteSent.at(-1)
  await w.ui('share',{id:'a',host:'peer',on:true})
  const receive = payload => w.plugin.emit('remote.message',{channel,fromHostId:'peer',payload})
  await receive({op:'list',key})
  const sent = w.plugin.remoteSent.at(-1).payload
  assert.deepEqual(sent.bots[0].avatar, avatar)
  assert.ok(!JSON.stringify(sent).includes('secret'))
  await receive({op:'cards',key,bots:[bots[0],{...bots[1],avatar:{...avatar,preset:'courier'}},
    {...bots[2],avatar:{...avatar,kind:'pack',file:'secret'}}]})
  const peers = w.last().bots.filter(b => b.host === 'peer')
  assert.deepEqual(peers.map(b => b.avatar), [null,avatar,null])
  for (const b of peers) await w.ui('invite',{key:b.key})
  assert.deepEqual(w.last().room.people.map(b => b.avatar), [null,avatar,null])
})

test('sync publishes only changed local cards without affecting a turn, warnings or storage', async ctx => {
  let hostReads = 0
  const w = world({remoteHosts() { hostReads++; throw Error('offline') }})
  await w.invite()
  const before = await w.send('@ada hello')
  const {plugin,state} = w
  const writes = ctx.mock.method(plugin.storage,'set')
  const count = plugin.posted.length
  const refreshes = plugin.refreshes.length
  await w.ui('sync')
  assert.equal(plugin.posted.length,count)
  const avatar = {kind:'preset',preset:'lion',palette:'amber'}
  state.bots = [{...bots[0],avatar},...bots.slice(1)]
  const msg = await w.ui('sync')
  assert.equal(msg.sync,true)
  assert.ok(!Object.hasOwn(msg,'done'))
  assert.deepEqual(msg.warning,{code:'hosts_unavailable',a:{}})
  assert.deepEqual(msg.room.people[0].avatar,avatar)
  assert.deepEqual(msg.bots[0].avatar,avatar)
  assert.deepEqual(msg.round,before.round)
  assert.deepEqual(msg.room.log,before.room.log)
  await w.ui('sync')
  assert.equal(plugin.posted.length,count+1)
  assert.equal(hostReads,1)
  assert.equal(writes.mock.callCount(),0)
  assert.equal(plugin.refreshes.length,refreshes)
  assert.equal(state.handoffs.length,1)
  state.status = 'delivered'
  state.reply = 'work complete'
  await w.wake()
  assert.equal(w.last().room.log.at(-1).text,'work complete')
})

test('a failed sync is silent and retains the known roster until a successful read', async () => {
  let fail = false
  const w = world({toolsCall({name}) {
    assert.equal(name,'list_bots')
    if (fail) throw Error('temporary failure')
    return {text:'',data:{bots}}
  }})
  await w.invite()
  const count = w.plugin.posted.length
  fail = true
  await w.ui('sync')
  assert.equal(w.plugin.posted.length,count)
  const msg = await w.ui('rename',{title:'New'})
  assert.equal(msg.room.people[0].state,'ok')
  assert.equal(msg.bots.length,bots.length)
  assert.ok(!msg.warning && !msg.error)
  fail = false
  await w.ui('sync')
  assert.equal(w.plugin.posted.length,count+1)
})

const receivePeer = (w,payload,fromHostId='peer') => w.plugin.emit('remote.message',{
  channel:'botgroups-v3',fromHostId,payload
})

test('peer cards and verified answers update all saved memberships and the live directory', async () => {
  const w = world()
  w.state.bots = []
  w.state.hosts = [{id:'peer',name:'Laptop',platform:'linux',online:true}]
  const fox = {kind:'preset',preset:'fox',palette:'fox'}
  const lion = {kind:'preset',preset:'lion',palette:'amber'}
  const letters = {kind:'monogram',text:'AX',palette:'sage'}
  const bad = {...fox,preset:'__proto__',file:'secret'}
  async function scan(avatar) {
    await w.ui('scan')
    const {key} = w.plugin.remoteSent.at(-1).payload
    await receivePeer(w,{op:'cards',key,bots:[{...bots[0],avatar}]})
  }
  await scan(fox)
  const key = w.last().bots[0].key
  await w.ui('invite',{key})
  const other = (await w.ui('create',{title:'Two'})).room.id
  await w.ui('invite',{key,room:other})
  await w.ui('pick',{id:'home'})
  function verify(avatar) {
    assert.deepEqual(w.last().room.people[0].avatar,avatar)
    assert.deepEqual(w.last().bots[0].avatar,avatar)
    for (const id of ['home',other]) {
      assert.deepEqual(w.plugin.storage.get('groups-v3-'+id).people[0].avatar,avatar)
    }
  }
  await scan({...lion,file:'secret'})
  verify(lion)
  await scan(bad)
  verify(lion)
  await scan()
  verify(lion)
  await w.send('@ada hello')
  const ask = w.plugin.remoteSent.at(-1).payload
  assert.equal(ask.op,'ask')
  const answer = {op:'answer',key:ask.key,status:'running'}
  await receivePeer(w,{...answer,avatar:letters},'stranger')
  await receivePeer(w,{...answer,avatar:bad})
  verify(lion)
  await receivePeer(w,{...answer,avatar:letters})
  verify(letters)
  await receivePeer(w,{...answer,status:'delivered',text:'legacy'})
  verify(letters)
  assert.equal(w.last().room.log.at(-1).text,'legacy')
  await w.send('@ada again','second')
  const second = w.plugin.remoteSent.at(-1).payload
  await receivePeer(w,{op:'answer',key:second.key,status:'delivered',text:'ok',avatar:{...fox,preset:'architect'}})
  verify(fox)
  await scan(null)
  verify(null)
})

test('outgoing answers validate the current shared avatar and survive roster failures', async () => {
  const w = world()
  w.state.hosts = [{id:'peer',name:'Laptop',platform:'linux',online:true}]
  const fox = {kind:'preset',preset:'fox',palette:'fox'}
  const letters = {kind:'monogram',text:'AX',palette:'sage'}
  w.state.bots = [{...bots[0],avatar:fox}]
  await w.ui('open')
  await w.ui('share',{host:'peer',id:'a',on:true})
  const key = 'a'.repeat(24)
  const reply = () => w.plugin.remoteSent.at(-1).payload
  await receivePeer(w,{op:'ask',key,id:'a',body:{text:'hi'}})
  assert.deepEqual(reply(),{op:'answer',key,status:'running',avatar:fox})
  w.state.status = 'delivered'
  w.state.reply = 'ok'
  w.state.bots = [{...bots[0],avatar:{...letters,file:'secret'}}]
  await receivePeer(w,{op:'poll',key})
  assert.deepEqual(reply(),{op:'answer',key,status:'delivered',text:'ok',avatar:letters})
  w.state.bots = [{...bots[0],avatar:{kind:'image',file:'secret'}}]
  await receivePeer(w,{op:'poll',key})
  assert.equal(reply().avatar,null)
  w.state.bots = null
  await receivePeer(w,{op:'poll',key})
  assert.deepEqual(reply(),{op:'answer',key,status:'delivered',text:'ok'})
  await receivePeer(w,{op:'poll',key},'stranger')
  assert.deepEqual(reply(),{op:'answer',key,status:'error'})
})

test('serving a peer does not consume a local avatar change before the page syncs', async () => {
  const w = world()
  w.state.hosts = [{id:'peer',name:'Laptop',platform:'linux',online:true}]
  await w.invite(1)
  await w.ui('share',{host:'peer',id:'a',on:true})
  const key = 'c'.repeat(24)
  for (const [op,preset] of [['list','rabbit'],['ask','bear']]) {
    const avatar = {kind:'preset',preset,palette:'plum'}
    w.state.bots = [{...bots[0],avatar},...bots.slice(1)]
    const count = w.plugin.posted.length
    await receivePeer(w,{op,key,id:'a',body:{text:'hi'}})
    const peer = w.plugin.remoteSent.at(-1).payload
    assert.deepEqual(op === 'list' ? peer.bots[0].avatar : peer.avatar,avatar)
    const page = await w.ui('sync')
    assert.equal(w.plugin.posted.length,count+1,op)
    assert.deepEqual(page.room.people[0].avatar,avatar)
  }
})

test('a native double tap only posts once, but a deliberate repeat is allowed', async () => {
  const w = world()
  await w.invite()
  const post = () => submit(w, 'en', '@ben hello')
  assert.deepEqual(await post(), await post())
  const count = () => w.room().log.filter(m => m.kind === 'owner').length
  assert.equal(count(), 1)
  w.plugin.clock.now += 2100
  await post()
  assert.equal(count(), 2)
})

test('official harness injects the workspace, providers and settings into a new room', async () => {
  const project = { projectKey:'repo', projectName:'Repo', projectPath:'/repo' }
  const w = world({
    workspace: { projects:[project], agents:[{id:'codex', name:'Codex', state:'ready'}] },
    providers: [{id:'demo', name:'Demo', models:[]}],
    settings: { defaultExecutionMode:'discuss', defaultTurnTimeoutMinutes:0, defaultMaxRounds:7 }
  })
  const page = await w.ui('open')
  assert.deepEqual(page.projects, [{key:'repo', name:'Repo', path:'/repo'}])
  assert.equal(page.models.agents[0].id, 'codex')
  assert.equal(page.models.providers[0].id, 'demo')
  assert.equal(page.room.executionMode, 'discuss')
  assert.deepEqual(page.defaults.limits, {maxRounds:7, maxMessages:10, turnTimeoutMinutes:0})
})

test('official SDK reads only the matching new turn on start and reuse', async () => {
  const session = {id:'official', project:'/scratch', agent:'codex', mode:'read-only', state:'ready'}
  const turns = []
  let lastReply
  const add = (text, reply) => {
    lastReply = reply
    turns.push(historyTurn(turns.length + 1, 'codex', text, reply, [
      {title:'check', status:'failed', output:'PRIVATE_TEST_OUTPUT'}
    ]))
  }
  const w = world({
    sessionsEnabled:true, sessions:[session], turns:{official:turns},
    toolsCall({name,input}) {
      if (name === 'list_bots') return {data:{bots}}
      if (name === 'get_session') return {data:{id:input.id, last_reply:lastReply}}
      if (name === 'start_session') {
        add(input.prompt, 'first')
        return {data:{id:session.id, agent:'codex', project:'/scratch', mode:{id:'read-only', name:'Read only'}}}
      }
      throw Error(name)
    },
    sessionsSend({id,text}) {
      add(text, 'second')
      return {id, delivered:'sent'}
    }
  })
  await w.invite(1)
  await w.send('@ada first')
  await w.plugin.emit('session.turnEnded',{session, outcome:'end_turn'})
  assert.equal(w.room().log.at(-1).text, 'first')
  await w.send('@ada second','next')
  await w.plugin.emit('session.activityChanged',{session})
  await w.wake()
  const replies = w.room().log.filter(m => m.kind === 'bot')
  assert.deepEqual(replies.map(m => m.text), ['first','second'])
  assert.deepEqual(replies[1].tools, [{name:'check',status:'error'}])
  assert.equal(w.plugin.toolCalls.filter(t => t.name === 'start_session').length, 1)
})

test('large photos, tool histories and catalogs fit without mutating the source or losing receipts', async () => {
  const photo = {kind:'photo',src:'data:image/jpeg;base64,/9j/' + 'A'.repeat(5968)}
  const initial = world()
  await initial.invite()
  const room = initial.room()
  room.log = Array.from({length:140},(_,i)=>({id:i+1,kind:'bot',who:'Ada',tag:'ada',at:i,
    text:'群聊'.repeat(100),tools:Array.from({length:32},()=>({name:'t'.repeat(80),status:'ok'}))}))
  room.seq = 140
  room.people = Array.from({length:32},(_,i)=>({...room.people[0],id:String(i),
    key:JSON.stringify(['local',String(i)]),tag:'ada'+i,customAvatar:photo}))
  const ids = Array.from({length:20},(_,i)=>i ? i.toString().padStart(24,'0') : 'home')
  const storage = {'groups-v3':{schemaVersion:2,rooms:ids,selected:'home',shared:[],jobs:[]}}
  for (const id of ids) storage['groups-v3-'+id] = id==='home'?room:{...room,id,people:[],log:[],avatar:photo}
  const w = world({storage})
  w.state.bots = Array.from({length:1400},(_,i)=>({id:'a'+i,handle:'ada'+i,description:'x'.repeat(140),name:'a'.repeat(48)}))
  const opened = await w.ui('open',{opId:'open-1'})
  assert.equal(opened.warning.code,'page_compact')
  assert.equal(opened.opId,'open-1')
  assert.equal(opened.room.log.at(-1).id,140)
  assert.equal(opened.room.people.length,32)
  assert.equal(opened.room.people[0].avatar.src,photo.src)
  await w.ui('sync')
  const saved = await w.ui('rename',{title:'Large',opId:'name-1'})
  assert.equal(saved.done,'rename')
  assert.equal(saved.opId,'name-1')
  assert.equal(w.room().log[0].tools.length,32)
  assert.equal(w.room(ids[1]).avatar.src,photo.src)
  await w.send('hello','large')
  await w.send('hello','large')
  assert.equal(w.room().log.filter(m=>m.client==='large').length,1)
  assert.ok(w.plugin.posted.every(p=>Buffer.byteLength(JSON.stringify(p.message))<=960*1024))
})

test('only a page request can open a local draft and older hosts retain the conversation', async () => {
  const project = {projectKey:'proj',projectName:'Demo',projectPath:'/work/demo'}
  const w = world({workspace:{projects:[project]}})
  await w.invite()
  await w.ui('room_workspace',{projectKey:project.projectKey})
  const original = structuredClone(w.room())
  const text = '/fix\nreview'
  for (const bad of ['   ','a'.repeat(100001),null]) {
    assert.equal((await w.ui('draft',{text:bad})).error.code,'draft_text')
  }
  assert.equal((await w.ui('draft',{text,room:'missing'})).error.code,'switched')
  assert.deepEqual(w.plugin.opened,[])
  const result = await w.ui('draft',{text,opId:'draft-1'})
  assert.equal(result.opId,'draft-1')
  if (process.env.KETTU_VERSION === 'v0.1.108') {
    assert.equal(result.error.code,'draft_unavailable')
    assert.deepEqual(w.plugin.opened,[])
  } else {
    assert.equal(result.done,'draft')
    assert.deepEqual(w.plugin.opened,[{kind:'compose',text,project:'proj',focus:true}])
    assert.equal(w.plugin.posted.at(-1).frame,'one')
  }
  assert.deepEqual(w.room(original.id),original)
  assert.equal(w.state.handoffs.length,0)
  await w.send('@ada hello')
  assert.equal(w.state.handoffs.length,1)
})
