import assert from 'node:assert/strict'
import test from 'node:test'
import { world, pair } from '../testing/world.js'

const far = (id, host = 'B') => JSON.stringify([host, id])
const size = payload => Buffer.byteLength(JSON.stringify(payload))

// B is prepared while the two computers cannot see each other, so that no answer of the
// other computer lands between a command and the reading of its acknowledgement.
async function setup(prepare = async () => {}) {
  const net = pair({groups:true})
  net.net.up = false
  await net.B.invite(1)
  await prepare(net.B)
  net.net.up = true
  // A command, and what the page was told once both computers went quiet.
  async function run(w, type, fields) {
    const from = w.plugin.posted.length
    await w.ui(type, fields)
    await net.settle()
    const news = w.plugin.posted.slice(from).map(p => p.message)
    return {page:w.last(), news, ack:news.find(m => m.done || m.accepted || m.error) || {}}
  }
  return {...net, run}
}

test('the page lists the groups of every paired computer by machine and opens one', async () => {
  const {A, B, run} = await setup(B => B.ui('create', {title:'Ops'}))
  const ops = B.last().room.id
  await B.ui('pick', {id:'home'})
  const {page} = await run(A, 'open')
  assert.equal(page.sync, true)
  assert.deepEqual(page.machines, [{id:'B', name:'Desk B', online:true, state:'ok'}])
  assert.deepEqual(page.groups.map(g => [g.host, g.id, g.title, g.n]),
    [[undefined,'home','我的群聊',0], ['B',far(ops),'Ops',0], ['B',far('home'),'我的群聊',1]])
  assert.equal(page.room.id, 'home')
  assert.equal((await A.ui('pick', {id:far('f'.repeat(24))})).error.code, 'missing_group')
  const loading = await A.ui('pick', {id:far('home')})
  assert.equal(loading.room.id, far('home'))
  assert.equal(loading.room.away, 'loading')
  assert.equal(loading.room.title, '我的群聊')
  const {page:open} = await run(A, 'open')
  assert.equal(open.room.away, undefined)
  assert.deepEqual([open.room.id, open.room.rid, open.room.host, open.room.hostName], [far('home'),'home','B','Desk B'])
  assert.deepEqual(open.room.people.map(b => [b.tag, b.host, b.label, b.state]), [['rex','B','Desk B','ok']])
  assert.deepEqual(open.room.log.map(m => [m.e, m.a.host, m.a.label]), [['joined','B','Desk B']])
  assert.deepEqual(open.far.bots.map(b => [b.handle, b.host, b.label]), [['rex','B','Desk B']])
  // The groups of this computer stay what they were, also for the other computer.
  assert.equal(A.room('home').people.length, 0)
  assert.deepEqual(A.plugin.storage.get('groups-v3').remote, {host:'B', id:'home', title:'我的群聊'})
  // The other computer lists this one's groups in the same way, once its page asks.
  const {page:other} = await run(B, 'open')
  assert.deepEqual(other.groups.map(g => [g.host, g.rid || g.id]), [[undefined,ops],[undefined,'home'],['A','home']])
  assert.equal(other.room.id, 'home')
})

test('a message from another computer runs on the group\'s own computer and its progress comes back', async () => {
  const {A, B, run, settle} = await setup()
  await run(A, 'open')
  await run(A, 'pick', {id:far('home')})
  const sent = await run(A, 'send', {text:'@rex hi', client:'c1'})
  assert.equal(sent.ack.accepted, 'c1')
  assert.deepEqual(B.state.handoffs.map(h => h.bot), ['r'])
  assert.equal(A.state.handoffs.length, 0)
  assert.equal(sent.page.round.current.tag, 'rex')
  assert.deepEqual(sent.page.round.route, {mode:'mention', tags:['rex']})
  assert.equal(sent.page.room.log.at(-1).client, 'c1')
  assert.equal(sent.page.groups.at(-1).live, true)
  // A second try of the same message is answered again, and sent only once.
  assert.equal((await run(A, 'send', {text:'@rex hi', client:'c1'})).ack.accepted, 'c1')
  assert.equal(B.room('home').log.filter(m => m.client === 'c1').length, 1)
  B.state.read = ({requestId:id, botId}) => ({data:{request:{id, botId, status:'delivered', sessionId:'private-session'}, reply:'pong'}})
  await B.wake()
  await settle()
  const done = A.last()
  assert.equal(done.round, null)
  assert.deepEqual([done.room.log.at(-1).text, done.room.log.at(-1).source, done.room.log.at(-1).sid], ['pong','Desk B',undefined])
  assert.equal(B.last().room.log.at(-1).sid, 'private-session')
  assert.equal(done.groups.at(-1).unread, 1)
  const wire = JSON.stringify([B.plugin.remoteSent, A.plugin.posted])
  assert.ok(!wire.includes('private-session'))
  await run(A, 'seen', {seq:done.room.seq})
  assert.equal(A.last().groups.at(-1).unread, 0)
  assert.equal(B.last().groups[0].unread, 0)
  assert.equal((await run(A, 'send', {text:'@ghost hi', client:'c2'})).ack.error.code, 'unknown_tag')
  assert.equal((await run(A, 'send', {text:'@ghost hi', client:'c2'})).ack.error.client, 'c2')
})

test('settings of a group on another computer are changed there, with the same checks', async () => {
  const {A, B, run} = await setup()
  await run(A, 'open')
  const {page} = await run(A, 'pick', {id:far('home')})
  const [rex] = page.room.people
  const before = B.plugin.posted.length
  for (const [type, fields] of [
    ['mode', {mode:'lead', key:rex.key}], ['memory', {text:'ship on Friday'}], ['rename', {title:'Release'}],
    ['role', {key:rex.key, role:'reviewer'}], ['authorize', {key:rex.key, on:true}]
  ]) assert.equal((await run(A, type, fields)).ack.done, type, type)
  const room = B.room('home')
  assert.deepEqual([room.lead, room.memory, room.title, room.people[0].role, room.people[0].canAsk],
    [rex.key, 'ship on Friday', 'Release', 'reviewer', true])
  const shown = A.last().room
  assert.deepEqual([shown.lead, shown.memory, shown.title, shown.people[0].role, shown.people[0].canAsk],
    [rex.key, 'ship on Friday', 'Release', 'reviewer', true])
  // The owner's own page sees the changes, and never an acknowledgement meant for a guest.
  const own = B.plugin.posted.slice(before).map(p => p.message)
  assert.equal(own.at(-1).room.title, 'Release')
  assert.ok(own.every(m => !m.done && !m.accepted && !m.error))
  assert.equal((await run(A, 'rename', {title:' '})).ack.error.code, 'name_required')
  assert.equal((await run(A, 'mode', {mode:'lead', key:'gone'})).ack.error.code, 'missing_member')
  assert.equal((await run(A, 'clear')).ack.error.code, 'confirm_required')
  for (const type of ['avatar','focus']) assert.equal((await A.ui(type, {})).error.code, 'far_only')
  await run(A, 'send', {text:'@rex hi', client:'c1'})
  assert.equal((await run(A, 'stop', {token:A.last().round.token})).ack.done, 'stop')
  assert.equal(B.room('home').active, null)
  assert.equal((await run(A, 'clear', {confirmed:true})).ack.done, 'clear')
  assert.deepEqual(A.last().room.log, [])
  assert.equal((await run(A, 'remove', {key:rex.key})).ack.done, 'remove')
  assert.deepEqual(A.last().room.people, [])
  const again = A.last().far.bots.find(b => b.handle === 'rex')
  assert.equal((await run(A, 'invite', {key:again.key, role:'second look'})).ack.done, 'invite')
  assert.deepEqual(B.room('home').people.map(b => [b.tag, b.role]), [['rex','second look']])
})

test('a computer can shut another one out of its groups and let it back in', async () => {
  const {A, B, run} = await setup()
  await run(A, 'open')
  await run(A, 'pick', {id:far('home')})
  await B.ui('open')
  assert.equal((await B.ui('guest', {host:'nobody', on:false})).error.code, 'missing_host')
  const shut = await run(B, 'guest', {host:'A', on:false})
  assert.equal(shut.ack.done, 'guest')
  assert.deepEqual(shut.page.closed, ['A'])
  assert.deepEqual(B.plugin.storage.get('groups-v3').closed, ['A'])
  const denied = A.last()
  assert.deepEqual(denied.machines, [{id:'B', name:'Desk B', online:true, state:'denied'}])
  assert.deepEqual(denied.groups.map(g => g.id), ['home'])
  assert.deepEqual([denied.room.away, denied.room.title, denied.room.hostName], ['denied','我的群聊','Desk B'])
  const refused = await run(A, 'send', {text:'@rex hi', client:'c1'})
  assert.deepEqual(refused.ack.error, {code:'far_denied', a:{name:'Desk B'}, client:'c1'})
  assert.equal(B.room('home').log.some(m => m.kind === 'owner'), false)
  assert.equal(B.state.handoffs.length, 0)
  // Nothing of a group leaves while it is shut, whatever the other computer asks.
  const leaked = B.plugin.remoteSent.filter(m => m.payload.op === 'state' && !m.payload.denied)
  const count = leaked.length
  await run(A, 'open')
  assert.equal(B.plugin.remoteSent.filter(m => m.payload.op === 'state' && !m.payload.denied).length, count)
  await run(B, 'guest', {host:'A', on:true})
  const {page} = await run(A, 'open')
  assert.equal(page.machines[0].state, 'ok')
  assert.equal(page.room.away, undefined)
  assert.equal(page.room.people[0].tag, 'rex')
})

test('an offline, silent or older computer is named as such and never blocks this one', async () => {
  const {A, B, net, run} = await setup()
  await run(A, 'open')
  await run(A, 'pick', {id:far('home')})
  net.up = false
  const off = await A.ui('open')
  assert.deepEqual(off.machines, [{id:'B', name:'Desk B', online:false, state:'offline'}])
  assert.equal(off.room.away, 'offline')
  assert.deepEqual(off.groups.map(g => g.id), ['home'])
  net.up = true
  await run(A, 'open')
  assert.equal(A.last().room.people[0].tag, 'rex')
  // The other computer goes away without this one knowing: the page is told at once.
  net.up = false
  const lost = await run(A, 'send', {text:'@rex hi', client:'c1'})
  assert.deepEqual(lost.ack.error, {code:'far_offline', a:{name:'Desk B'}, client:'c1'})
  assert.equal(B.state.handoffs.length, 0)

  const quiet = world({groups:true})
  quiet.state.hosts = [{id:'old', name:'Old desk', platform:'linux', online:true}]
  assert.equal((await quiet.ui('open')).machines[0].state, 'asking')
  assert.deepEqual(quiet.plugin.remoteSent.map(m => [m.hostId, m.payload.op, m.payload.room]), [['old','watch',null]])
  quiet.plugin.clock.now += 16000
  await quiet.ui('sync')
  assert.deepEqual(quiet.last().machines, [{id:'old', name:'Old desk', online:true, state:'silent'}])
  assert.equal(quiet.last().sync, true)
  assert.equal(quiet.last().room.id, 'home')
  // The remote deadline still expires before the page's acknowledgement timer.
  await quiet.receive('old', {op:'state', groups:[{id:'home', title:'Theirs', n:2}], sig:{}})
  await quiet.ui('pick', {id:far('home','old')})
  await quiet.ui('send', {text:'hello', client:'c9'})
  assert.equal(quiet.last().error, undefined)
  await quiet.plugin.advance(20000)
  assert.deepEqual(quiet.last().error, {code:'far_silent', a:{name:'Old desk'}, client:'c9'})
})

test('thumbnails, session ids and oversized transcripts stay on the group\'s own computer', async () => {
  const photo = {kind:'photo', src:'data:image/webp;base64,UklGRk4AAABXRUJQVlA4IEIAAAAQBACdASpAAEAAPm02mEkkIyKhIggAgA2JaQB2APwAACTYCvELjALiAAD+7kMf//iGej1Ml3//zBK/IN1yAAAAAAA='}
  const {A, B, run, settle, restartB} = await setup(async B => {
    const [rex] = B.last().room.people
    assert.equal((await B.ui('avatar', {target:'group', avatar:photo})).done, 'avatar')
    assert.equal((await B.ui('avatar', {target:'member', key:rex.key, avatar:photo})).done, 'avatar')
  })
  // 160 rows of 300 Chinese characters come to more than one message between computers holds.
  const room = B.room('home')
  for (let i = 0; i < 159; i++) room.log.push({id:++room.seq, at:1, who:'Rex', text:'汉'.repeat(300), tag:'rex', kind:'bot'})
  const owner = restartB()
  await run(A, 'open')
  const {page} = await run(A, 'pick', {id:far('home')})
  const sent = owner.plugin.remoteSent.map(m => size(m.payload))
  assert.ok(Math.max(...sent) < 256 * 1024, String(Math.max(...sent)))
  assert.ok(Math.max(...sent) > 100 * 1024)
  assert.ok(page.room.log.length > 100 && page.room.log.length < 160)
  assert.equal(page.warning.code,'page_compact')
  assert.equal(page.room.log.at(-1).id, room.seq)
  assert.equal(page.room.avatar, null)
  assert.equal(page.room.people[0].avatar, null)
  assert.equal(page.groups.at(-1).avatar, null)
  assert.ok(!JSON.stringify([owner.plugin.remoteSent, A.plugin.posted]).includes(photo.src))
  assert.equal((await owner.ui('open')).room.avatar.kind, 'photo')
  await settle()
  // An unchanged transcript does not travel again.
  const before = owner.plugin.remoteSent.length
  await run(A, 'memory', {text:'note'})
  await A.ui('sync')
  await settle()
  assert.ok(owner.plugin.remoteSent.slice(before).every(m => !m.payload.log && size(m.payload) < 8000))
  assert.equal(A.last().room.log.length, page.room.log.length)
})

test('deleting a group of another computer returns the page to this computer', async () => {
  const {A, B, run} = await setup(B => B.ui('create', {title:'Ops'}))
  const ops = B.last().room.id
  await run(A, 'open')
  await run(A, 'pick', {id:far(ops)})
  assert.equal((await run(A, 'delete')).ack.error.code, 'confirm_required')
  const gone = await run(A, 'delete', {confirmed:true})
  assert.equal(gone.ack.done, 'delete')
  assert.equal(gone.page.room.id, 'home')
  assert.deepEqual(gone.page.groups.map(g => g.id), ['home', far('home')])
  assert.equal(B.plugin.storage.has('groups-v3-' + ops), false)
  assert.equal(B.last().room.id, 'home')
  assert.equal(A.plugin.storage.get('groups-v3').remote, undefined)
  // A group deleted on its own computer also disappears from a page that shows it.
  await run(A, 'pick', {id:far('home')})
  await run(B, 'delete', {confirmed:true})
  assert.equal(A.last().room.id, 'home')
  assert.deepEqual(A.last().groups.map(g => g.id), ['home'])
})

test('the open group of another computer is found again after a restart, and creating here leaves it', async () => {
  const {A, B, run, restartA, settle} = await setup()
  await run(A, 'open')
  await run(A, 'pick', {id:far('home')})
  const next = restartA()
  const first = await next.ui('open')
  assert.equal(first.room.id, far('home'))
  assert.equal(first.room.away, 'loading')
  await settle()
  assert.equal(next.last().room.people[0].tag, 'rex')
  const made = await next.ui('create', {title:'Local'})
  assert.equal(made.done, 'create')
  assert.equal(made.room.title, 'Local')
  assert.equal(made.room.host, undefined)
  assert.equal(next.plugin.storage.get('groups-v3').remote, undefined)
  assert.equal(B.plugin.storage.get('groups-v3').rooms.length, 1)
  const broken = world({groups:true, storage:{...Object.fromEntries(A.plugin.storage),
    'groups-v3':{...A.plugin.storage.get('groups-v3'), remote:{host:'B', id:'../x'}}}})
  assert.equal((await broken.ui('open')).room.id, 'home')
})

test('what another computer sends is checked before it reaches the page', async () => {
  const w = world({groups:true})
  w.state.hosts = [{id:'peer', name:'Laptop', platform:'linux', online:true}, {id:'me', name:'Here', platform:'linux', online:true, isSelf:true}]
  await w.ui('open')
  await w.receive('peer', {op:'state', sig:{groups:'g'}, groups:[
    {id:'home', title:'T'.repeat(99), n:-1, unread:'many', live:1, last:{text:'x'.repeat(999), at:'now'}, avatar:{kind:'photo', src:'file:///etc/passwd'}},
    {id:'../../etc', title:'bad'}, null, {id:'a'.repeat(24), title:'Second', current:7}
  ]})
  const listed = w.last().groups.slice(1)
  assert.deepEqual(listed.map(g => g.rid), ['home','a'.repeat(24)])
  assert.deepEqual([listed[0].title.length, listed[0].n, listed[0].unread, listed[0].live, listed[0].avatar], [32,0,0,false,null])
  assert.deepEqual([listed[0].last.text.length, listed[0].last.at, listed[1].current], [240,0,null])
  await w.ui('pick', {id:far('home','peer')})
  const person = {key:'["local","x"]', id:'x', tag:'eve', handle:'eve', name:'Eve', host:'local', label:'本机', state:'ok'}
  await w.receive('peer', {op:'state', of:'home', sig:{}, log:[
    {id:1, kind:'bot', text:'hi', tag:'eve', who:'Eve', author:'["local","x"]', source:'local', sid:'s1', at:5},
    {id:2, kind:'bot', text:'mine', tag:'ada', who:'Ada', author:'["me","a"]', source:'Here'},
    {id:3, kind:'system', e:'picked', a:{mode:'model'}}, {id:'4', kind:'bot', text:'no id'}, {id:5, kind:'html', text:'<b>'},
    {id:6, kind:'owner', text:{toString() { return 'x' }}}
  ]})
  assert.equal(w.last().room.away, 'loading')
  await w.receive('peer', {op:'state', of:'home', sig:{}, view:{round:{route:{mode:'mention', tags:'eve'}, current:{tag:'eve', state:'working', sid:'s1'}, queue:[1,'ben']},
    room:{id:'home', title:'Theirs', replyMode:'shout', lead:5, memory:'m'.repeat(2000), pending:['x',3], seq:6,
      people:[person, {...person, key:'k2', tag:'<script>'}, {...person, key:'["me","a"]', tag:'ada', host:'me', label:'Here'}, 'nobody']}}})
  const {room, round} = w.last()
  assert.deepEqual(room.people.map(b => [b.tag, b.host, b.label]), [['eve','peer','Laptop'], ['ada','local','本机']])
  assert.deepEqual([room.replyMode, room.lead, room.memory.length, room.pending], ['auto', null, 1500, [3]])
  assert.deepEqual(room.log.map(m => [m.id, m.source, m.sid, m.text]),
    [[1,'Laptop',undefined,'hi'], [2,'local',undefined,'mine'], [3,undefined,undefined,''], [6,undefined,undefined,'']])
  assert.deepEqual(room.log[2].a, {mode:'model', tags:[]})
  assert.deepEqual(round, {token:'', route:{mode:'mention', tags:[]}, selecting:false,
    current:{tag:'eve', state:'working', since:0}, queue:['ben'], done:[], failed:[], waiting:0})
  // A state for a group that is not open, or from a computer that is not paired, changes nothing shown.
  await w.receive('peer', {op:'state', of:'a'.repeat(24), sig:{}, log:[{id:9, kind:'bot', text:'other room'}]})
  assert.equal(w.last().room.log.length, 4)
  await w.receive('peer', {op:'state', key:'f'.repeat(24), extra:{done:'rename', error:{code:'made_up'}}, sig:{}})
  assert.equal(w.last().sync, true)
  assert.equal(w.last().error, undefined)
})

test('a quiet group keeps its computer listed while the page asks again, and stops being sent when it does not', async () => {
  const {A, B, run, settle} = await setup()
  await run(A, 'open')
  await run(A, 'pick', {id:far('home')})
  const pages = A.plugin.posted.length
  for (let i = 0; i < 4; i++) {
    A.plugin.clock.now += 16000
    B.plugin.clock.now += 16000
    await A.ui('sync')
    await settle()
  }
  assert.equal(A.last().machines[0].state, 'ok')
  assert.equal(A.last().room.people[0].tag, 'rex')
  // Nothing changed, so the page was not told anything four times over.
  assert.equal(A.plugin.posted.length, pages)
  assert.ok(B.plugin.remoteSent.slice(-4).every(m => m.payload.op === 'state' && !m.payload.groups && !m.payload.view))
  // Once the page stops asking, the owner stops sending after 45 seconds.
  B.plugin.clock.now += 46000
  const sent = B.plugin.remoteSent.length
  await run(B, 'memory', {text:'later'})
  assert.equal(B.plugin.remoteSent.length, sent)
  assert.equal(A.last().room.memory, '')
  A.plugin.clock.now += 46000
  await A.ui('sync')
  await settle()
  assert.equal(A.last().room.memory, 'later')
})

test('with no paired computer nothing is asked and the page gets no machines', async () => {
  const w = world({groups:true})
  const page = await w.ui('open')
  assert.deepEqual(page.machines, [])
  assert.deepEqual(page.closed, [])
  assert.equal(page.far, undefined)
  w.plugin.clock.now += 60000
  await w.ui('sync')
  assert.deepEqual(w.plugin.remoteSent, [])
  assert.equal(w.plugin.storage.size, 0)
})

test('busy watch retries once, a busy page command keeps its client and is never replayed',async () => {
  const sent = []
  const w = world({groups:true, remoteStreamSend({payload}) {
    sent.push(payload)
    if (sent.length === 1 || payload.op === 'page') throw Error('busy')
  }})
  w.state.hosts = [{id:'B',name:'Desk B',online:true,platform:'linux'}]
  await w.ui('open')
  await w.plugin.advance(500)
  assert.deepEqual(sent.map(p=>p.op),['watch','watch'])
  await w.receive('B',{op:'state',groups:[{id:'home',title:'Other',n:1}],sig:{}})
  await w.ui('pick',{id:far('home')})
  await w.ui('send',{client:'one',text:'hello'})
  assert.equal(w.last().error.code,'far_busy')
  assert.equal(w.last().error.client,'one')
  await w.plugin.advance(21000)
  assert.equal(sent.filter(p=>p.op==='page').length,1)
})

test('forwarded settings return the local operation id, including a rejection', async () => {
  const {A,run}=await setup()
  await run(A,'open')
  await run(A,'pick',{id:far('home')})
  const saved = await run(A,'rename',{title:'OK',opId:'save-1'})
  assert.equal(saved.ack.opId,'save-1')
  const rejected = await run(A,'rename',{title:'',opId:'save-2'})
  assert.equal(rejected.ack.opId,'save-2')
  assert.equal(rejected.ack.error.code,'name_required')
})

test('a draft for a paired group stays in the local window and sends no page command', async () => {
  const {A,run}=await setup()
  await run(A,'open')
  await run(A,'pick',{id:far('home')})
  const before=A.plugin.remoteSent.length
  const result=await A.ui('draft',{text:'local edit'})
  if (process.env.KETTU_VERSION === 'v0.1.108') assert.equal(result.error.code,'draft_unavailable')
  else assert.deepEqual(A.plugin.opened,[{kind:'compose',text:'local edit',project:null,focus:true}])
  assert.doesNotMatch(JSON.stringify(A.plugin.remoteSent.slice(before)),/local edit/)
})

test('an over-limit edit leaves the saved room intact and reports the error to both pages', async () => {
  const {A,B,run,restartB} = await setup()
  const room = B.room('home')
  // Simulate a large legacy history, within the per-value limit before the edit.
  const tools = Array.from({length:32},()=>({name:'x'.repeat(80),status:'ok',detail:'y'.repeat(80)}))
  room.log = Array.from({length:159},(_,i)=>({id:i+1,at:i,who:'Rex',tag:'rex',kind:'bot',text:'ok',tools}))
  room.seq = room.log.length
  const remaining = 1024*1024 - 4096 - JSON.stringify(room).length
  assert.ok(remaining > 500 && remaining < room.log.length*300)
  for (const row of room.log) row.text += 'x'.repeat(Math.floor((remaining-500)/room.log.length))
  const owner = restartB()
  const memory = {text:'z'.repeat(1500),opId:'local-1'}
  await owner.ui('open')
  const tooBig = await owner.ui('memory',memory)
  assert.equal(tooBig.error?.code,'storage_full')
  assert.equal(tooBig.opId,'local-1')
  assert.equal(owner.room('home').memory,'')
  await run(A,'open')
  await run(A,'pick',{id:far('home')})
  const {ack} = await run(A,'memory',{...memory,opId:'remote-2'})
  assert.equal(ack.error?.code,'storage_full')
  assert.equal(ack.opId,'remote-2')
  assert.equal(owner.room('home').memory,'')
  assert.equal((await run(A,'memory',{text:'small'})).ack.done,'memory')
  assert.equal(owner.room('home').memory,'small')
})
