import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { loadPluginFromSource } from '../testing/sdk.js'
import { messages } from '../sh.kettu/ui/i18n.js'
import { recipients } from '../sh.kettu/ui/text.js'
import { bots, fullGroup, pair, world } from '../testing/world.js'

const question = {op:'post',host:'local',group:'home',to:'ben',text:'help?'}
const failures = page => page.room.log.filter(m => m.e === 'unfinished').map(m => m.a.reason)
const answers = w => w.last().room.log.filter(m => m.kind === 'bot').map(m => [m.tag,m.text])

async function withHelp() {
  const w = world()
  const [{key}] = (await w.invite(3)).room.people
  await w.ui('authorize',{key,on:true})
  return {w,revoke:() => w.ui('authorize',{key,on:false})}
}

test('revoking queued help preserves the owner round and queue', async () => {
  const {w,revoke} = await withHelp()
  const ben = w.last().room.people[1]
  w.state.bots[1].mainSessionId = 'ben-chat'
  await w.ui('authorize',{key:ben.key,on:true})
  const {round} = await w.send('@ben first')
  const {ticket} = await w.help(question)
  await w.send('@cy second','next')
  const other = await w.help({...question,to:'cy',text:'other help'},'ben-chat')
  assert.equal(w.room().pending[0].ticket, ticket)
  const page = await revoke()
  assert.deepEqual({
    token:page.round?.token, current:page.round?.current,
    pending:w.room().pending.map(q => q.ticket || q.text)
  }, {token:round.token,current:round.current,pending:['@cy second',other.ticket]})
  await w.answer('first answer')
  await w.wake()
  assert.deepEqual(w.state.handoffs.map(h => h.bot), ['b','c'])
})

test('revoking active help starts the next owner round', async () => {
  const {w,revoke} = await withHelp()
  await w.help(question)
  await w.wake()
  assert.equal(w.last().round.current.tag, 'ben')
  await w.send('@cy next')
  const page = await revoke()
  assert.equal(page.room.log.at(-1).e, 'help_disabled')
  await w.wake()
  assert.deepEqual(w.state.handoffs.map(h => h.bot), ['b','c'])
  assert.equal(w.last().round.current.tag, 'cy')
  assert.deepEqual(w.last().room.pending, [])
})

test('one failed work read leaves the request open for its answer', async () => {
  const w = world()
  await w.invite()
  const {round} = await w.send('@ada hi')
  w.state.read = () => ({failed:true,text:'temporary failure'})
  await w.wake()
  const during = w.last()
  w.state.read = null
  await w.answer('recovered')
  const reads = w.plugin.toolCalls.filter(c => c.name === 'read_bot_work')
  assert.deepEqual({
    token:during.round?.token, waiting:during.round?.current?.tag, failures:failures(w.last()),
    requests:reads.map(c => c.input.requestId), answers:answers(w)
  }, {
    token:round.token, waiting:'ada', failures:[], requests:['job-1','job-1'], answers:[['ada','recovered']]
  })
  assert.equal(w.last().round, null)
})

for (const stage of ['submission','polling']) {
  test('remote ' + stage + ' resumes after reconnecting', async () => {
    const {A,B,net,join,settle} = pair()
    await join()
    if (stage === 'submission') net.up = false
    await A.send('@rex hello')
    await settle()
    if (stage === 'polling') {
      assert.equal(B.state.handoffs.length, 1)
      net.up = false
      await A.wake()
      await settle()
    }
    const during = A.last()
    net.up = true
    B.state.status = 'delivered'
    B.state.reply = 'back online'
    await A.wake()
    await settle()
    await A.wake()
    await settle()
    assert.deepEqual({
      waiting:during.round?.current?.tag, failures:failures(A.last()),
      ...(stage === 'submission' && {state:during.round?.current?.state}),
      handoffs:B.state.handoffs.map(h => h.bot), answers:answers(A)
    }, {
      waiting:'rex', failures:[], handoffs:['r'], answers:[['rex','back online']],
      ...(stage === 'submission' && {state:'host'})
    })
    assert.equal(A.last().round, null)
  })
}

test('a continuation tells the asker when help failed', async () => {
  const w = world()
  await w.invite()
  await w.send('@ada start')
  await w.answer('@ben which port?')
  await w.wake()
  w.state.status = 'failed'
  await w.wake()
  assert.deepEqual(failures(w.last()), ['failed'])
  await w.wake()
  const resume = w.state.handoffs[2]
  assert.equal(resume.bot, 'a')
  assert.doesNotMatch(resume.text, /已经回答/)
  assert.match(resume.text, /未完成|没有完成|未能回答|没有回答|失败/)
})

for (const [op,reason] of [['bogus',/不支持|unsupported/i],['read',/host/i],['post',/host/i]]) {
  test('help diagnoses ' + op + ' without a host', async () => {
    const fields = op === 'read' ? {ticket:'a'.repeat(24)} : {to:'ben',text:'help?'}
    await assert.rejects(world().help({op,group:'home',...fields}), reason)
  })
}

test('discovery excludes this computer from the list and scan', async () => {
  const w = world()
  w.state.hosts = [
    {id:'self',name:'Here',online:true,platform:'linux',isSelf:true},
    {id:'peer',name:'Desk',online:true,platform:'linux'}
  ]
  const page = await w.ui('scan')
  assert.deepEqual({
    hosts:page.hosts.map(h => h.id), targets:w.plugin.remoteSent.map(m => m.hostId)
  }, {hosts:['peer'],targets:['peer']})
})

async function scriptLimit() {
  const plugin = loadPluginFromSource({
    manifest:JSON.parse(readFileSync('plugin.json','utf8')),
    source:readFileSync('sh.kettu/main.js','utf8') + '\nexports.group_help = () => messages.group_limit'
  })
  return plugin.tool('group_help',{op:'list'})
}

for (const source of ['script','page']) {
  test(source + ' group limits use product wording in both languages', async () => {
    const pair = source === 'script' ? await scriptLimit() : messages.group_limit
    assert.equal(pair.length, 2)
    for (const line of pair) assert.match(line, /20/)
    assert.doesNotMatch(pair.join(' '), /示例|example/i)
  })
}

test('cut English replies stay in English', async () => {
  const w = world()
  await w.invite()
  await w.send('@ada hello')
  w.state.read = ({requestId:id,botId}) => ({
    data:{request:{id,botId,status:'delivered'},reply:'English answer',reply_cut:true}
  })
  await w.wake()
  const reply = w.room().log.at(-1)
  assert.equal(reply.kind, 'bot')
  assert.match(reply.text, /^English answer/)
  assert.doesNotMatch(reply.text, /\p{Script=Han}/u)
})

const edge = limit => 'x'.repeat(limit - 1) + '😀tail'

for (const [field,limit,read] of [
  ['reply',3100,async (w,text) => {
    await w.send('@ada hi')
    await w.answer(text)
    return w.last().room.log.at(-1).text
  }],
  ['title',32,async (w,title) => (await w.ui('create',{title})).room.title],
  ['role',140,async (w,role) => {
    const {key} = w.last().room.people[0]
    return (await w.ui('role',{key,role})).room.people[0].role
  }]
]) {
  test('a clipped ' + field + ' preserves whole emoji', async () => {
    const w = world()
    await w.invite()
    const value = await read(w,edge(limit))
    assert.ok(value.startsWith('x'.repeat(limit - 1)))
    assert.ok(value.isWellFormed(), field + ' ends in a lone surrogate')
  })
}

for (const view of ['history','groups']) {
  test(view + ' previews preserve whole emoji', async () => {
    const w = world()
    await w.invite()
    await w.send('@ada hi')
    const prefix = view === 'groups' ? 'Ada: ' : ''
    await w.answer(edge(300 - prefix.length))
    const {rows} = await w.plugin.hook('view.data',{view,locale:'en',params:{group:'home'}})
    assert.ok(rows[0].subtitle.startsWith(prefix + 'xxx'))
    assert.ok(rows[0].subtitle.isWellFormed(), view + ' ends in a lone surrogate')
  })
}

test('a clipped handoff preserves whole emoji', async () => {
  const w = world()
  await fullGroup(w,'"')
  await w.ui('memory',{text:'m'.repeat(1500)})
  // The extra letter puts a surrogate pair across the current body limit.
  await w.send('@all x' + '😀'.repeat(897))
  const {text} = w.state.handoffs[0]
  assert.ok(text.isWellFormed(), 'handoff ends in a lone surrogate')
})

for (const source of ['script','page']) {
  test(source + ' recognizes adjacent mentions but ignores email addresses', async () => {
    const w = world()
    const {room} = await w.invite(3)
    const text = '@ada@ben 看看 mail@cy.example'
    const route = source === 'script' ? (await w.send(text)).round.route : recipients(text,room.people)
    assert.deepEqual(route, {mode:'mention',tags:['ada','ben']})
    if (source === 'script') {
      await w.answer('one')
      await w.wake()
      assert.deepEqual(w.state.handoffs.map(h => h.bot), ['a','b'])
    }
  })
}

test('a roster rename updates members but leaves authors intact', async () => {
  const w = world()
  await w.invite()
  await w.send('@ada hello')
  await w.answer('hello')
  w.state.bots[0].name = 'Ada Lovelace'
  const {room,bots} = await w.ui('sync')
  assert.equal(bots[0].name, 'Ada Lovelace')
  assert.equal(room.log.at(-1).who, 'Ada')
  assert.equal(room.people[0].name, 'Ada Lovelace')
})

test('a successful sync clears the roster warning', async () => {
  const w = world()
  await w.invite()
  w.state.bots = null
  assert.equal((await w.ui('open')).warning.code, 'bots_unavailable')
  w.state.bots = bots
  const page = await w.ui('sync')
  assert.equal(page.sync, true)
  assert.equal(page.room.people[0].state, 'ok')
  assert.ok(!page.warning, 'sync still displays ' + page.warning?.code)
})

test('native compose dispatches before returning', async () => {
  const w = world()
  await w.invite()
  const result = await w.plugin.hook('view.action',{
    view:'compose', action:'send', locale:'en', params:{group:'home'}, values:{text:'@ben now'}
  })
  assert.equal(result.notice, 'Sent')
  assert.deepEqual(w.state.handoffs.map(h => h.bot), ['b'])
})

test('a quote-heavy handoff keeps the question and final rule', async () => {
  const w = world({settings:{defaultExecutionMode:'discuss'}})
  await fullGroup(w,'"')
  const question = '@all ' + '"'.repeat(1792) + 'END'
  await w.send(question)
  const {text} = w.state.handoffs[0]
  assert.ok(text.length <= 12000)
  assert.deepEqual({
    question:text.includes(JSON.stringify(question)) || text.includes(question),
    finalRule:text.includes('参考上下文里的发言编号、发言人和内容，避免复述。建议在 300 字内。')
  }, {question:true,finalRule:true})
})

for (const handle of [undefined,null,42]) {
  const roster = [bots[0],{id:'bad',handle},bots[1]]
  test('list_bots skips a handle of ' + handle + ' without losing valid Bots', async () => {
    const w = world()
    w.state.bots = roster
    const page = await w.ui('open')
    assert.deepEqual(page.bots.map(b => b.handle), ['ada','ben'])
    assert.ok(!page.warning)
  })

  test('cards skip a handle of ' + handle + ' without losing valid Bots', async () => {
    const {A,settle} = pair()
    await A.ui('scan')
    await settle()
    const {key} = A.plugin.remoteSent.at(-1).payload
    await A.receive('B',{op:'cards',key,bots:roster})
    assert.deepEqual(A.last().bots.filter(b => b.host === 'B').map(b => b.handle), ['ada','ben'])
    assert.equal(A.last().hosts[0].found, 2)
  })
}
