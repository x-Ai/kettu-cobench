import assert from 'node:assert/strict'
import test from 'node:test'
import { bots, restart, world } from '../testing/world.js'

test('group names and capacity are enforced without blocking edits', async () => {
  const {ui} = world()
  const home = (await ui('open')).groups[0]
  for (const title of ['', '  ']) {
    const page = await ui('create', {title})
    assert.equal(page.error.code, 'name_required')
    assert.deepEqual(page.groups, [home])
  }
  const long = '群'.repeat(32)
  const first = await ui('create', {title:'  ' + long + 'more'})
  assert.equal(first.room.title, long)
  assert.equal(first.groups[0].id, first.room.id)
  assert.deepEqual(first.groups[1], home)
  for (const title of ['', '  ']) {
    const page = await ui('rename', {title})
    assert.equal(page.error.code, 'name_required')
    assert.deepEqual(page.groups, first.groups)
  }
  assert.equal((await ui('rename', {title:'  Alpha  '})).room.title, 'Alpha')
  assert.equal((await ui('rename', {title:' ' + long + '!'})).room.title, long)
  for (let i = 2; i < 20; i++) {
    const page = await ui('create', {title:'  Room ' + i + '  '})
    assert.equal(page.groups[0].title, 'Room ' + i)
    assert.equal(page.room.id, page.groups[0].id)
  }
  const full = await ui('create', {title:'Overflow'})
  assert.equal(full.error.code, 'group_limit')
  assert.equal(full.groups.length, 20)
  assert.deepEqual(full.groups.at(-1), home)
  assert.equal((await ui('pick', {id:'home'})).room.id, 'home')
  const edited = await ui('rename', {title:'Still here'})
  assert.equal(edited.room.title, 'Still here')
  assert.deepEqual(edited.groups.slice(0,-1), full.groups.slice(0,-1))
})

test('a restart restores the selected group after switching', async () => {
  const w = world()
  const id = (await w.ui('create', {title:'Two'})).room.id
  await w.ui('create', {title:'Three'})
  await w.ui('pick', {id})
  assert.equal((await restart(w).ui('open')).room.id, id)
})

test('invitations disambiguate handles and cap roles and membership', async () => {
  const w = world()
  w.state.bots = Array.from({length:33}, (_, i) => ({
    id:String(i), handle:i < 3 ? 'x' : 'bot' + i, description:'default'
  }))
  const {bots} = await w.ui('open')
  await w.ui('invite', {key:bots[0].key, role:'  ' + 'a'.repeat(141)})
  for (const {key} of bots.slice(1,32)) assert.equal((await w.ui('invite', {key})).done, 'invite')
  const page = await w.ui('invite', {key:bots[32].key})
  assert.equal(page.error.code, 'member_limit')
  assert.equal(page.room.people.length, 32)
  assert.deepEqual(page.room.people.slice(0,3).map(b => [b.tag,b.role]),
    [['x','a'.repeat(140)],['x_2','default'],['x_3','default']])
  for (const tag of ['x_3','x_2','x']) {
    assert.deepEqual((await w.send('@' + tag + ' hi',tag)).round.route.tags, [tag])
    await w.answer('ok')
  }
  assert.deepEqual(w.state.handoffs.map(h => h.bot), ['2','1','0'])
})

test('the invitation list excludes ineligible Bots and normalizes handles', async () => {
  const w = world()
  w.state.bots = [
    {paused:true}, {status:'paused'}, {collab:{private:true}}, {external:true}, {service:true},
    {takesJobs:true}, {takesJobs:false}, {id:undefined}, {handle:'中文'}, {handle:'two words'},
    {handle:'x'.repeat(33)}, {handle:'ADA'}, {handle:'X'.repeat(32)}
  ].map((fields,i) => ({id:String(i), handle:'bot' + i, ...fields}))
  assert.deepEqual((await w.ui('open')).bots.map(b => b.handle), ['ada','x'.repeat(32)])
})

test('role edits affect only this group and reach the next directory', async () => {
  const w = world()
  const [{key}] = (await w.invite()).room.people
  await w.ui('create', {title:'Two'})
  await w.invite()
  const edit = async role => (await w.ui('role', {key,role})).room.people[0].role
  assert.equal(await edit('  ' + 'x'.repeat(142)), 'x'.repeat(140))
  assert.equal(await edit('  '), '')
  assert.equal(await edit('  lead  '), 'lead')
  assert.equal((await w.ui('role', {key:'missing',role:'test'})).error.code, 'missing_member')
  await w.send('@ben check')
  assert.ok(w.state.handoffs[0].text.includes('["@ada","Ada","lead",'))
  assert.equal((await w.ui('pick', {id:'home'})).room.people[0].role, 'database')
})

test('saved memory is timestamped and travels with every handoff', async () => {
  const w = world()
  await w.invite()
  w.plugin.clock.now += 5000
  const memory = '记'.repeat(1500)
  const {room} = await w.ui('memory', {text:memory + 'tail'})
  assert.equal(room.memory, memory)
  assert.equal(room.memoryAt, w.plugin.clock.now)
  await w.send('@all hello')
  await w.answer('ok')
  await w.wake()
  assert.equal(w.state.handoffs.length, 2)
  for (const h of w.state.handoffs) assert.ok(h.text.includes(JSON.stringify(memory)))
})

for (const type of ['remove','stop']) {
  test(type + ' clears local work and excludes late replies', async () => {
    const w = world()
    const [ada,ben] = (await w.invite(3)).room.people
    const idle = await w.ui(type, {key:ben.key})
    assert.equal(idle.done, type)
    assert.deepEqual(idle.room.log.slice(3).map(m => m.e), type === 'remove' ? ['removed'] : [])
    const {round} = await w.send('@ada hello')
    await w.send('@cy next','next')
    const page = await w.ui(type, {key:ada.key, token:round.token})
    assert.equal(page.round, null)
    assert.deepEqual(page.room.pending, [])
    assert.deepEqual(page.room.log.slice(idle.room.log.length + 2).map(m => m.e),
      type === 'remove' ? ['members_changed','removed'] : ['stopped'])
    await w.answer('late')
    assert.deepEqual((await w.ui('open')).room.log, page.room.log)
    assert.equal(w.plugin.toolCalls.filter(c => c.name === 'read_bot_work').length, 0)
    assert.equal(w.state.handoffs.length, 1)
    if (type === 'remove') assert.equal((await w.send('@ada hi','retry')).error.code, 'unknown_tag')
  })
}

test('a restart preserves both groups and resumes active and queued work once', async () => {
  const w = world()
  const home = (await w.invite(1)).room
  await w.ui('create', {title:'Two'})
  const [{key}] = (await w.invite()).room.people
  await w.ui('role', {key,role:'lead'})
  await w.ui('authorize', {key,on:true})
  await w.ui('memory', {text:'shared'})
  await w.send('@ada first')
  const before = await w.send('@ben second','next')
  const next = restart(w)
  const page = await next.ui('open')
  assert.deepEqual(page.groups, before.groups)
  assert.deepEqual(page.room, before.room)
  assert.deepEqual(page.round, before.round)
  assert.deepEqual((await next.ui('pick', {id:'home'})).room, home)
  await next.ui('pick', {id:before.room.id})
  await next.answer('one')
  await next.wake()
  await next.answer('two')
  assert.deepEqual(next.state.handoffs.map(h => h.bot), ['b'])
  assert.deepEqual(next.last().room.log.slice(-2).map(m => [m.tag,m.text]), [['ada','one'],['ben','two']])
  assert.deepEqual(next.last().room.pending, [])
  assert.equal(next.last().round, null)
})

test('legacy routes and waiting notes recover structured round state', async () => {
  const w = world()
  await w.invite()
  await w.send('@ada @ben hi')
  const base = w.room()
  for (const [fields,mode,tags,note,state] of [
    [{route:'智能选择 · @ada、@ben'},'model',['ada','ben'],'等待你的确认','needs'],
    [{route:'按职责匹配 · @ada'},'keyword',['ada'],'等待电脑上线','host'],
    [{question:'@ben @ada hi'},'mention',['ben','ada'],'正在排队','queued'],
    [{question:'@所有人 hi'},'all',['ada','ben']],
    [{question:'help',ownerTag:'ben',queue:[]},'mention',['ada']],
    [{question:'choose',phase:'routing',job:null,queue:[]},'model',[]]
  ]) {
    const {route, state:oldState, ...rest} = base.active
    const room = {...base,note,active:{...rest,...fields}}
    const next = world({storage:{...Object.fromEntries(w.plugin.storage),'groups-v3-home':room}})
    const {round} = await next.ui('open')
    assert.deepEqual(round.route, {mode,tags})
    if (state) assert.equal(round.current.state, state)
    assert.equal(round.selecting, fields.phase === 'routing')
  }
})

test('a failed save lets the same client retry exactly once', async ctx => {
  const w = world()
  await w.invite()
  const write = ctx.mock.method(w.plugin.storage,'set', () => { throw Error('full') })
  assert.deepEqual((await w.send('@ada hi')).error, {code:'storage_write',a:{},client:'first'})
  assert.equal(w.state.handoffs.length, 0)
  assert.ok(!w.plugin.posted.some(p => p.message.accepted))
  write.mock.restore()
  const page = await w.send('@ada hi')
  assert.equal(page.round.current.tag, 'ada')
  assert.equal(w.state.handoffs.length, 1)
  assert.deepEqual(page.room.log.filter(m => m.kind === 'owner').map(m => m.client), ['first'])
})

test('a lost save after handoff records one uncertain submission without retrying', async ctx => {
  const w = world()
  await w.invite()
  const storage = w.plugin.storage
  const set = storage.set.bind(storage)
  const write = ctx.mock.method(storage,'set', (key,value) => {
    if (w.state.handoffs.length) throw Error('full')
    return set(key,value)
  })
  assert.equal((await w.send('@ada hi')).error.code, 'storage_write')
  write.mock.restore()
  await w.wake()
  await w.wake()
  assert.equal(w.last().round, null)
  assert.deepEqual(w.last().room.log.filter(m => m.e === 'unfinished').map(m => m.a.reason), ['unknown_submit'])
  assert.equal(w.state.handoffs.length, 1)
})

test('a paged data part restores the full Bot list', async () => {
  const body = JSON.stringify({bots:[bots[0],{...bots[1],description:'x'.repeat(300000)},bots[2]]})
  const w = world({toolsCall:() => ({parts:[{kind:'data',mimeType:'application/json',body}]})})
  const page = await w.ui('open')
  assert.deepEqual(page.bots.map(b => b.id), ['a','b','c'])
  assert.equal(page.bots[1].role, 'x'.repeat(140))
})

test('all is reserved for broadcast even when a member has that handle',async () => {
  const w = world()
  w.state.bots[0].handle = 'ALL'
  const {room} = await w.invite()
  const tag = room.people[0].tag
  const direct = await w.send('@'+tag+' hello')
  assert.deepEqual(direct.round.route,{mode:'mention',tags:[tag]})
  await w.answer('ok')
  assert.deepEqual(w.state.handoffs.map(h=>h.bot),['a'])
  for (const command of ['@all','@所有人']) {
    assert.deepEqual((await w.send(command,command)).round.route,{mode:'all',tags:[tag,'ben']})
    await w.answer('first')
    await w.wake()
    await w.answer('second')
  }
  assert.deepEqual(w.state.handoffs.map(h=>h.bot),['a','a','b','a','b'])
})

test('an old all member gets a free tag, preserving active and queued destinations',async () => {
  const w = world()
  await w.invite(3)
  await w.send('@ada @ben start')
  await w.send('@ada later','next')
  const room = w.room()
  Object.assign(room.people[0],{tag:'all',handle:'all'})
  room.people[2].tag = 'all_2'
  room.active.job.tag = 'all'
  room.active.route.tags[0] = 'all'
  room.pending[0].tags = ['all']
  room.pending.push({seq:room.seq,text:'help',tags:['ben'],from:'all'})
  const next = restart(w)
  const opened = await next.ui('open')
  assert.deepEqual(opened.room.people.map(b=>b.tag),['all_3','ben','all_2'])
  assert.equal(opened.round.current.tag,'all_3')
  assert.deepEqual(opened.round.route.tags,['all_3','ben'])
  await next.answer('ok')
  assert.equal(next.room().pending[1].from,'all_3')
  await next.wake()
  await next.answer('ok')
  await next.wake()
  assert.deepEqual(next.last().round.route,{mode:'mention',tags:['all_3']})
  assert.deepEqual(next.state.handoffs.map(h=>h.bot),['b','a'])
  assert.equal((await restart(next).ui('open')).room.people[0].tag,'all_3')
})
