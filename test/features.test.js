import assert from 'node:assert/strict'
import test from 'node:test'
import { world, restart, pair } from '../testing/world.js'

const view = (w,view,params={group:'home'},locale='en') =>
  w.plugin.hook('view.data',{view,params,locale})

test('clear requires confirmation, retains members and notes and ignores late work', async () => {
  const w = world()
  await w.invite()
  await w.ui('memory',{text:'keep'})
  await w.send('@ada q')
  await w.send('@ben later','two')
  assert.equal((await w.ui('clear')).error.code, 'confirm_required')
  const cleared = await w.ui('clear',{confirmed:true})
  assert.equal(cleared.round, null)
  assert.deepEqual(cleared.room.log, [])
  assert.deepEqual(cleared.room.pending, [])
  assert.equal(cleared.room.memory,'keep')
  assert.equal(cleared.room.people.length,2)
  await w.answer('late')
  await w.send('@ada q')
  assert.deepEqual(w.room().log,[])
  assert.equal(w.state.handoffs.length,1)
})

test('delete requires confirmation and removes only the selected group and its storage', async () => {
  const w = world()
  const confirmed = {confirmed:true}
  assert.equal((await w.ui('delete')).error.code,'confirm_required')
  await w.invite()
  const {room} = await w.ui('create',{title:'Temporary'})
  assert.equal((await w.ui('delete')).error.code,'confirm_required')
  assert.equal((await w.ui('delete',confirmed)).room.id,'home')
  assert.equal(w.plugin.storage.has('groups-v3-' + room.id),false)
  assert.deepEqual(w.plugin.storage.get('groups-v3').rooms,['home'])
  assert.equal((await restart(w).ui('open')).room.people.length,2)
})

test('unread counts include only Bot posts, survive reload and respect visible sequence', async () => {
  const w = world()
  await w.invite()
  const first = await w.send('@all q')
  assert.equal(w.plugin.badges.size,0)
  await w.answer('one')
  const seq = w.room().seq
  await w.wake()
  await w.answer('two')
  assert.equal(w.last().groups[0].unread,2)
  assert.equal(w.plugin.badges.get('room'),2)
  const next = restart(w)
  await next.wake()
  assert.equal(next.plugin.badges.get('room'),2)
  await next.ui('seen',{seq})
  await next.ui('seen',{seq:first.room.seq})
  assert.equal(next.plugin.badges.get('room'),1)
  assert.match((await view(next,'groups')).rows[0].badges[0].text,/1 unread/)
  await view(next,'history')
  assert.equal(next.plugin.badges.size,0)
  assert.equal(next.last().groups[0].unread,0)
})

test('legacy messages start read, opening another group leaves its unread neighbor intact',async () => {
  const w = world()
  await w.invite()
  await w.send('@ada hello')
  await w.answer('ok')
  delete w.room().seen
  const next = restart(w)
  assert.equal((await next.ui('open')).groups[0].unread,0)
  await next.send('@ada hello','again')
  const {room} = await next.ui('create',{title:'Other'})
  await next.answer('reply')
  await view(next,'history',{group:room.id})
  assert.equal(next.plugin.badges.get('room'),1)
  await next.ui('pick',{id:'home'})
  await next.ui('seen',{seq:next.room().seq})
  assert.equal(next.plugin.badges.size,0)
})

test('only verified local work can open the approval or reply session', async () => {
  const w = world()
  await w.invite()
  const {round} = await w.send('@ada hello')
  w.state.read = ({requestId:id,botId}) => ({data:{
    request:{id,botId,status:w.state.status,sessionId:'work',escalatedSessionId:'approval'},reply:'ok'
  }})
  w.state.status = 'waiting_user'
  await w.wake()
  assert.equal(w.last().round.current.sid,'approval')
  await w.ui('focus',{token:round.token,sid:'forged'})
  await w.answer('ok')
  const msg = w.last().room.log.at(-1)
  assert.equal(msg.sid,'work')
  assert.equal((await w.ui('focus',{token:round.token})).error.code,'no_session')
  await w.ui('focus',{id:msg.id,sid:'forged'})
  assert.deepEqual(w.plugin.opened.map(s => s.id),['approval','work'])
})

test('work session identifiers stay local and peer answers cannot inject one',async () => {
  const {A,B,join,settle} = pair()
  await join()
  await A.send('@rex hi')
  await settle()
  B.state.read = ({requestId:id,botId}) => ({data:{request:{id,botId,status:'waiting_user',sessionId:'secret'}}})
  await A.wake()
  await settle()
  assert.ok(!JSON.stringify(B.plugin.remoteSent).includes('secret'))
  assert.ok(!A.last().round.current.sid)
  const {key} = A.room().active.job
  await A.receive('B',{op:'answer',status:'delivered',text:'ok',key,sid:'forged'})
  assert.ok(!A.last().room.log.at(-1).sid)
})

const act = (w,view,action,params,values,row,locale='en') =>
  w.plugin.hook('view.action',{view,action,params,values,row,locale})

for (const locale of ['en','zh-CN']) {
  test('phone creates, invites, targets, reads, stops and removes in '+locale, async () => {
    const w = world()
    const data = (name,params) => view(w,name,params,locale)
    const create = (await data('groups')).actions[0].open.view
    assert.equal(create,'new-group')
    assert.equal((await data(create)).fields[0].maxLength,32)
    assert.ok((await act(w,create,'create',{}, {title:' '})).error)
    const {open} = await act(w,create,'create',{}, {title:'Team'})
    const p = open.params
    assert.equal(open.view,'history')
    const list = (await data('members',p))
    assert.deepEqual(list.rows,[])
    const invite = list.actions[0].open.view
    const choices = await data(invite,p)
    assert.equal(choices.rows.length,3)
    for (const {id,actions} of choices.rows.slice(0,2)) {
      assert.equal(actions[0].id,'add')
      assert.ok(!(await act(w,invite,'add',p,{},id)).error)
    }
    assert.equal((await data(invite,p)).rows.length,1)
    const ben = (await data('members',p)).rows[1]
    const compose = ben.actions[0].open
    const field = (await data('compose',compose.params)).fields[1]
    assert.equal(field.type,'choice')
    assert.match(field.options.find(o => o.value === field.value).label,/@ben/)
    assert.equal(field.options.length,4)
    const send = () => act(w,'compose','send',p,{text:'hello',to:field.value})
    assert.ok((await send()).notice)
    assert.equal(w.state.handoffs[0].bot,'b')
    const stop = (await data('history',p)).actions.find(a => a.destructive)
    assert.ok(stop.confirm)
    await w.answer('body **bold** '+ 'x'.repeat(1000))
    const full = (await data('history',p)).rows[0].actions[0].open
    assert.equal(full.view,'message')
    const detail = await data('message',full.params)
    assert.equal(detail.body,w.state.reply)
    assert.equal(detail.title,'Ben')
    assert.equal(detail.fields.length,3)
    assert.equal(detail.actions[0].open.params.to,field.value)
    w.plugin.clock.now += 3000
    await send()
    assert.ok((await act(w,'history',stop.id,p)).error)
    const live = (await data('history',p)).actions.find(a => a.destructive)
    await act(w,'history',live.id,p)
    assert.equal(w.room(p.group).active,null)
    assert.ok(ben.actions[1].destructive && ben.actions[1].confirm)
    await act(w,'members','remove',p,{},ben.id)
    assert.equal((await data('members',p)).rows.length,1)
    assert.ok((await send()).error)
    assert.ok((await act(w,'members','remove',p,{},ben.id)).error)
    assert.ok((await data('message',p)).title)
  })
}

test('phone scan finds only shared peers and refreshes the native picker',async () => {
  const {A,share,settle} = pair()
  await share()
  const p = {group:'home'}
  await act(A,'invite','scan',p)
  await settle()
  assert.ok((await view(A,'invite')).rows.some(row => row.title === 'Rex'))
  assert.ok(A.plugin.refreshes.some(refresh => refresh.view === 'invite'))
})

test('reply mode is per room and only applies without explicit recipients',async () => {
  const w = world()
  await w.invite()
  assert.equal(w.last().room.replyMode,'auto')
  assert.equal((await w.ui('mode',{mode:'bad'})).error.code,'invalid_mode')
  await w.ui('mode',{mode:'all'})
  assert.deepEqual((await w.send('hello')).round.route,{mode:'all',tags:['ada','ben']})
  await w.ui('mode',{mode:'mention'})
  await w.send('note','two')
  await w.answer('1')
  await w.wake()
  await w.answer('2')
  await w.wake()
  assert.equal(w.last().room.log.at(-1).e,'mention_only')
  assert.equal(w.last().round,null)
  assert.equal(w.plugin.questions.length,0)
  assert.equal((await w.send('@ben hello','three')).round.current.tag,'ben')
  assert.equal((await w.ui('create',{title:'Next'})).room.replyMode,'auto')
  assert.equal((await restart(w).ui('pick',{id:'home'})).room.replyMode,'mention')
})

test('native default follows group mode while a chosen member overrides it',async () => {
  const w = world()
  await w.invite()
  await w.ui('mode',{mode:'mention'})
  const {fields} = await view(w,'compose')
  assert.match(fields[1].options[0].label,/mention/i)
  const post = to => act(w,'compose','send',{group:'home'},{text:'note',to})
  await post('auto')
  assert.equal(w.last().room.log.at(-1).e,'mention_only')
  await post(fields[1].options[3].value)
  assert.equal(w.last().round.current.tag,'ben')
})

test('a default assignee alone takes unaddressed messages while mentions still choose',async () => {
  const w = world()
  const [,ben] = (await w.invite(3)).room.people
  assert.equal(w.last().room.lead,null)
  await w.ui('mode',{mode:'all'})
  for (const key of [undefined,'gone']) {
    assert.equal((await w.ui('mode',{mode:'lead',key})).error.code,'missing_member')
  }
  const set = await w.ui('mode',{mode:'lead',key:ben.key})
  assert.equal(set.done,'mode')
  assert.equal(set.room.lead,ben.key)
  assert.equal(set.room.replyMode,'all')
  const {round} = await w.send('ship it')
  assert.deepEqual(round.route,{mode:'lead',tags:['ben']})
  assert.deepEqual(round.queue,[])
  assert.match(w.state.handoffs[0].text,/你是本群的默认接单成员/)
  await w.answer('shipped')
  assert.equal(w.last().round,null)
  assert.equal(w.last().room.log.at(-1).mode,'lead')
  assert.deepEqual((await w.send('@ada check','two')).round.route,{mode:'mention',tags:['ada']})
  await w.wake()
  assert.doesNotMatch(w.state.handoffs[1].text,/默认接单/)
  assert.match(JSON.parse(w.state.handoffs[1].contextSummary).map(row => row[2]).join(),/ship it/)
  assert.deepEqual((await w.send('@all sync','three')).round.route,{mode:'all',tags:['ada','ben','cy']})
  for (let i = 0; i < 5; i++) await w.wake()
  assert.equal(w.last().round,null)
  assert.deepEqual(w.state.handoffs.map(h => h.bot),['b','a','a','b','c'])
  assert.equal(w.plugin.questions.length,0)
  assert.equal((await restart(w).ui('open')).room.lead,ben.key)
  assert.equal((await w.ui('create',{title:'Next'})).room.lead,null)
  await w.ui('pick',{id:'home'})
  const off = await w.ui('mode',{mode:'mention'})
  assert.equal(off.room.lead,null)
  assert.equal(off.room.replyMode,'mention')
  await w.send('note','four')
  assert.equal(w.last().room.log.at(-1).e,'mention_only')
})

test('the default assignee hands work to one member and gets the answer back',async () => {
  const w = world()
  const [,ben] = (await w.invite(3)).room.people
  await w.ui('mode',{mode:'lead',key:ben.key})
  await w.send('plan the release')
  w.state.status = 'delivered'
  for (const reply of ['I take it\n@ada check the schema?','schema is fine','released']) {
    if (!w.last().round.current) await w.wake()
    w.state.reply = reply
    await w.wake()
  }
  assert.deepEqual(w.state.handoffs.map(h => h.bot),['b','a','b'])
  assert.match(w.state.handoffs[1].text,/@ben 向你求助/)
  assert.doesNotMatch(w.state.handoffs[1].text,/你是本群的默认接单成员/)
  const replies = w.last().room.log.filter(m => m.kind === 'bot')
  assert.deepEqual(replies.map(m => m.re),[undefined,{kind:'ask',tag:'ben'},{kind:'back',tag:'ada'}])
  assert.deepEqual(replies.map(m => m.mode),['lead','lead','lead'])
  assert.equal(w.last().round,null)
})

test('an unavailable default assignee is reported and nobody else is woken',async () => {
  const w = world()
  const [,ben] = (await w.invite(3)).room.people
  await w.ui('mode',{mode:'all'})
  await w.ui('mode',{mode:'lead',key:ben.key})
  w.state.bots[1].paused = true
  const page = await w.send('ship it')
  assert.equal(page.room.log.at(-1).e,'lead_unavailable')
  assert.deepEqual(page.room.log.at(-1).a,{tag:'ben',reason:'unavailable'})
  assert.equal(page.round,null)
  assert.equal(page.room.people[1].state,'gone')
  assert.deepEqual(page.room.pending,[])
  await w.plugin.advance(4000)
  assert.equal(w.state.handoffs.length,0)
  assert.equal(w.plugin.questions.length,0)
  const zh = (await view(w,'history',{group:'home'},'zh-CN')).rows[0]
  assert.equal(zh.title,'默认接单成员 @ben 无法接单：成员已暂停、私密或不可用。消息已记录，没有交给任何成员。请用 @ 点名，或在群设置里更换。')
  assert.equal(zh.icon,'alert')
  const en = (await view(w,'history')).rows[0]
  assert.match(en.title,/^Default assignee @ben cannot take this: .+ sent to no one\./)
  assert.ok(en.title.length <= 200)
  assert.equal((await w.send('@ada take it','two')).round.current.tag,'ada')
  await w.answer('taken')
  w.state.bots[1].paused = false
  assert.deepEqual((await w.send('again','three')).round.route,{mode:'lead',tags:['ben']})
  assert.deepEqual(w.state.handoffs.map(h => h.bot),['a','b'])
})

test('an unreadable roster ends the turn of the default assignee without a fallback',async () => {
  const w = world()
  const [,ben] = (await w.invite(3)).room.people
  await w.ui('mode',{mode:'lead',key:ben.key})
  w.state.bots = null
  const page = await w.send('ship it')
  assert.equal(page.room.log.at(-1).e,'unfinished')
  assert.equal(page.room.log.at(-1).a.tag,'ben')
  assert.equal(page.round,null)
  await w.plugin.advance(4000)
  assert.equal(w.state.handoffs.length,0)
  assert.equal(w.plugin.questions.length,0)
})

test('an offline computer stops its default assignee at once, and a later message goes through',async () => {
  const {A,B,join,net,settle} = pair()
  const rex = await join()
  for (const bot of A.last().bots.filter(b => b.host === 'local')) await A.ui('invite',{key:bot.key})
  await A.ui('mode',{mode:'lead',key:rex.key})
  net.up = false
  const sent = A.plugin.remoteSent.length
  const page = await A.send('ship it')
  assert.deepEqual(page.room.log.at(-1).a,{tag:'rex',reason:'offline'})
  assert.equal(page.round,null)
  assert.equal(page.room.people[0].state,'offline')
  await A.plugin.advance(4000)
  assert.equal(A.plugin.remoteSent.length,sent)
  assert.equal(A.state.handoffs.length,0)
  net.up = true
  assert.deepEqual((await A.send('again','two')).round.route,{mode:'lead',tags:['rex']})
  await settle()
  assert.equal(B.state.handoffs.length,1)
  assert.equal(A.state.handoffs.length,0)
})

test('removing the default assignee clears it and names the mode that takes over',async () => {
  const w = world()
  const [ada,ben,cy] = (await w.invite(3)).room.people
  await w.ui('mode',{mode:'all'})
  await w.ui('mode',{mode:'lead',key:ben.key})
  const kept = await w.ui('remove',{key:cy.key})
  assert.equal(kept.room.log.at(-1).e,'removed')
  assert.equal(kept.room.lead,ben.key)
  const removed = await w.ui('remove',{key:ben.key})
  assert.deepEqual(removed.room.log.slice(-2).map(m => m.e),['removed','lead_cleared'])
  assert.deepEqual(removed.room.log.at(-1).a,{tag:'ben',mode:'all'})
  assert.equal(removed.room.lead,null)
  assert.equal((await view(w,'history',{group:'home'},'zh')).rows[0].title,
    '默认接单成员 @ben 已移出，本群不再有默认接单成员。不点名的消息改按「所有人」处理。')
  assert.match((await view(w,'history')).rows[0].title,/follow “Everyone”\.$/)
  assert.deepEqual((await w.send('hello')).round.route,{mode:'all',tags:['ada']})
  assert.equal(ada.tag,'ada')
})

test('native compose names the default assignee, and a chosen recipient overrides it',async () => {
  const w = world()
  const [,ben] = (await w.invite()).room.people
  await w.ui('mode',{mode:'lead',key:ben.key})
  for (const [locale,label] of [['zh-CN','默认接单 · @ben'],['en','Default assignee · @ben']]) {
    const {fields} = await view(w,'compose',{group:'home'},locale)
    assert.equal(fields[1].options[0].label,label)
    assert.match(fields[0].placeholder,/@ben$/)
  }
  assert.deepEqual((await view(w,'members')).rows.map(row => row.badges.map(b => b.text)),
    [['Available'],['Available','Default assignee']])
  const {fields} = await view(w,'compose')
  const post = to => act(w,'compose','send',{group:'home'},{text:'note',to})
  await post(fields[1].options[2].value)
  assert.deepEqual(w.last().round.route,{mode:'mention',tags:['ada']})
  await w.answer('one')
  await post('auto')
  assert.deepEqual(w.last().round.route,{mode:'lead',tags:['ben']})
  assert.equal((await view(w,'history',{group:'home'},'zh')).rows[0].subtitle,'默认接单')
  await w.wake()
  const reply = (await view(w,'history')).rows[0].actions[0].open
  assert.equal((await view(w,'message',reply.params)).fields.at(-1).value,'Default assignee')
  await post('all')
  assert.deepEqual(w.last().round.route,{mode:'all',tags:['ada','ben']})
})

test('create with a selection is atomic, tags are unique and role defaults are kept', async () => {
  const w = world()
  w.state.bots[1].handle = 'ada'
  const keys = (await w.ui('open')).bots.map(b => b.key)
  const create = keys => w.ui('create',{title:'Team',keys})
  assert.equal((await create([keys[0],'gone'])).error.code,'refresh_members')
  assert.equal((await create([keys[0],keys[0]])).error.code,'already_joined')
  assert.equal(w.last().groups.length,1)
  const created = await create(keys)
  assert.deepEqual(created.room.people.map(b => b.tag),['ada','ada_2','cy'])
  assert.equal(created.room.people[1].role,'frontend')
  assert.equal(created.groups.length,2)
})

test('a stalled handoff allows a wake, edits and stop without replay or late mutation', {timeout:2000}, async () => {
  const started = Promise.withResolvers(), held = Promise.withResolvers()
  let calls = 0
  const w = world({toolsCall({name}) {
    if (name === 'list_bots') return {data:{bots:w.state.bots}}
    if (name === 'handoff_to_bot') {
      calls++
      started.resolve()
      return held.promise
    }
    throw Error(name)
  }})
  await w.invite()
  const sending = w.send('@ada hi')
  await started.promise
  const token = w.last().round.token
  w.plugin.clock.now += 12000
  try {
    await w.wake()
    assert.equal(w.last().round.current.state,'sending')
    assert.equal((await w.ui('rename',{title:'Edited'})).room.title,'Edited')
    assert.equal((await w.ui('stop',{token})).round,null)
  } finally {
    held.resolve({data:{requestId:'late'}})
    await sending
  }
  assert.equal(calls,1)
  assert.equal(w.room().active,null)
  assert.equal(w.room().log.at(-1).e,'stopped')
})

test('a stalled inbound handoff allows revocation without restoring the request', {timeout:2000}, async () => {
  const started = Promise.withResolvers(), held = Promise.withResolvers()
  const w = world({toolsCall({name}) {
    if (name === 'list_bots') return {data:{bots:w.state.bots}}
    started.resolve()
    return held.promise
  }})
  w.state.hosts = [{id:'desk',name:'desk',online:true}]
  await w.ui('open')
  const share = on => w.ui('share',{on,id:'a',host:'desk'})
  await share(true)
  const request = {op:'ask',id:'a',key:'a'.repeat(24),body:{text:'hello'}}
  const inbound = w.receive('desk',request)
  await started.promise
  await w.receive('desk',request)
  assert.equal(w.plugin.remoteSent.at(-1).payload.status,'running')
  await share(false)
  held.resolve({data:{requestId:'late'}})
  await inbound
  assert.deepEqual(w.plugin.storage.get('groups-v3').jobs,[])
  assert.equal(w.plugin.remoteSent.at(-1).payload.status,'error')
})

test('a peer can answer before a slow send acknowledges, without replay', {timeout:2000},async () => {
  const started = Promise.withResolvers(), held = Promise.withResolvers()
  const w = world({remoteStreamSend({payload}) {
    if (payload.op === 'ask') {
      started.resolve(payload.key)
      return held.promise
    }
  }})
  w.state.hosts = [{id:'peer',name:'Desk',online:true}]
  await w.ui('scan')
  const {key} = w.plugin.remoteSent.at(-1).payload
  await w.receive('peer',{op:'cards',key,bots:[{id:'r',handle:'rex'}]})
  await w.ui('invite',{key:w.last().bots.at(-1).key})
  const sending = w.send('@rex hi')
  const job = await started.promise
  await w.ui('rename',{title:'still responsive'})
  await w.receive('peer',{op:'answer',key:job,status:'waiting_user'})
  held.resolve()
  await sending
  assert.equal(w.last().round.current.state,'needs')
  assert.equal(w.room().title,'still responsive')
  await w.receive('peer',{op:'answer',key:job,status:'delivered',text:'ok'})
  assert.equal(w.room().active,null)
  assert.equal(w.plugin.remoteSent.filter(m => m.payload.op === 'ask').length,1)
})

test('the native detail links a help response to the question it answers',async () => {
  const w = world()
  await w.invite()
  await w.send('@ada hi')
  await w.answer('@ben which port?')
  const ask = w.room().seq
  await w.wake()
  await w.answer('8080')
  const reply = w.room().seq
  const detail = id => view(w,'message',{group:'home',id:String(id)})
  assert.equal((await detail(reply)).fields[1].value,'#'+ask)
  await w.wake()
  await w.answer('use port 8080')
  assert.equal((await detail(w.room().seq)).fields[1].value,'#'+reply)
})

test('a native form without its original group never sends to the current room',async () => {
  const w = world()
  await w.invite()
  const result = await act(w,'compose','send',{}, {text:'@ada hi'})
  assert.match(result.error,/Group not found/)
  assert.equal(w.state.handoffs.length,0)
})

test('a transient failed read without a diagnostic also keeps the same request',async () => {
  const w = world()
  await w.invite()
  await w.send('@ada hi')
  w.state.read = () => ({failed:true})
  await w.wake()
  w.state.read = null
  await w.answer('recovered')
  assert.equal(w.room().log.at(-1).text,'recovered')
  assert.equal(w.state.handoffs.length,1)
})

for (const replacement of ['local','peer','unknown author']) {
  test('native history never retargets a past reply to '+replacement,async () => {
    const w = world()
    const [ada] = (await w.invite(1)).room.people
    await w.send('@ada hi')
    await w.answer('original')
    const params = {group:'home',id:String(w.room().seq)}
    const original = await view(w,'message',params)
    assert.equal(original.actions[0].id,'reply')
    if (replacement === 'unknown author') {
      delete w.room().log.at(-1).author
      const legacy = await view(restart(w),'message',params)
      assert.deepEqual(legacy.actions.map(a=>a.id),['history'])
      return
    }
    await w.ui('remove',{key:ada.key})
    let bot
    if (replacement === 'local') {
      w.state.bots = [{id:'z',handle:'ada',name:'Replacement'}]
      bot = (await w.ui('open')).bots[0]
    } else {
      w.state.hosts = [{id:'peer',name:'Another computer',online:true}]
      await w.ui('scan')
      await w.receive('peer',{op:'cards',key:w.plugin.remoteSent.at(-1).payload.key,
        bots:[{id:ada.id,handle:'ada',name:'Replacement'}]})
      bot = w.last().bots.find(b=>b.host === 'peer')
    }
    await w.ui('invite',{key:bot.key})
    const old = await view(w,'message',params)
    assert.equal(old.title,'Ada')
    assert.deepEqual(old.actions.map(a=>a.id),['history'])
    assert.doesNotMatch(old.subtitle,/Another computer/)
    assert.ok(!(await view(w,'history')).rows.find(row=>row.id==='m'+params.id).badges)
    await assert.rejects(view(w,'compose',original.actions[0].open.params),/member/)
    assert.equal(w.state.handoffs.length,1)
  })
}

for (const status of ['delivered','failed']) {
  test('nested help uses the middle member’s final result: '+status,async () => {
    const w = world()
    await w.invite(3)
    await w.send('@ada question')
    const original = w.room().seq
    await w.answer('@ben please check?')
    await w.wake()
    await w.answer('@cy which port?')
    const interim = w.room().seq
    await w.wake()
    await w.answer('8080')
    await w.wake()
    w.state.status = status
    w.state.reply = 'use 8080'
    await w.wake()
    const final = w.room().seq
    await w.wake()
    const resume = w.state.handoffs.at(-1)
    assert.deepEqual(w.state.handoffs.map(h=>h.bot),['a','b','c','b','a'])
    if (status === 'failed') {
      assert.doesNotMatch(resume.text,/已经回答/)
      assert.match(resume.text,/未能回答/)
    } else assert.match(resume.text,/已经回答/)
    await w.answer('finished')
    const reply = w.room().log.at(-1)
    assert.notEqual(reply.replyTo,interim)
    assert.equal(reply.re?.tag,status === 'failed' ? undefined : 'ben')
    const detail = await view(w,'message',{group:'home',id:String(reply.id)})
    assert.equal(detail.fields[1].value,'#'+(status === 'failed' ? original : final))
  })
}

test('the sole group can be deleted, stays gone on restart and cannot receive stale requests',async () => {
  let w = world()
  await w.invite()
  await w.ui('memory',{text:'old notes'})
  await w.ui('avatar',{target:'group',avatar:{kind:'monogram',text:'XY',palette:'cyan'}})
  await w.send('@ada old')
  await w.answer('old reply')
  assert.equal((await w.ui('delete')).error.code,'confirm_required')
  assert.equal(w.plugin.badges.get('room'),1)
  const page = await w.ui('delete',{confirmed:true})
  assert.equal(page.done,'delete')
  assert.deepEqual(page.groups,[])
  assert.equal(page.room.id,'')
  assert.equal(w.plugin.badges.size,0)
  assert.ok(!w.plugin.storage.has('groups-v3-home'))
  assert.deepEqual(w.plugin.storage.get('groups-v3').rooms,[])
  assert.ok(!JSON.stringify(page).includes('old notes'))
  w = restart(w)
  await w.wake()
  assert.deepEqual((await w.ui('open')).groups,[])
  assert.equal((await w.ui('create',{title:' '})).error.code,'name_required')
  assert.ok((await w.send('lost')).error)
  const fresh = await w.ui('create',{title:'New',keys:[w.last().bots[0].key]})
  assert.ok(fresh.room.id && fresh.room.id !== 'home')
  assert.equal(fresh.groups.length,1)
  assert.equal(fresh.room.avatar,null)
  assert.equal(fresh.room.memory,'')
  assert.equal(fresh.room.people.length,1)
  assert.equal((await w.ui('delete',{room:'home',confirmed:true})).error.code,'switched')
  assert.equal((await restart(w).ui('open')).room.id,fresh.room.id)
})

test('native empty views offer creation after the last deletion and never revive a group',async () => {
  const w = world()
  await w.ui('open')
  await w.ui('delete',{confirmed:true})
  for (const locale of ['en','zh-CN']) {
    for (const name of ['room','history','groups','members','invite']) {
      const empty = await view(w,name,{},locale)
      assert.deepEqual(empty.rows,[])
      assert.equal(empty.actions[0].open.view,'new-group')
      assert.equal(empty.empty.title,locale === 'en' ? 'No groups yet' : '还没有群聊')
    }
    assert.ok((await view(w,'compose',{},locale)).submit.disabled)
    assert.equal((await view(w,'message',{},locale)).actions[0].open.view,'new-group')
  }
  assert.ok((await act(w,'compose','send',{group:'home'},{text:'late'})).error)
  const {open} = await act(w,'new-group','create',{}, {title:'Phone'})
  assert.equal((await w.ui('open')).room.id,open.params.group)
  assert.equal(w.last().groups.length,1)
})

test('deleting a busy last group discards a late poll and keeps other sharing grants intact',async () => {
  const w = world()
  w.state.hosts = [{id:'p',name:'Peer',online:true}]
  await w.invite()
  await w.ui('share',{host:'p',id:'a',on:true})
  await w.send('@ada work')
  await w.send('@ben next','next')
  const held = Promise.withResolvers(), started = Promise.withResolvers()
  w.state.read = async ({requestId:id}) => {
    started.resolve()
    await held.promise
    return {data:{request:{id,botId:'a',status:'delivered'},reply:'late answer'}}
  }
  const poll = w.wake()
  await started.promise
  try {
    const empty = await w.ui('delete',{confirmed:true})
    assert.deepEqual(empty.groups,[])
    assert.deepEqual(empty.shared,[{host:'p',id:'a'}])
    await w.ui('create',{title:'New'})
  } finally {
    held.resolve()
    await poll
  }
  await w.wake()
  assert.equal(w.state.handoffs.length,1)
  assert.deepEqual(w.room().log,[])
  assert.equal(w.plugin.storage.has('groups-v3-home'),false)
})

test('a stale deletion cannot remove another group with the same name',async () => {
  const w = world()
  await w.ui('rename',{title:'Name'})
  const other = (await w.ui('create',{title:'Name'})).room
  assert.equal((await w.ui('delete',{room:'home',confirmed:true})).error.code,'switched')
  assert.equal(w.last().room.id,other.id)
  assert.equal(w.last().groups.length,2)
})

test('a storage deletion failure restores the last group and allows retry',async ctx => {
  const w = world()
  await w.invite()
  await w.ui('memory',{text:'keep'})
  const remove = ctx.mock.method(w.plugin.storage,'delete',() => { throw Error('busy') })
  const failed = await w.ui('delete',{confirmed:true})
  assert.equal(failed.error.code,'storage_write')
  assert.equal(failed.room.id,'home')
  remove.mock.restore()
  const next = restart(w)
  const {room} = await next.ui('open')
  assert.equal(room.memory,'keep')
  assert.equal(room.people.length,2)
  assert.deepEqual((await next.ui('delete',{confirmed:true})).groups,[])
})
