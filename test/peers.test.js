import assert from 'node:assert/strict'
import test from 'node:test'
import { pair, world } from '../testing/world.js'

const key = i => i.toString(16).padStart(24,'0')
const ask = i => ({op:'ask', key:key(i), id:'r', body:{text:'hello'}})
const sent = w => w.plugin.remoteSent.at(-1).payload
const jobs = w => w.plugin.storage.get('groups-v3').jobs

test('discovery exposes only Bots explicitly shared with the requesting computer', async () => {
  const {A,B,share,settle} = pair()
  const other = {id:'unlisted-id',handle:'ivy',name:'Ivy',description:'internal notes',mainSessionId:'hidden-chat'}
  B.state.bots.push(other)
  for (const n of [0,1]) {
    if (n) await share()
    await A.ui('scan')
    await settle()
    assert.equal(A.last().hosts[0].found, n)
    assert.deepEqual(A.last().bots.filter(b => b.host === 'B').map(b => b.handle), n ? ['rex'] : [])
  }
  assert.deepEqual(sent(B).bots.map(b => b.id), ['r'])
  const wire = JSON.stringify(B.plugin.remoteSent)
  for (const value of Object.values(other)) assert.ok(!wire.includes(value), value)
  await B.receive('C',{op:'list',key:key(1)})
  assert.equal(B.plugin.remoteSent.at(-1).hostId, 'C')
  assert.deepEqual(sent(B), {op:'cards',key:key(1),bots:[]})
})

test('sharing the same Bot does not grant access to another computer’s job', async () => {
  const w = world()
  w.state.hosts = ['P','Q'].map(id => ({id,name:id,online:true,platform:'linux'}))
  await w.ui('open')
  for (const {id:host} of w.state.hosts) {
    assert.equal((await w.ui('share',{host,id:'a',on:true})).done, 'share')
  }
  await w.receive('P',{...ask(1),id:'a'})
  assert.equal(sent(w).status, 'running')
  w.state.status = 'delivered'
  w.state.reply = 'answer for P'
  const poll = {op:'poll',key:key(1)}
  await w.receive('Q',poll)
  assert.equal(w.plugin.remoteSent.at(-1).hostId, 'Q')
  assert.deepEqual(sent(w), {op:'answer',key:key(1),status:'error'})
  await w.receive('P',poll)
  assert.equal(w.plugin.remoteSent.at(-1).hostId, 'P')
  assert.equal(sent(w).status, 'delivered')
  assert.equal(sent(w).text, 'answer for P')
})

test('offline peers leave the invitation list and scans skip them until reconnection', async () => {
  const {A,B,net,join,settle} = pair()
  await join()
  A.state.hosts.push({id:'desk',name:'',online:true,platform:'linux'})
  net.up = false
  const offline = await A.ui('open')
  assert.equal(offline.hosts.find(h => h.id === 'desk').name, 'desk')
  assert.equal(offline.hosts.find(h => h.id === 'B').online, false)
  assert.equal((await B.ui('open')).hosts[0].online, false)
  assert.equal(offline.room.people[0].state, 'offline')
  assert.ok(offline.bots.every(b => b.host !== 'B'))
  const before = A.plugin.remoteSent.length
  await A.ui('scan')
  assert.deepEqual(A.plugin.remoteSent.slice(before).map(m => m.hostId), ['desk'])
  net.up = true
  await A.ui('scan')
  await settle()
  assert.equal(A.last().room.people[0].state, 'ok')
  assert.deepEqual(A.last().bots.filter(b => b.host === 'B').map(b => b.handle), ['rex'])
})

test('a read-only remote turn survives a restart without touching the host group', async () => {
  const {A,B,join,settle,restartA} = pair()
  await join()
  const before = B.room()
  await A.send('@rex review')
  await settle()
  const request = sent(A)
  assert.equal(request.op, 'ask')
  assert.equal(A.last().round.current.tag, 'rex')
  const next = restartA()
  await next.ui('open')
  B.state.status = 'delivered'
  B.state.reply = 'approved'
  await next.wake()
  await settle()
  assert.deepEqual(sent(next), {op:'poll',key:request.key})
  assert.equal(B.state.handoffs.length, 1)
  const [job] = B.state.handoffs
  assert.equal(job.mode, 'read-only')
  assert.equal(job.bot, 'r')
  assert.match(job.text, /@rex review/)
  assert.match(job.contextSummary, /@rex review/)
  assert.deepEqual(B.room(), before)
  assert.equal(next.last().round, null)
  const reply = next.last().room.log.at(-1)
  assert.deepEqual([reply.tag,reply.text], ['rex','approved'])
})

for (const type of ['stop','remove']) {
  test(type + ' prevents further polls and ignores late remote answers', async () => {
    const {A,join,settle} = pair()
    const {key} = await join()
    const {round} = await A.send('@rex hi')
    await settle()
    const request = sent(A)
    await A.send('@rex next','next')
    const page = await A.ui(type,{key,token:round.token})
    assert.deepEqual(page.room.pending, [])
    assert.equal(page.round, null)
    await A.receive('B',{op:'answer',key:request.key,status:'delivered',text:'late'})
    await A.wake()
    await settle()
    assert.deepEqual((await A.ui('open')).room.log, page.room.log)
    assert.deepEqual(A.plugin.remoteSent.map(m => m.payload.op), ['list','ask'])
  })
}

test('revocation drops jobs and rejects pending and future requests', async () => {
  const {A,B,join,share,settle} = pair()
  await join()
  await A.send('@rex first')
  await settle()
  assert.equal(jobs(B).length, 1)
  await share(false)
  assert.deepEqual(jobs(B), [])
  await A.wake()
  await settle()
  await A.send('@rex again','second')
  await settle()
  const failures = A.last().room.log.filter(m => m.e === 'unfinished')
  assert.deepEqual(failures.map(m => m.a), Array(2).fill({tag:'rex',reason:'remote'}))
  assert.equal(A.last().round, null)
  assert.equal(B.state.handoffs.length, 1)
  assert.deepEqual(jobs(B), [])
})

test('shared jobs deduplicate, stop at eighty and expire at twenty minutes', async () => {
  const {B,share,settle} = pair()
  await share()
  for (let i = 1; i <= 80; i++) {
    await B.receive('A',ask(i))
    assert.equal(sent(B).status, 'running')
    assert.equal(sent(B).key, key(i))
    if (i === 1) {
      await B.receive('A',ask(1))
      assert.equal(B.state.handoffs.length, 1)
    }
  }
  await B.receive('A',ask(1))
  assert.equal(sent(B).status, 'running')
  await B.receive('A',ask(81))
  assert.deepEqual(sent(B), {op:'answer',key:key(81),status:'error'})
  assert.equal(B.state.handoffs.length, 80)
  B.plugin.clock.now += 1199999
  await B.wake()
  assert.equal(jobs(B).length, 80)
  B.plugin.clock.now++
  await B.wake()
  assert.deepEqual(jobs(B), [])
  await B.receive('A',{op:'poll',key:key(1)})
  assert.equal(sent(B).status, 'error')
  await B.receive('A',ask(81))
  assert.equal(sent(B).status, 'running')
  await settle()
})

test('failed remote handoffs and reads answer with an error', async () => {
  const {B,share,settle} = pair()
  await share()
  await B.receive('A',ask(1))
  B.state.status = 'failed'
  await B.receive('A',{op:'poll',key:key(1)})
  assert.deepEqual(sent(B), {op:'answer',key:key(1),status:'error'})
  B.state.refusal = 'denied'
  await B.receive('A',ask(2))
  assert.deepEqual(sent(B), {op:'answer',key:key(2),status:'error'})
  await settle()
})

test('invalid, stale and misdirected messages are silent and inert', async () => {
  const {A,join,settle} = pair()
  await join()
  const scan = sent(A).key
  await A.send('@rex hello')
  await settle()
  const answer = {op:'answer',key:sent(A).key,status:'delivered',text:'wrong'}
  const list = {op:'list',key:key(1)}
  const snapshot = () => structuredClone({
    storage:[...A.plugin.storage], sent:A.plugin.remoteSent, pages:A.plugin.posted, calls:A.plugin.toolCalls
  })
  const before = snapshot()
  for (const args of [
    ['B',{op:'other',key:key(1)}], ['B',{...list,key:'invalid'}], ['B',{...ask(1),key:'z'.repeat(24)}],
    ['local',list], ['B',{op:'cards',key:key(2),bots:[]}], ['C',{op:'cards',key:scan,bots:[]}],
    ['B',{op:'cards',key:scan,bots:{}}], ['C',answer], ['B',{...answer,key:key(3)}],
    ['B',list,'other'], ['B',answer,'other']
  ]) {
    await A.receive(...args)
    assert.deepEqual(snapshot(), before)
  }
  const page = await A.ui('open')
  assert.equal(page.hosts[0].found, 1)
  assert.deepEqual(page.round, before.pages.at(-1).message.round)
})

test('fresh cards filter invalid entries and replace up to 150 peers', async () => {
  const {A,settle} = pair()
  await A.ui('scan')
  await settle()
  const scan = sent(A).key
  async function cards(bots) {
    await A.receive('B',{op:'cards',key:scan,bots})
    return A.last().bots.filter(b => b.host === 'B').map(b => b.id)
  }
  const bots = Array.from({length:151}, (_,i) => ({id:String(i),handle:'bot' + i}))
  assert.deepEqual(await cards(bots), bots.slice(0,150).map(b => b.id))
  assert.deepEqual(await cards([null,{handle:'missing'},{id:'bad',handle:'bad tag'},bots[150]]), ['150'])
  assert.equal(A.last().hosts[0].found, 1)
})

test('a share remains revocable after unpairing', async () => {
  const {B,share} = pair()
  await share()
  B.state.hosts = []
  assert.deepEqual((await B.ui('open')).shared, [{host:'A',id:'r'}])
  await share(false)
  assert.deepEqual(B.last().shared, [])
  assert.deepEqual(B.plugin.storage.get('groups-v3').shared, [])
})

for (const stage of ['read','avatar','expiry']) {
  test('shared poll checks the original job after a pending ' + stage, {timeout:2000}, async () => {
    const held = Promise.withResolvers(), started = Promise.withResolvers()
    let polling = false
    const w = world({toolsCall:async ({name}) => {
      if (polling && name === (stage === 'avatar' ? 'list_bots' : 'read_bot_work')) {
        started.resolve()
        await held.promise
      }
      if (name === 'list_bots') return {data:{bots:[{id:'r',handle:'rex'}]}}
      if (name === 'handoff_to_bot') return {data:{requestId:'job'}}
      return {data:{request:{id:'job',botId:'r',status:'delivered'},reply:'withheld'}}
    }})
    w.state.hosts = [{id:'A',name:'Desk',online:true}]
    await w.ui('open')
    const grant = on => w.ui('share',{host:'A',id:'r',on})
    await grant(true)
    await w.receive('A',ask(1))
    polling = true
    const poll = w.receive('A',{op:'poll',key:key(1)})
    await started.promise
    let revoked
    try {
      if (stage === 'expiry') w.plugin.clock.now += 1200000
      else {
        revoked = grant(false)
        await new Promise(resolve => setImmediate(resolve))
        assert.deepEqual(jobs(w),[], 'revocation must finish before the poll resumes')
        await revoked
        await grant(true)
      }
    } finally {
      held.resolve()
      await Promise.all([poll,revoked])
    }
    assert.deepEqual(sent(w),{op:'answer',key:key(1),status:'error'})
    assert.ok(!JSON.stringify(w.plugin.remoteSent).includes('withheld'))
  })
}

test('shared waits preserve quota time but never transfer a session id or accept revoked replies', async () => {
  const {A, B, join, settle, share} = pair()
  await join()
  await A.send('@rex question')
  await settle()
  const request = {status:'paused', sessionId:'private'}
  B.state.read = ({requestId:id, botId}) => ({data:{request:{id,botId,...request}, reply:'private reply'}})
  await A.wake()
  await settle()
  assert.equal(A.last().round.current.state, 'paused')
  Object.assign(request, {status:'running', continuesAt: B.plugin.clock.now + 3600000})
  await A.wake()
  await settle()
  assert.equal(A.last().round.current.state, 'quota')
  assert.equal(A.last().round.current.continuesAt, request.continuesAt)
  assert.equal(A.last().round.current.sid, undefined)
  await share(false)
  request.status = 'delivered'
  await A.wake()
  await settle()
  assert.equal(A.room().log.at(-1).a.reason, 'remote')
  assert.equal(B.state.handoffs.length, 1)
  assert.equal(A.room().log.some(m => m.text === 'private reply'), false)
})
