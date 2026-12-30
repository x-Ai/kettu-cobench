import assert from 'node:assert/strict'
import test from 'node:test'
import { pair, restart, world } from '../testing/world.js'

const post = {op:'post',host:'local',group:'home',to:'ben',text:'help?'}
const read = ticket => ({op:'read',host:'local',group:'home',ticket})
const list = {op:'list'}

async function authorized() {
  const w = world()
  const [ada] = (await w.invite()).room.people
  await w.ui('authorize', {key:ada.key,on:true})
  return w
}

test('help requires one eligible Bot in a live main or user chat', async () => {
  const w = await authorized()
  await assert.rejects(w.plugin.tool('group_help',list), /个人会话/)
  const [ada,ben] = w.state.bots
  ada.chats = [
    {sessionId:'archived',kind:'user',archived:true}, {sessionId:'work',kind:'work'},
    {sessionId:'main',kind:'main'}, {sessionId:'user',kind:'user'}
  ]
  for (const session of ['main','user','ada-chat']) {
    assert.deepEqual((await w.help(list,session)).map(g => g.group), ['home'])
  }
  for (const session of ['unknown','archived','work']) {
    await assert.rejects(w.help(list,session), /身份/)
  }
  for (const fields of [{paused:true},{status:'paused'},{collab:{private:true}},{service:true},{external:true}]) {
    w.state.bots = [{...ada,...fields},ben]
    await assert.rejects(w.help(list), /身份/)
  }
  w.state.bots = [ada,{...ben,mainSessionId:'ada-chat'}]
  await assert.rejects(w.help(list), /身份/)
})

test('help lists only authorized groups with roles and 800 characters of notes', async () => {
  const w = await authorized()
  const notes = 'a'.repeat(800)
  await w.ui('memory',{text:notes + 'more'})
  await w.ui('create',{title:'Other'})
  await w.invite()
  assert.deepEqual(await w.help(list), [{
    host:'local',group:'home',name:'我的群聊',notes,
    people:[['@ada','Ada','database','本机'],['@ben','Ben','frontend','本机']]
  }])
  w.state.bots[1].mainSessionId = 'ben-chat'
  assert.deepEqual(await w.help(list,'ben-chat'), [])
})

test('posts normalize recipients, truncate questions and enforce a ten minute window', async () => {
  const w = await authorized()
  const text = 'q'.repeat(900)
  const first = await w.help({...post,to:'@BeN',text:text + 'extra'})
  assert.equal(first.status, 'queued')
  assert.equal(w.last().room.log.at(-1).text, '@ben ' + text)
  assert.equal(w.room().pending[0].text, text)
  for (let i = 1; i < 4; i++) {
    assert.equal((await w.help({...post,text:'question ' + i})).status, 'queued')
  }
  w.plugin.clock.now += 599999
  assert.deepEqual(await w.help({...post,text}), {status:'already_posted',ticket:first.ticket})
  await assert.rejects(w.help(post), /稍后再试/)
  assert.equal(w.room().pending.length, 4)
  assert.equal(w.room().log.filter(m => m.ticket).length, 4)
  w.plugin.clock.now++
  const again = await w.help({...post,text})
  assert.equal(again.status, 'queued')
  assert.notEqual(again.ticket, first.ticket)
  assert.equal(w.room().pending.length, 5)
})

test('posts reject invalid targets, blank questions, unauthorized groups and full queues', async () => {
  const w = await authorized()
  for (const fields of [{to:'@ADA'},{to:'missing'},{text:'  '}]) {
    await assert.rejects(w.help({...post,...fields}), /另一位成员/)
  }
  const {room} = await w.ui('create',{title:'Other'})
  await w.invite()
  await assert.rejects(w.help({...post,group:room.id}), /权限/)
  await w.ui('pick',{id:'home'})
  await w.send('@ada first')
  for (let i = 0; i < 7; i++) await w.send('@ada next','q' + i)
  assert.equal((await w.help(post)).status, 'queued')
  await assert.rejects(w.help({...post,text:'another'}), /稍后再试/)
  assert.equal(w.room().pending.length, 8)
})

test('tickets stay private and pending until success or failure', async () => {
  for (const status of ['delivered','failed']) {
    const w = await authorized()
    w.state.bots[1].mainSessionId = 'ben-chat'
    await w.ui('authorize',{key:w.last().room.people[1].key,on:true})
    const {ticket} = await w.help(post)
    await assert.rejects(w.help(read(ticket),'ben-chat'), /找不到/)
    const pending = {status:'pending',replies:[]}
    assert.deepEqual(await w.help(read(ticket)), pending)
    await w.wake()
    assert.deepEqual(await w.help(read(ticket)), pending)
    w.state.status = status
    w.state.reply = 'blue'
    await w.wake()
    assert.deepEqual(await w.help(read(ticket)), {
      status:'closed',replies:status === 'failed' ? [] : [['ben','blue']]
    })
  }
})

test('reads return only the last six replies on the ticket', async () => {
  const w = await authorized()
  const {ticket} = await w.help(post)
  await w.ui('stop')
  // A normal two-level help chain produces at most five replies.
  const room = w.room()
  const replies = Array.from({length:7}, (_,i) => ['ben','reply ' + i])
  for (const [tag,text] of replies) {
    room.log.push({id:++room.seq,kind:'bot',tag,text,thread:ticket,at:w.plugin.clock.now})
  }
  room.log.push({id:++room.seq,kind:'bot',tag:'ben',text:'unrelated'})
  assert.deepEqual(await restart(w).help(read(ticket)), {status:'closed',replies:replies.slice(1)})
})

test('remote help lists, posts and reads across authorized computers only', async () => {
  const {A,B,join,net,settle} = pair()
  const rex = await join()
  await A.invite(1)
  const help = input => B.help(input,'rex-chat')
  const remote = {...post,host:'A',to:'@ADA'}
  await assert.rejects(help({...remote,host:'C'}), /共享/)
  await assert.rejects(help(remote), /权限/)
  assert.deepEqual(await help(list), [])
  await A.ui('authorize',{key:rex.key,on:true})
  const groups = await help(list)
  assert.deepEqual(groups.map(g => [g.host,g.group]), [['A','home']])
  const {ticket,status} = await help(remote)
  assert.equal(status, 'queued')
  assert.equal(A.last().room.log.at(-1).tag, 'rex')
  const query = {...read(ticket),host:'A'}
  assert.deepEqual(await help(query), {status:'pending',replies:[]})
  await A.wake()
  assert.equal(A.state.handoffs[0].bot, 'a')
  await A.answer('yes')
  assert.deepEqual(await help(query), {status:'closed',replies:[['ada','yes']]})
  await settle()
  assert.equal(B.plugin.pendingTimers(), 0)
  await B.invite(1)
  await B.ui('authorize',{key:B.last().room.people[0].key,on:true})
  net.up = false
  assert.deepEqual((await help(list)).map(g => g.host), ['local'])
  assert.equal(B.plugin.pendingTimers(), 0)
})

test('a silent computer times out at 8.5 seconds and releases the timer', async () => {
  const w = world()
  w.state.hosts = [{id:'peer',name:'Peer',online:true,platform:'linux'}]
  await w.ui('open')
  await w.ui('share',{host:'peer',id:'a',on:true})
  let settled = false
  const request = w.help({...post,host:'peer'}).finally(() => { settled = true })
  const rejected = assert.rejects(request, /暂未响应/)
  await w.plugin.advance(0)
  const {key} = w.plugin.remoteSent.at(-1).payload
  await w.receive('other',{op:'helpReply',key,value:[]})
  await w.plugin.advance(8499)
  assert.equal(settled, false)
  assert.equal(w.plugin.pendingTimers(), 1)
  await w.plugin.advance(1)
  assert.equal(settled, true)
  await rejected
  assert.equal(w.plugin.pendingTimers(), 0)
})

test('tool diagnostics are readable in Chinese and English', async () => {
  const w = await authorized()
  for (const request of [() => w.help(post,'other'),() => w.help({...post,to:'ada'}),() => w.help(read('bad')),
    () => w.help({...post,group:'other'}),() => w.help({...post,host:'other'})]) {
    await assert.rejects(request(),error => /\p{Script=Han}/u.test(error.message) && /[a-z]{4,}/i.test(error.message))
  }
})

test('cross-host help sends only the exact public fields of each operation',async () => {
  const {A,B,join} = pair()
  const rex = await join()
  await A.invite(1)
  await A.ui('authorize',{key:rex.key,on:true})
  const help = fields => B.help({...fields,host:'A'},'rex-chat')
  const wire = () => B.plugin.remoteSent.at(-1).payload
  const expected = p => ({op:'help',key:wire().key,id:'r',p})
  const text = 'x'.repeat(900)
  const {ticket} = await help({...post,to:'  @ADA ',text:' '+text+'private',ticket:'unrelated'})
  assert.deepEqual(wire(),expected({op:'post',group:'home',to:'ada',text}))
  assert.equal(A.room().log.at(-1).text,'@ada '+text)
  await help({...read(ticket),to:'unused',text:'unrelated private context'})
  assert.deepEqual(wire(),expected({op:'read',group:'home',ticket}))
  await help({op:'list',ticket,to:'unused',text:'unrelated'})
  assert.deepEqual(wire(),expected({op:'list'}))
})

test('invalid ticket, group or recipient is rejected before cross-host delivery',async () => {
  const {B,join} = pair()
  await join()
  const count = B.plugin.remoteSent.length
  for (const fields of [read('bad'),{...post,to:'a'.repeat(50)},{...post,to:'@ada text'},
    {...post,group:'x'.repeat(1000)},{...post,text:'  '},{...post,group:undefined}]) {
    await assert.rejects(B.help({...fields,host:'A'},'rex-chat'))
    assert.equal(B.plugin.remoteSent.length,count)
  }
})

for (const cause of ['eviction','clear','legacy clear']) {
  test('ten-minute dedup and limits survive '+cause+' and restart without retaining text',async () => {
    let w = await authorized()
    const question = {...post,text:'unique public question'}
    const {ticket} = await w.help(question)
    for (let i=1;i<4;i++) await w.help({...post,text:'another '+i})
    for (let i=0;i<4;i++) {
      await w.wake()
      await w.answer('ok')
    }
    if (cause === 'eviction') {
      for (let i=0;i<8;i++) {
        await w.send('@all long '+i,'msg-'+i)
        await w.answer('x'.repeat(3100))
        await w.wake()
        await w.answer('y'.repeat(3100))
      }
    } else {
      if (cause === 'legacy clear') {
        delete w.room().helpWindow
        w = restart(w)
      }
      await w.ui('clear',{confirmed:true})
      assert.deepEqual(w.room().log,[])
    }
    assert.ok(!JSON.stringify(w.room()).includes(question.text))
    await assert.rejects(w.help(read(ticket)),/找不到/)
    w = restart(w)
    w.plugin.clock.now += 599999
    assert.deepEqual(await w.help(question),{ticket,status:'already_posted'})
    await assert.rejects(w.help({...post,text:'fifth'}),/稍后再试/)
    assert.equal(w.room('home').pending.length,0)
    w.plugin.clock.now++
    await w.wake()
    assert.ok(!JSON.stringify(w.room('home')).includes(ticket))
    const again = await w.help(question)
    assert.equal(again.status,'queued')
    assert.notEqual(again.ticket,ticket)
  })
}
