import assert from 'node:assert/strict'
import test from 'node:test'
import { fullGroup, restart, world } from '../testing/world.js'

const order = w => w.state.handoffs.map(h => h.bot)
const events = w => w.last().room.log.filter(m => m.e).map(m => m.e)

for (const mention of ['@所有人','@all']) {
  test(mention + ' reaches every member once within handoff limits', async () => {
    const w = world()
    await fullGroup(w,'x')
    await w.ui('room_limits', { limits: { maxMessages: 40 } })
    const text = (mention + ' ').padEnd(1800,'q')
    const {round} = await w.send(text)
    assert.deepEqual(round.route, {mode:'all',tags:w.state.bots.map(b => b.handle)})
    for (let i = 0; i < 32; i++) {
      if (i) await w.wake()
      assert.equal(w.last().round.current.tag, w.state.bots[i].handle)
      await w.answer('answer ' + i + 'x'.repeat(800))
    }
    assert.equal(w.last().round, null)
    assert.deepEqual(order(w), w.state.bots.map(b => b.id))
    for (const h of w.state.handoffs) {
      assert.equal(h.mode, 'default')
      assert.ok(h.title.length > 0 && h.title.length <= 80)
      assert.ok(h.text.length <= 12000 && h.text.includes(text))
      assert.ok(h.contextSummary.length <= 4000 && JSON.parse(h.contextSummary).length)
    }
  })
}

test('handoff context retrieves the three strongest older matches before the last nine messages', async () => {
  const w = world()
  await w.invite()
  const older = ['lunch plans','sql','sql index','sql index latency','query latency','unrelated']
  const recent = Array.from({length:8}, (_,i) => 'recent ' + i + 'x'.repeat(300))
  const room = w.room()
  room.log = [...older,...recent].map((text,i) => ({
    id:i+1, kind:'bot', who:'Ben', tag:'ben', at:w.plugin.clock.now, text
  }))
  room.seq = room.log.length
  const next = restart(w)
  const question = '@ada sql index query latency ' + 'z'.repeat(900)
  await next.send(question)
  const rows = JSON.parse(next.state.handoffs[0].contextSummary)
  assert.deepEqual(rows.map(row => row[2]), [
    'sql index latency','query latency','sql index',
    ...recent.map(text => text.slice(0,260)),question.slice(0,790)
  ])
  const sparse = restart(w)
  await sparse.send('@ada lunch')
  const matches = JSON.parse(sparse.state.handoffs[0].contextSummary)
  assert.deepEqual(matches.slice(0,-9).map(row => row[2]), ['lunch plans'])
})

test('escaped quotes fit both the handoff and context limits', async () => {
  const w = world()
  await fullGroup(w,'"')
  const question = '@' + w.state.bots[0].handle + ' ' + '"'.repeat(1766)
  for (let i = 0; i < 5; i++) {
    await w.send(question,'quote-' + i)
    await w.answer('"'.repeat(3000))
  }
  assert.equal(w.state.handoffs.length, 5)
  for (const {text,contextSummary} of w.state.handoffs) {
    assert.ok(text.length > 0 && text.length <= 12000)
    assert.ok(contextSummary.length <= 4000)
    assert.equal(JSON.parse(contextSummary).at(-1)[2], question.slice(0,790))
  }
})

test('each member gets a fresh deadline and cut replies keep a visible marker', async () => {
  const w = world()
  await w.invite()
  await w.send('@ada @ben status')
  w.plugin.clock.now += 9 * 60000
  w.state.read = ({requestId:id,botId}) => ({
    data:{request:{id,botId,status:'delivered'},reply:'partial answer',reply_cut:true}
  })
  await w.wake()
  assert.match(w.room().log.at(-1).text, /^partial answer…/)
  w.state.read = null
  await w.wake()
  const since = w.plugin.clock.now
  w.plugin.clock.now += 5 * 60000
  await w.wake()
  assert.deepEqual(w.last().round.current, {tag:'ben',state:'working',since})
  await w.answer('second answer')
  assert.equal(w.last().room.log.at(-1).text, 'second answer')
})

const dan = {id:'d', handle:'dan', name:'Dan', description:'docs'}

test('model picks are cleaned and capped or replaced by one role match', async () => {
  for (const [tags, expected] of [
    [[null,42,{},'absent','@BEN','Cy','ben','@ada','dan'], ['ben','cy','ada']],
    [[], null], ['ben', null], [['nobody'], null]
  ]) {
    const w = world({modelsAsk:() => ({json:{tags},text:JSON.stringify({tags})})})
    w.state.bots.push(dan)
    await w.invite(4)
    await w.send('database')
    await w.plugin.advance(0)
    assert.deepEqual(w.last().round.route, {mode:expected ? 'model' : 'keyword', tags:expected ?? ['ada']})
    w.state.status = 'delivered'
    w.state.reply = 'done'
    await w.plugin.advance(17500)
    assert.equal(w.last().round, null)
    assert.deepEqual(order(w), expected ? ['b','c','a'] : ['a'])
    assert.equal(w.plugin.questions.length, 1)
  }
})

test('late picks cannot override a timeout, a stop or a new selection', async () => {
  for (const scenario of ['timeout','stop','next']) {
    const first = Promise.withResolvers()
    const second = Promise.withResolvers()
    const calls = [first,second]
    const w = world({modelsAsk:() => calls.shift().promise})
    await w.invite()
    const {round} = await w.send('database')
    if (scenario === 'timeout') {
      await w.plugin.advance(80000)
      assert.ok(w.last().round.selecting)
      await w.plugin.advance(500)
      assert.deepEqual(w.last().round.route, {mode:'keyword',tags:['ada']})
    } else {
      await w.ui('stop', {token:round.token})
      assert.equal(w.last().round, null)
      if (scenario === 'next') assert.ok((await w.send('testing','next')).round.selecting)
    }
    const before = w.room()
    first.resolve({json:{tags:['ben']},text:'{"tags":["ben"]}'})
    await w.plugin.advance(0)
    assert.deepEqual(w.room(), before)
    assert.deepEqual(order(w), [])
    if (scenario === 'timeout') await w.wake()
    if (scenario === 'next') {
      second.resolve({json:{tags:['ada']},text:'{"tags":["ada"]}'})
      await w.plugin.advance(0)
    }
    assert.deepEqual(order(w), scenario === 'stop' ? [] : ['a'])
  }
})

test('role matching handles singletons, Chinese, the 55% cutoff and ties', async () => {
  for (const [roles,question,expected] of [
    [['solo'],'unrelated',['ada']],
    [['存储优化','前端开发'],'如何优化索引',['ada']],
    // Scores are 20, 11 and 10.
    [['database frontend docs','database sql','database ui'],'database frontend docs sql ui',['ada','ben']],
    [Array(4).fill('review'),'review',['ada','ben','cy']]
  ]) {
    const w = world({modelsAsk() { throw Error('offline') }})
    w.state.bots.push(dan)
    roles.forEach((role,i) => { w.state.bots[i].description = role })
    await w.invite(roles.length)
    await w.send(question)
    await w.plugin.advance(0)
    assert.deepEqual(w.last().round.route, {mode:'keyword',tags:expected})
    assert.equal(w.plugin.questions.length, 1)
  }
})

test('the 3.5 second timer drains separate rounds in order without future context', async () => {
  const w = world()
  await w.invite(3)
  const {round} = await w.send('@ada @ben first')
  await w.send('@cy second','second')
  await w.send('@ada third','third')
  assert.equal(w.last().round.waiting, 2)
  w.state.status = 'delivered'
  w.state.reply = 'ok'
  const tokens = []
  for (const [i,bot] of ['a','b','c','a'].entries()) {
    const current = w.last().round
    tokens.push(current.token)
    assert.equal(w.state.handoffs[i].bot, bot)
    assert.equal(w.state.handoffs.length, i+1)
    await w.plugin.advance(3499)
    assert.deepEqual(w.last().round, current)
    await w.plugin.advance(1)
    if (i < 3) await w.plugin.advance(3500)
  }
  assert.equal(tokens[1], round.token)
  assert.equal(new Set(tokens).size, 3)
  const contexts = w.state.handoffs.map(h => h.contextSummary)
  assert.match(contexts[1], /first/)
  assert.doesNotMatch(contexts[1], /second|third/)
  assert.match(contexts[2], /second/)
  assert.doesNotMatch(contexts[2], /third/)
  assert.match(contexts[3], /third/)
  assert.equal(w.last().round, null)
  assert.deepEqual(w.last().room.pending, [])
  assert.equal(w.plugin.pendingTimers(), 0)
})

test('history evicts the oldest rows at both size limits', async () => {
  for (const [count,length] of [[160,10],[16,3000]]) {
    const w = world()
    await w.invite()
    const room = w.room()
    room.seq = count
    room.log = Array.from({length:count}, (_,i) => ({
      id:i+1, kind:'bot', who:'Ada', tag:'ada', at:w.plugin.clock.now, text:'x'.repeat(length)
    }))
    if (count === 160) {
      room.recentClients = Array.from({length:160}, (_,i) => 'old-' + i)
      Object.assign(room.log[0], {kind:'owner',who:'我',tag:'',client:'evicted'})
    }
    const next = restart(w)
    if (count === 160) {
      const {rows} = await next.plugin.hook('view.data',{view:'history',locale:'en',params:{group:'home'}})
      assert.deepEqual(rows.map(row => row.id), Array.from({length:60}, (_,i) => 'm' + (160-i)))
    }
    const page = await next.send('@ada hello')
    if (count === 160) {
      assert.deepEqual(next.room().recentClients, [...room.recentClients.slice(1),'evicted'])
      assert.equal((await next.send('retry','evicted')).room.seq, page.room.seq)
      assert.equal((await next.send('@ada new','old-0')).room.seq, page.room.seq + 1)
    }
    assert.deepEqual(page.room.log.map(m => m.id), Array.from({length:count}, (_,i) => i+2))
    assert.ok(page.room.log.reduce((n,m) => n + m.text.length,0) <= 48000)
    if (length === 3000) {
      await next.answer('y'.repeat(2990))
      const log = next.last().room.log
      assert.equal(log.reduce((n,m) => n + m.text.length,0), 48000)
      assert.equal(log[0].id, 2)
    }
  }
})

async function discussion(question, replies, limits) {
  const w = world()
  w.state.bots.push(dan, {id:'e',handle:'eve'})
  await w.invite(5)
  if (limits) await w.ui('room_limits', { limits })
  await w.send(question)
  for (const reply of replies) {
    if (!w.last().round?.current) await w.wake()
    await w.answer(reply)
  }
  assert.equal(w.last().round, null)
  return w
}

test('two nested requests unwind in order and reject a third level', async () => {
  const w = await discussion('@ada start', [
    'checking\n＠ben，which color?', '@cy：check tests?', '@dan docs?', '@dan retry?', '@cy again?'
  ])
  assert.deepEqual(order(w), ['a','b','c','b','a'])
  assert.deepEqual(w.state.handoffs.map(h => h.text.includes('最后单独写一行')),
    [true,true,false,false,false])
  assert.match(w.state.handoffs[1].text, /@ada .*which color\?/)
  assert.match(w.state.handoffs[2].text, /@ben .*check tests\?/)
  const log = w.last().room.log
  assert.deepEqual(log.filter(m => m.e === 'round_limit_reached').map(m => m.a), [{tag:'dan',maxRounds:3}])
  assert.deepEqual(log.filter(m => m.kind === 'bot').map(m => m.re), [
    undefined, {kind:'ask',tag:'ada'}, {kind:'ask',tag:'ben'}, {kind:'back',tag:'cy'}, {kind:'back',tag:'ben'}
  ])
})

test('only final questions are forwarded and invalid targets leave a notice', async () => {
  for (const [replies, refused] of [
    [['@ada help?'],'ada'], [['@absent help?'],'absent'],
    [['@ben help?','@ada help?','done'],'ada'],
    [['@ben help?\nfinished'],null], [['@ben'],null]
  ]) {
    const w = await discussion('@ada start', replies)
    assert.deepEqual(order(w), replies.length === 1 ? ['a'] : ['a','b','a'])
    const notices = w.last().room.log.filter(m => m.e === 'not_forwarded')
    assert.deepEqual(notices.map(m => m.a.tag), refused ? [refused] : [])
  }
})

test('repeated requests reserve room for returns within eight handoffs', async () => {
  const ask = '@dan help?'
  const w = await discussion('@ada @ben @cy start', [ask,'ok',ask,ask,'ok',ask,ask], { maxMessages: 8 })
  assert.deepEqual(order(w), ['a','d','a','b','d','b','c'])
  assert.deepEqual(events(w).slice(5), ['message_limit_reached'])
  const full = await discussion('@ada @ben @cy @dan start',
    ['@eve help?','ok',ask,'@eve help?','ok',ask,'@eve help?','ok'], { maxMessages: 8 })
  assert.deepEqual(order(full), ['a','e','a','b','e','b','c','d'])
  assert.deepEqual(events(full).slice(5), ['message_limit_reached'])
})

test('two live groups progress independently across switches', async () => {
  const w = world()
  await w.invite()
  await w.send('@ada first')
  const id = (await w.ui('create', {title:'Other'})).room.id
  await w.invite()
  const page = await w.send('@ben second')
  assert.deepEqual(page.groups.map(g => [g.id,g.live,g.current]), [[id,true,'ben'],['home',true,'ada']])
  w.state.read = ({requestId:id,botId}) => ({
    data:{request:{id,botId,status:botId === 'a' ? 'delivered' : 'running'},reply:'home only'}
  })
  await w.wake()
  assert.equal(w.last().room.id, id)
  assert.equal(w.last().round.current.tag, 'ben')
  assert.deepEqual(w.last().room.log, page.room.log)
  const home = await w.ui('pick', {id:'home'})
  assert.equal(home.room.log.at(-1).text, 'home only')
  assert.equal(home.round, null)
  w.state.read = null
  await w.answer('other only')
  assert.deepEqual(w.last().room.log, home.room.log)
  assert.equal((await w.ui('pick', {id})).room.log.at(-1).text, 'other only')
})

test('a paused Bot or unreadable roster skips only that turn', async () => {
  for (const reason of ['unavailable','invalid_roster']) {
    const w = world()
    await w.invite(3)
    await w.send('@all hello')
    await w.answer('first')
    const bots = w.state.bots
    if (reason === 'unavailable') bots[1].paused = true
    else w.state.bots = null
    await w.wake()
    assert.deepEqual(w.last().room.log.at(-1).a, {tag:'ben',reason})
    w.state.bots = bots
    await w.wake()
    assert.deepEqual(order(w), ['a','c'])
    assert.equal(w.last().round.current.tag, 'cy')
  }
})

test('missing, mismatched and empty work results retain their failure codes', async () => {
  for (const [reason, response] of [
    ['missing_request',{data:{}}],
    ['wrong_request',{data:{request:{id:'other',botId:'a'}}}],
    ['wrong_request',{data:{request:{id:'job',botId:'b'}}}],
    ['invalid_data',{}]
  ]) {
    const w = world({toolsCall({name}) {
      if (name === 'list_bots') return {data:{bots:w.state.bots}}
      if (name === 'handoff_to_bot' && reason !== 'missing_request') return {data:{requestId:'job'}}
      return response
    }})
    await w.invite()
    await w.send('@ada hi')
    await w.wake()
    const notice = w.last().room.log.at(-1)
    assert.equal(notice.e, 'unfinished')
    assert.deepEqual(notice.a, {tag:'ada',reason})
    assert.equal(w.last().round, null)
  }
})
