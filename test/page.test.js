import { world } from '../testing/world.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { operations } from '../sh.kettu/ui/actions.js'
import { outbox, transcript, cachedTranscript } from '../sh.kettu/ui/chat.js'
import { recipientWarning } from '../sh.kettu/ui/compose.js'
import { modeOptions } from '../sh.kettu/ui/composer-menu.js'
import { dialogContent } from '../sh.kettu/ui/dialogs.js'
import { icon } from '../sh.kettu/ui/dom.js'
import { language, t } from '../sh.kettu/ui/i18n.js'
import { cacheHit, contextPanel, modelParts, speedPanel } from '../sh.kettu/ui/readings.js'
import { infoPanel } from '../sh.kettu/ui/panel.js'

const defaults = {executionMode:'work', limits:{maxRounds:3, maxMessages:10, turnTimeoutMinutes:10}}
const now = new Date(2026,11,25,9,5).getTime()
const ada = {key:'a',id:'1',name:'Ada',tag:'ada',handle:'ada',role:'database',host:'local',state:'ok',canAsk:false}
const ben = {key:'b',id:'2',name:'Benjamin',tag:'bn',handle:'bn',role:'frontend',host:'peer',label:'Laptop'}

function page(ctx, type) {
  ctx.mock.timers.enable({apis:['Date','setTimeout'],now})
  const sent = []
  globalThis.kettu = {postMessage:m => sent.push(m)}
  language('zh')
  ctx.after(() => {
    delete globalThis.kettu
    language('en')
  })
  const room = {id:'home',title:'Alpha',people:[ada],log:[],pending:[],memory:''}
  const ui = {
    data:{room,groups:[room],hosts:[],bots:[ada],shared:[]}, states:new Map(), tab:'people', info:true, rail:true,
    dialog:type && {type,room:room.id,member:ada,query:'',name:''},
    draw() {}, closeDialog() { ui.dialog = null }, closeSide() { ui.info = false },
    mention:ctx.mock.fn(), openDialog:ctx.mock.fn()
  }
  ui.ops = operations(ui)
  ui.outbox = outbox(ui.draw)
  const ack = done => assert.equal(ui.ops.receive({done}), true)
  return {ui,room,sent,ack,dialog:() => dialogContent(ui),panel:infoPanel(ui),chat:() => transcript(ui)}
}

function all(tree, attr, value) {
  if (Array.isArray(tree)) return tree.flatMap(child => all(child,attr,value))
  if (!tree?.attrs) return []
  const found = tree.attrs[attr] === value ? [tree] : []
  return found.concat(all(tree.children,attr,value))
}

function one(tree, attr, value) {
  const nodes = all(tree,attr,value)
  assert.equal(nodes.length, 1, attr + '=' + value)
  return nodes[0]
}

const id = (tree,name) => one(tree,'id',name)
const key = (tree,name) => one(tree,'key',name)
const button = (tree,label) => one(tree,'aria-label',label)
const click = node => node.attrs.onclick({currentTarget:node})
const input = (node,value) => node.attrs.oninput({target:{value}})
const enter = (node,isComposing) => node.attrs.onkeydown({key:'Enter',isComposing})
function text(node) {
  if (Array.isArray(node)) return node.map(text).join('')
  return node?.children ? text(node.children) : String(node ?? '')
}

for (const [type, label, fields, code] of [
  ['create','新建',{title:'Beta',...defaults},'name_required'],
  ['remove','移出群聊',{key:ada.key},'missing_member']
]) {
  test(type + ' dialogs keep errors visible and close only after success', ctx => {
    const {ui,sent,dialog,ack} = page(ctx,type)
    if (type === 'create') {
      const field = id(dialog(),'newName')
      input(field,'Beta')
      enter(field,true)
      assert.deepEqual(sent, [])
      enter(field,false)
    } else {
      assert.match(text(dialog()), /@ada/)
      click(button(dialog(),label))
    }
    const command = {type,room:'home',...fields}
    assert.deepEqual(sent, [command])
    assert.equal(ui.dialog.type, type)
    ui.ops.receive({error:{code}})
    assert.equal(ui.dialog.type, type)
    assert.equal(text(key(dialog(),'result')), t(code))
    click(button(dialog(),label))
    assert.deepEqual(sent, [command,command])
    ack(type)
    assert.equal(ui.dialog, null)
    assert.equal(ui.rail, false)
  })

  test(type + ' dialogs refuse to submit into another group', ctx => {
    const {ui,room,sent,dialog} = page(ctx,type)
    if (type === 'create') input(id(dialog(),'newName'),'Beta')
    room.id = 'other'
    click(button(dialog(),label))
    assert.deepEqual(sent, [])
    assert.equal(ui.error.code, 'switched')
    assert.equal(text(key(dialog(),'result')), t('switched'))
  })
}

test('a late submission acknowledgement leaves the replacement dialog open', ctx => {
  const {ui,dialog,ack} = page(ctx,'create')
  input(id(dialog(),'newName'),'Beta')
  click(button(dialog(),'新建'))
  click(button(dialog(),'取消'))
  ui.dialog = {type:'inviteMembers',room:'home',query:'ada'}
  ack('create')
  assert.equal(ui.dialog?.type, 'inviteMembers')
  assert.equal(id(dialog(),'search').attrs.value, 'ada')
})

test('invitations search all four fields and report each computer status', ctx => {
  const {ui,dialog,sent,ack} = page(ctx,'inviteMembers')
  ui.data.bots.push(ben)
  ui.data.hosts = [
    {id:'peer',name:'Laptop',online:true,found:1},
    {id:'silent',name:'Desk',online:true}, {id:'off',name:'Office',online:false}
  ]
  assert.match(text(key(dialog(),'peer')), /在线 · 共享了 1 位/)
  assert.match(text(key(dialog(),'silent')), /没有收到名单/)
  assert.match(text(key(dialog(),'off')), /离线/)
  const member = key(dialog(),'a')
  assert.match(text(member), /已在群内/)
  assert.equal(all(member,'type','button').length, 0)
  for (const value of [' benJAMIN ','BN','front','  frontend  ','laptop','none']) {
    input(id(dialog(),'search'),value)
    const tree = dialog()
    assert.deepEqual(all(tree,'class','pick').map(n => n.attrs.key), value === 'none' ? [] : ['b'])
    if (value === 'none') assert.match(text(tree), /没有匹配的成员/)
  }
  input(id(dialog(),'search'),'')
  click(button(dialog(),'加入 Benjamin'))
  assert.deepEqual(sent[0], {type:'invite',key:'b',room:'home'})
  assert.equal(button(dialog(),'加入 Benjamin').attrs['aria-busy'], 'true')
  assert.equal(button(dialog(),'重新查找').attrs['aria-busy'], 'false')
  ack('invite')
  assert.equal(text(key(dialog(),'result')), '已加入群聊')
  click(button(dialog(),'重新查找'))
  assert.deepEqual(sent[1], {type:'scan',room:'home'})
  assert.equal(button(dialog(),'重新查找').attrs['aria-busy'], 'true')
  const warning = {code:'scan_failed'}
  ui.data.warning = warning
  ui.ops.receive({room:ui.data.room,warning})
  assert.equal(text(key(dialog(),'result')), t('scan_failed'))
  ctx.mock.timers.tick(3000)
  ui.data.warning = null
  assert.equal(text(key(dialog(),'result')), t('scan_failed'))
  ui.data.bots = []
  assert.match(text(key(dialog(),'local')), /没有可用的 Bot/)
})

test('sharing distinguishes identical names and toggles the selected computer', ctx => {
  const {ui,sent,dialog,ack} = page(ctx,'sharing')
  assert.match(text(dialog()), /还没有配对的电脑/)
  const host = 'desk-123456'
  ui.data.hosts = [{id:'desk-654321',name:'Mac',online:true},{id:host,name:'Mac',online:true}]
  assert.ok(text(dialog()).includes(t('risk')))
  const hosts = one(dialog(),'class','hosts')
  assert.deepEqual(hosts.children.map(text), ['Mac · 654321','Mac · 123456'])
  click(key(hosts,host))
  assert.equal(key(one(dialog(),'class','hosts'),host).attrs['aria-pressed'], 'true')
  for (const on of [true,false]) {
    const toggle = button(dialog(),'向Mac · 123456共享 Ada')
    assert.equal(toggle.attrs['aria-checked'], String(!on))
    click(toggle)
    assert.deepEqual(sent.at(-1), {room:'home',type:'share',id:'1',host,on})
    ui.data.shared = on ? [{id:'1',host}] : []
    assert.equal(one(key(dialog(),'1'),'role','switch').attrs['aria-busy'], 'true')
    ack('share')
  }
  ui.data.bots = []
  assert.match(text(dialog()), /没有可用的 Bot/)
})

test('unpaired computers and missing Bots still offer revocation', ctx => {
  const {ui,dialog,sent,ack} = page(ctx,'sharing')
  ui.data.bots.push({...ada,id:'3',key:'c',name:'Cy',handle:'cy'})
  ui.data.hosts = [{id:'paired',name:'Mac'}]
  ui.data.shared = [{host:'paired',id:'gone'},{host:'old',id:'1'}]
  assert.match(text(key(dialog(),'gone')), /gone不可用/)
  click(one(key(dialog(),'gone'),'role','switch'))
  ack('share')
  click(key(one(dialog(),'class','hosts'),'old'))
  assert.match(text(dialog()), /已取消配对的电脑/)
  assert.deepEqual(all(dialog(),'class','pick').map(n => n.attrs.key), ['1'])
  assert.doesNotMatch(text(dialog()), /Cy/)
  const toggle = one(dialog(),'role','switch')
  assert.equal(toggle.attrs['aria-checked'], 'true')
  click(toggle)
  assert.deepEqual(sent, [
    {type:'share',host:'paired',id:'gone',on:false,room:'home'},
    {type:'share',host:'old',id:'1',on:false,room:'home'}
  ])
})

test('the ask switch takes effect with one click, and Save is only for the role', ctx => {
  const {ui,room,panel,sent,ack} = page(ctx)
  const member = () => key(panel(),'a')
  const expand = () => click(button(member(),'更多 @ada'))
  const save = () => click(button(member(),'保存'))
  const ask = () => one(member(),'role','switch')
  expand()
  input(one(member(),'maxlength',140),' database ')
  save()
  assert.equal(button(member(),'更多 @ada').attrs['aria-expanded'], 'false')
  assert.deepEqual(sent, [])
  expand()
  input(one(member(),'maxlength',140),'lead')
  // The click itself sends the change. Until the group answers, the switch shows what the group has.
  click(ask())
  assert.deepEqual(sent, [{type:'authorize',key:'a',room:'home',on:true}])
  assert.deepEqual([ask().attrs['aria-checked'], ask().attrs['aria-busy'], ask().attrs.disabled], ['false','true',true])
  assert.deepEqual([button(member(),'保存').attrs['aria-busy'], button(member(),'保存').attrs.disabled], ['false',true])
  room.people = [{...ada,canAsk:true}]
  ack('authorize')
  assert.deepEqual([ask().attrs['aria-checked'], ask().attrs['aria-busy'], ask().attrs.disabled], ['true','false',false])
  assert.match(text(member()), /已保存/)
  // Nothing else was sent, and the role that was being typed is still there to save.
  assert.equal(sent.length, 1)
  assert.equal(button(member(),'更多 @ada').attrs['aria-expanded'], 'true')
  assert.equal(one(member(),'maxlength',140).attrs.value, 'lead')
  save()
  assert.deepEqual(sent.slice(1), [{type:'role',key:'a',room:'home',role:'lead'}])
  assert.deepEqual([ask().attrs['aria-busy'], button(member(),'保存').attrs['aria-busy']], ['false','true'])
  room.people = [{...ada,canAsk:true,role:'lead'}]
  ack('role')
  assert.equal(button(member(),'更多 @ada').attrs['aria-expanded'], 'false')
  assert.equal(text(member()).match(/已保存/g).length, 1)
  ctx.mock.timers.tick(3000)
  assert.doesNotMatch(text(member()), /已保存/)
  // Turning it off is one click as well, with nothing left for Save to do.
  expand()
  click(ask())
  assert.deepEqual(sent.slice(2), [{type:'authorize',key:'a',room:'home',on:false}])
  const lead = {...ada,role:'lead'}
  room.people = [lead]
  ack('authorize')
  assert.equal(ask().attrs['aria-checked'], 'false')
  save()
  assert.equal(sent.length, 3)
  assert.equal(button(member(),'更多 @ada').attrs['aria-expanded'], 'false')
  click(button(member(),'点名回复 @ada'))
  assert.deepEqual(ui.mention.mock.calls[0].arguments, ['ada'])
  expand()
  const remove = button(member(),'移出群聊')
  click(remove)
  const invite = id(panel(),'invite')
  click(invite)
  assert.deepEqual(ui.openDialog.mock.calls.map(c => c.arguments), [['remove',remove,lead],['inviteMembers',invite]])
})

test('a refused role or switch keeps its own feedback in the original group', ctx => {
  const {ui,room,panel,sent} = page(ctx)
  const ask = () => one(panel(),'role','switch')
  click(button(panel(),'更多 @ada'))
  input(one(panel(),'maxlength',140),'lead')
  click(button(key(panel(),'a'),'保存'))
  ui.ops.receive({error:{code:'storage_write'}})
  assert.deepEqual(sent, [{type:'role',key:'a',role:'lead',room:'home'}])
  assert.ok(text(panel()).includes(t('storage_write')))
  // A refused switch stays as it was and says why, without hiding what happened to the role.
  click(ask())
  assert.deepEqual(sent[1], {type:'authorize',key:'a',on:true,room:'home'})
  ui.ops.receive({error:{code:'missing_member'}})
  assert.deepEqual([ask().attrs['aria-checked'], ask().attrs['aria-busy'], ask().attrs.disabled], ['false','false',false])
  assert.ok(text(panel()).includes(t('missing_member')))
  assert.ok(text(panel()).includes(t('storage_write')))
  ui.data.room = {...room,id:'other'}
  assert.ok(!text(panel()).includes(t('storage_write')))
  assert.ok(!text(panel()).includes(t('missing_member')))
  assert.equal(button(panel(),'更多 @ada').attrs['aria-expanded'], 'false')
  ui.data.room = room
  assert.equal(one(panel(),'maxlength',140).attrs.value, 'lead')
  assert.ok(text(panel()).includes(t('storage_write')))
  // Closing the member puts both notices away.
  click(button(panel(),'更多 @ada'))
  assert.ok(!text(panel()).includes(t('storage_write')))
  assert.ok(!text(panel()).includes(t('missing_member')))
})

test('edits made during a save survive acknowledgement and group changes', ctx => {
  const {ui,room,panel,ack} = page(ctx)
  click(button(panel(),'更多 @ada'))
  const role = () => one(panel(),'maxlength',140)
  input(role(),'lead')
  click(button(key(panel(),'a'),'保存'))
  input(role(),'reviewer')
  room.people = [{...ada,role:'lead'}]
  ack('role')
  assert.equal(role().attrs.value, 'reviewer')
  click(all(panel(),'role','tab')[1])
  const memo = () => id(panel(),'memo')
  input(memo(),'first')
  click(id(panel(),'saveMemory'))
  input(memo(),'second')
  room.memory = 'first'
  ack('memory')
  assert.equal(memo().attrs.value, 'second')
  ui.data.room = {...room,id:'other',memory:'another group'}
  assert.equal(memo().attrs.value, 'another group')
  input(memo(),'other draft')
  ui.data.room = room
  assert.equal(memo().attrs.value, 'second')
})

test('group settings validate names and show memory length and save time', ctx => {
  const {ui,room,panel,sent,ack} = page(ctx)
  assert.equal(id(panel(),'rename').attrs.disabled, true)
  input(id(panel(),'groupName'),' Alpha ')
  enter(id(panel(),'groupName'),false)
  assert.equal(id(panel(),'rename').attrs.disabled, true)
  input(id(panel(),'groupName'),'Beta')
  enter(id(panel(),'groupName'),true)
  assert.deepEqual(sent, [])
  assert.equal(id(panel(),'rename').attrs.disabled, false)
  enter(id(panel(),'groupName'),false)
  assert.deepEqual(sent[0], {type:'rename',room:'home',title:'Beta'})
  room.title = 'Beta'
  ack('rename')
  assert.equal(id(panel(),'rename').attrs.disabled, true)
  click(all(panel(),'role','tab')[1])
  assert.equal(id(panel(),'memoryPane').attrs.hidden, false)
  assert.equal(id(panel(),'membersPane').attrs.hidden, true)
  assert.equal(id(panel(),'saveMemory').attrs.disabled, true)
  input(id(panel(),'memo'),'note')
  assert.match(text(panel()), /4\/1500/)
  assert.equal(id(panel(),'saveMemory').attrs.disabled, false)
  click(id(panel(),'saveMemory'))
  assert.deepEqual(sent[1], {type:'memory',room:'home',text:'note'})
  room.memoryAt = now
  room.memory = 'note'
  ack('memory')
  assert.match(text(panel()), /保存于 今天 09:05/)
  assert.equal(id(panel(),'saveMemory').attrs.disabled, true)
  room.memory = 'edited elsewhere'
  assert.equal(id(panel(),'memo').attrs.value, 'edited elsewhere')
  click(id(panel(),'closeInfo'))
  assert.equal(ui.info, false)
  assert.equal(panel(), null)
})

test('member badges distinguish working, offline and unavailable Bots', ctx => {
  const {ui,room,panel} = page(ctx)
  room.people.push({...ben,state:'offline'},{...ada,key:'c',tag:'cy',state:'gone'})
  ui.states.set('ada','working')
  ui.data.round = {route:{tags:['ada']},current:{tag:'ada',state:'working'},done:[],failed:[],queue:[]}
  assert.equal(text(one(key(panel(),'a'),'class','badge attn clip')), '正在回复')
  assert.equal(text(one(key(panel(),'b'),'class','badge clip')), '离线')
  assert.equal(text(one(key(panel(),'c'),'class','badge clip')), '不可用')
})

test('system rows use the event icon and offer failed members another mention', ctx => {
  const {ui,room,chat} = page(ctx)
  const icons = {
    joined:'group',removed:'group',picked:'route',no_match:'alert',stopped:'group',
    members_changed:'group',help_disabled:'group',unfinished:'alert',not_forwarded:'group',route_timeout:'group',
    lead_unavailable:'alert',lead_cleared:'group'
  }
  room.log = Object.keys(icons).map(e => ({
    kind:'system',id:e,at:now,e,author:ada.key,a:{tag:'ada',host:'local',mode:'model',tags:['ada'],reason:'failed'}
  }))
  const tree = chat()
  for (const [event,glyph] of Object.entries(icons)) {
    const row = key(tree,'m-' + event)
    assert.deepEqual(row.children[0], icon(glyph,14))
    assert.equal(row.attrs.class.split(' ').includes('bad'), ['unfinished','lead_unavailable'].includes(event))
    assert.equal(all(row,'aria-label','重新点名').length, Number(event === 'unfinished'))
  }
  room.people = []
  const oldFailure = key(chat(),'m-unfinished')
  assert.match(text(oldFailure), /@ada/)
  assert.equal(all(oldFailure,'aria-label','重新点名').length, 0)
  click(button(tree,'重新点名'))
  assert.deepEqual(ui.mention.mock.calls[0].arguments, ['ada'])
})

test('join notices alone stay empty and each chat day gets one divider', ctx => {
  const {ui,room,chat} = page(ctx)
  const yesterday = now - 86400000
  room.log = [1,2].map(id => ({kind:'system',id,at:yesterday,e:'joined',a:{tag:'ada',host:'local'}}))
  assert.equal(transcript(ui,() => 'empty'), 'empty')
  room.log.push({kind:'owner',id:3,at:yesterday,text:'yesterday'},
    {kind:'owner',id:4,at:now,text:'today'}, {kind:'owner',id:5,at:now+1000,text:'later'})
  const rows = one(chat(),'class','ks-thread__column').children
  assert.deepEqual(rows.map(row => row.attrs.class === 'day' ? text(row) : row.attrs.key),
    ['昨天','m-1','m-2','m-3','今天','m-4','m-5'])
})

test('chat shows both help directions, remote labels and historical names', ctx => {
  const {ui,room,chat} = page(ctx)
  room.people.push(ben)
  const message = {kind:'bot',at:now,text:'answer'}
  room.log = [
    {...message,id:1,tag:'bn',author:ben.key,re:{kind:'ask',tag:'ada'}},
    {...message,id:2,tag:'ada',re:{kind:'back',tag:'bn'}},
    {...message,id:3,tag:'cy',who:'Former member'},
    {...message,id:4,tag:'old'}
  ]
  const tree = chat()
  const remote = key(tree,'m-1')
  assert.match(text(remote), /回答 @ada 的求助/)
  assert.equal(text(one(remote,'class','badge')), 'Laptop')
  click(button(remote,'点名回复'))
  assert.deepEqual(ui.mention.mock.calls[0].arguments, ['bn'])
  assert.match(text(key(tree,'m-2')), /结合 @bn 的回答/)
  assert.match(text(key(tree,'m-3')), /Former member/)
  assert.equal(all(key(tree,'m-3'),'type','button').length, 0)
  assert.match(text(key(tree,'m-4')), /old@old/)
})

test('model line, quota and usage buttons follow the current window without changing the reply', ctx => {
  const {ui,room} = page(ctx)
  const chat = cachedTranscript(ui)
  kettu.locale = 'zh-CN'
  const row = {kind:'bot',id:4,at:now,tag:'ada',author:'a',text:'answer',agent:'pi',model:'gateway/codex/astra',effort:'high',
    usage:{context:{used:222000,size:272000},quota:{used:47,label:'Daily',resetsAt:now+60000},
      lastRequest:{input:10,output:5,cacheRead:990,cacheWrite:0}}}
  room.log.push(row)
  ui.data.models = {agents:[{id:'pi',name:'Pi',models:[{id:row.model,name:'gateway/Astra · ChatGPT'}]}]}
  assert.equal(text(one(chat(),'class','model-line')),'AstraHigh· ChatGPT')
  assert.equal(text(one(chat(),'class','tray-link tray-context')),'82%')
  assert.match(text(one(chat(),'class','tray-link tray-quota')),/已用 47%/)
  ui.composerPrefs = {modelLine:{order:['source','model','effort'],hidden:['effort','model'],source:'full'},indicators:['quota','cacheHit'],limits:'left'}
  assert.equal(text(one(chat(),'class','model-line')),'gateway · ChatGPTAstra')
  assert.equal(text(one(chat(),'class','tray-link tray-context')),'99%')
  assert.equal(text(one(chat(),'class','tray-link tray-quota')),'剩余 53%')
  assert.equal(one(chat(),'class','tray-link tray-context').attrs['aria-haspopup'],'dialog')
  ui.composerPrefs = {indicators:[]}
  assert.equal(all(chat(),'class','tray-link tray-context').length,0)
  assert.equal(all(chat(),'class','tray-link tray-quota').length,0)
  const model = modelParts(ui.data.models,row,{resolvedModel:{agent:'other',model:'other',effort:'low'}})
  assert.equal(model.values.effort,'High')
  assert.match(text(contextPanel(row.usage,model,{})),/22.2万 \/ 27.2万/)
  assert.match(text(contextPanel(row.usage,model,{tokenUnit:'kmb'})),/222K \/ 272K/)
  assert.equal(cacheHit({input:100,cacheRead:null}),null)
  assert.equal(cacheHit({input:0,cacheRead:0}),null)
  assert.equal(cacheHit({input:10,cacheRead:50,cacheWrite:40}),.5)
})

test('thread preferences expand matching groups and details in both history and live turns', ctx => {
  const {ui,room} = page(ctx)
  const chat = cachedTranscript(ui)
  const tools = [{name:'read_file',status:'ok',detail:'ok'},{name:'run_test',status:'error',detail:'failed'}]
  const row = {kind:'bot',id:12,at:now,author:'a',tag:'ada',text:'answer',thinking:'sample',tools}
  room.log.push(row)
  ui.data.round = {token:'round',current:{tag:'ada',state:'working',since:now,thinking:'sample',tools}}
  const states = () => all(chat(),'class','tool-trace has-err').map(group => [group.attrs.open,
    one(group,'class','ktrace-step is-thought').attrs.open,...all(group,'class','ktrace-step').map(step=>step.attrs.open)])
  const closed = [false,false,false,false]
  assert.deepEqual(states(),[closed,closed])
  for (const [thoughtExpand,autoExpandTools,autoExpandDepth,expected] of [
    ['expanded','none','details',[true,true,false,false]],
    ['collapsed','failed','details',[true,false,false,true]],
    ['collapsed','all','groups',[true,false,false,false]],
    ['expanded','failed','groups',[true,true,false,false]],
    ['expanded','all','full',[true,true,true,true]],
    ['collapsed','all','details',[true,false,true,true]],
    ['collapsed','none','details',closed]
  ]) {
    ui.composerPrefs = {thread:{thoughtExpand,autoExpandTools,autoExpandDepth}}
    assert.deepEqual(states(),[expected,expected])
  }
  ui.composerPrefs = {thread:{autoExpandTools:'failed'}}
  row.tools = [tools[0]]
  const history = one(chat(),'class','tool-trace')
  assert.equal(history.attrs.open,false)
  ui.composerPrefs.indicators = ['quota']
  row.text = 'edited'
  assert.equal(one(chat(),'class','tool-trace').attrs.key,history.attrs.key)
  ui.composerPrefs.thread.autoExpandTools = 'all'
  assert.notEqual(one(chat(),'class','tool-trace').attrs.key,history.attrs.key)
  row.tools = []
  assert.equal(one(chat(),'class','tool-trace').attrs.open,false,'tool settings never expand a thought-only group')
  row.thinking = ''
  row.tools = [{name:'run_test',status:'error'}]
  ui.composerPrefs.thread.autoExpandTools = 'failed'
  assert.equal(all(chat(),'class','tool-trace has-err')[0].attrs.open,true,'the group opens even without tool output')
})

test('reading triggers ignore touch entry and dragging and keep keyboard activation', ctx => {
  const {room,chat} = page(ctx)
  room.log.push({kind:'bot',id:3,at:now,author:'a',tag:'ada',text:'answer',model:'model',
    usage:{speed:{rate:42},context:{used:3,size:10},quota:{used:30}}})
  const triggers = all(chat(),'aria-haspopup','dialog')
  assert.equal(triggers.length,4)
  for (const {attrs} of triggers) {
    assert.equal(typeof attrs.onclick,'function')
    assert.equal(typeof attrs.onpointerleave,'function')
    assert.equal(attrs.title,undefined,'native title would overlap the panel')
    attrs.onpointerenter({pointerType:'touch'})
    attrs.onpointerenter({pointerType:'mouse',buttons:1})
  }
})

test('speed popover keeps the last twelve rates, skips unknown timings and shows measured first-token waits', ctx => {
  page(ctx)
  const speed = {scope:'turn',rate:35,requests:57,tokens:27700,approx:false,
    recent:Array.from({length:15},(_,i) => ({rate:i+1,tokens:100})),
    last:{tokens:75,ms:4000,firstTokenMs:3900,generationRate:null},firstToken:{ms:136800,requests:18}}
  const panel = speedPanel(speed)
  const bars = one(panel,'class','kettu-speed__bars').children
  assert.equal(bars.length,12)
  assert.match(bars[0].attrs.title,/^4 tok\/s/)
  assert.equal(bars.at(-1).attrs['data-on'],true)
  assert.match(text(panel),/3.9 秒.*0.1 秒.*7.6 秒/)
  assert.doesNotMatch(text(speedPanel({...speed,firstToken:null,last:{tokens:5,ms:200}})),/首 token|NaN|undefined/)
})

test('live resources precede finished tools, open the owning session and vanish with the active turn', ctx => {
  const {ui,room,sent} = page(ctx)
  const chat = cachedTranscript(ui)
  room.log.push({id:1,kind:'owner',text:'go',at:now})
  ui.data.round = {token:'r1',current:{tag:'ada',state:'working',agent:'pi',sid:'local-session',since:now,
    resources:[{kind:'browser'},{kind:'terminal',label:'Build'}],tools:[{name:'read_file',status:'ok'}]}}
  const grow = one(key(chat(),'live-turn'),'class','grow')
  assert.deepEqual(grow.children.slice(0,3).map(node=>node.tag),['div','section','details'])
  assert.equal(grow.children[0].attrs.class,'who')
  assert.match(text(grow.children[1]),/正在使用 2 项.*浏览器.*Build/)
  click(all(chat(),'class','ks-tray-btn ks-tray-btn--agent')[0])
  assert.deepEqual(sent,[{type:'focus',room:'home',token:'r1'}])
  click(one(chat(),'class','ks-row ks-row--head'))
  assert.equal(all(chat(),'class','ks-row__text').length,0)
  ui.data.round.current.resources = []
  assert.equal(all(chat(),'data-section','live').length,0)
  ui.data.round = null
  assert.equal(all(chat(),'key','live-turn').length,0)
})

test('a throwing send shows a retry with the same client through queue and delivery', ctx => {
  const {ui,room,chat,sent} = page(ctx)
  assert.equal(transcript(ui,() => 'empty'), 'empty')
  ctx.mock.method(kettu,'postMessage', () => { throw Error('offline') }, {times:1})
  ui.outbox.send('home','hello')
  const [entry] = ui.outbox.forRoom('home')
  const row = () => key(chat(),'c-' + entry.client)
  assert.match(text(row()), /未发送：操作失败/)
  click(button(row(),'重试'))
  assert.deepEqual(sent, [{type:'send',room:'home',client:entry.client,text:'hello'}])
  assert.match(text(row()), /发送中…/)
  ui.outbox.receive({room:{log:[{id:2},{client:'another'}]}})
  assert.deepEqual(ui.outbox.forRoom('home'), [entry])
  ui.outbox.receive({accepted:entry.client})
  ui.outbox.receive({error:{client:entry.client,code:'queue_full'}})
  assert.doesNotMatch(text(row()), /未发送|重试|发送中/)
  assert.equal(text(one(row(),'class','state')), '09:05')
  room.pending = [1]
  room.log = [{kind:'owner',id:1,at:now,text:'hello',client:entry.client}]
  ui.outbox.receive({room,accepted:entry.client})
  assert.match(text(row()), /排队中，等上一轮结束/)
  room.pending = []
  assert.equal(text(one(row(),'class','state')), '09:05')
})

test('a throwing settings request unlocks controls and explains the failure', ctx => {
  const {ui,panel,sent} = page(ctx,'sharing')
  ctx.mock.method(kettu,'postMessage', () => { throw Error('offline') }, {times:1})
  input(id(panel(),'groupName'),'Beta')
  click(id(panel(),'rename'))
  assert.equal(id(panel(),'rename').attrs.disabled, false)
  assert.equal(text(ui.ops.notice('rename')), t('unexpected'))
  assert.equal(ui.error.code, 'unexpected')
  click(id(panel(),'rename'))
  assert.deepEqual(sent, [{type:'rename',title:'Beta',room:'home'}])
})

test('refresh and group switches ignore overlapping actions and unrelated replies', ctx => {
  const {ui,sent,room} = page(ctx)
  const {ops} = ui
  ops.run('refresh',[{type:'open'}])
  assert.equal(text(ops.notice('refresh')), t('progress'))
  ops.run('pick',[{type:'pick',id:'other'}])
  assert.equal(sent.length, 1)
  assert.ok(ops.receive({room}))
  ops.run('pick',[{type:'pick',id:'other'}])
  assert.equal(ops.receive({room}), false)
  assert.ok(ops.receive({room:{id:'other'}}))
  assert.equal(ops.attrs('pick').disabled, false)
})

for (const type of ['clear','delete']) {
  test(type + ' confirmation names the group and cancel sends nothing', ctx => {
    const {ui,dialog,sent} = page(ctx,type)
    assert.match(text(dialog()),/Alpha/)
    click(button(dialog(),t('cancel')))
    assert.equal(ui.dialog,null)
    assert.deepEqual(sent,[])
    ui.dialog = {type,room:'home'}
    click(button(dialog(),t(type)))
    assert.deepEqual(sent,[{type,room:'home',confirmed:true}])
  })
}

test('new group suggests selected names until the user edits the title', ctx => {
  const {ui,dialog,sent} = page(ctx,'create')
  ui.data.bots.push(ben)
  ui.data.hosts.push({id:'peer',name:'Laptop',online:true})
  click(button(dialog(),'Ada'))
  assert.equal(id(dialog(),'newName').attrs.value,'Ada')
  input(id(dialog(),'newName'),'My title')
  click(button(dialog(),'Benjamin'))
  assert.equal(id(dialog(),'newName').attrs.value,'My title')
  click(button(dialog(),'新建'))
  assert.deepEqual(sent,[{type:'create',title:'My title',room:'home',keys:['a','b'],...defaults}])
})

test('a recovered Bot list clears the refresh notice as well as the banner',ctx => {
  const {ui} = page(ctx)
  ui.ops.run('refresh',[{type:'open'}])
  ui.data.warning = {code:'bots_unavailable',a:{}}
  ui.ops.receive(ui.data)
  assert.equal(ui.ops.notice('refresh'),null)
  ui.data.warning = null
  ui.ops.receive({...ui.data,sync:true})
  assert.equal(ui.ops.notice('refresh'),null)
})

test('old replies never borrow a new member’s avatar, source or mention action',ctx => {
  const {room,chat,ui} = page(ctx)
  room.people = [{...ada,key:'replacement',host:'desk',label:'Wrong desk',
    avatar:{kind:'preset',preset:'fox',palette:'fox'}}]
  ui.states.set('ada','working')
  room.log = [ada.key,undefined].map((author,id) => ({
    id,author,kind:'bot',tag:'ada',who:'Old name',text:'Answer',at:now,source:'Original desk'
  }))
  room.log.push({id:3,kind:'system',e:'unfinished',author:ada.key,a:{tag:'ada',reason:'failed'},at:now})
  const tree = chat()
  for (const id of [0,1]) {
    const row = key(tree,'m-'+id)
    assert.equal(all(row,'aria-label','点名回复').length,0)
    assert.equal(all(row,'data-fig','fox').length,0)
    assert.match(text(row),/Old name/)
    assert.match(text(row),/Original desk/)
    assert.doesNotMatch(text(row),/Wrong desk/)
  }
  assert.equal(all(tree,'aria-label','重新点名').length,0)
})

test('clicking the member named all inserts a direct mention, never a broadcast',async ctx => {
  const w = world()
  w.state.bots[0].handle = 'all'
  const data = await w.invite()
  const {ui,panel} = page(ctx)
  ui.data = data
  const bot = data.room.people[0]
  click(button(panel(),'点名回复 @'+bot.tag))
  const [tag] = ui.mention.mock.calls[0].arguments
  const {round} = await w.send('@'+tag+' question')
  assert.deepEqual(round.route,{mode:'mention',tags:[bot.tag]})
  await w.answer('done')
  assert.equal(w.last().round,null)
  assert.deepEqual(w.state.handoffs.map(h=>h.bot),['a'])
})

for (const locale of ['zh-CN','en']) {
  test('empty chat follows all reply modes without switching rooms in '+locale,ctx => {
    const {ui,room,panel,sent,ack} = page(ctx)
    language(locale)
    room.replyMode = 'auto'
    room.log = [{kind:'system',id:1,at:now,e:'joined',a:{tag:'ada',host:'local'}}]
    const draw = cachedTranscript(ui)
    const hint = () => text(id(draw(),'empty').children.find(node => node.tag === 'p'))
    assert.equal(hint(),t('firstMessageHint'))
    for (const [mode,expected] of [['mention','mentionPrompt'],['all','allPrompt'],['auto','firstMessageHint']]) {
      click(key(panel(),mode))
      assert.deepEqual(sent.at(-1),{type:'mode',mode,room:'home'})
      room.replyMode = mode
      ack('mode')
      assert.equal(hint(),t(expected))
    }
  })
}

test('settings choose the default assignee in a dialog and any other mode ends it',ctx => {
  const {ui,room,panel,sent,ack,dialog} = page(ctx)
  const control = () => id(panel(),'leadMode')
  room.people = []
  assert.equal(control().attrs.disabled,true)
  room.people = [ada,{...ben,state:'offline'}]
  assert.equal(control().attrs.disabled,false)
  assert.equal(control().attrs['aria-pressed'],'false')
  assert.equal(text(control()),'默认接单')
  assert.equal(key(panel(),'auto').attrs['aria-pressed'],'true')
  click(control())
  assert.equal(ui.openDialog.mock.calls[0].arguments[0],'leadMember')
  ui.dialog = {type:'leadMember',room:'home'}
  assert.match(text(key(dialog(),'b')),/@bn · Laptop · frontend.*离线/)
  click(button(dialog(),'设为默认接单 @bn'))
  assert.deepEqual(sent,[{type:'mode',mode:'lead',key:'b',room:'home'}])
  ui.ops.receive({error:{code:'missing_member'}})
  assert.equal(ui.dialog.type,'leadMember')
  assert.equal(text(key(dialog(),'result')),t('missing_member'))
  click(button(dialog(),'设为默认接单 @bn'))
  room.lead = 'b'
  ack('mode')
  assert.equal(ui.dialog,null)
  assert.equal(control().attrs['aria-pressed'],'true')
  assert.equal(text(control()),'默认接单 · @bn')
  assert.equal(key(panel(),'auto').attrs['aria-pressed'],'false')
  assert.equal(one(key(panel(),'b'),'class','badge lead').attrs['aria-label'],'默认接单')
  assert.equal(text(one(key(panel(),'b'),'class','badge clip')),'离线')
  assert.equal(all(key(panel(),'a'),'class','badge lead').length,0)
  ui.dialog = {type:'leadMember',room:'home'}
  assert.equal(all(dialog(),'aria-label','设为默认接单 @bn').length,0)
  assert.match(text(key(dialog(),'b')),/当前/)
  assert.ok(button(dialog(),'设为默认接单 @ada'))
  ui.dialog = null
  click(key(panel(),'all'))
  assert.deepEqual(sent.at(-1),{type:'mode',mode:'all',room:'home'})
})

test('the composer and an empty chat name the default assignee and warn when it is down',ctx => {
  const {ui,room} = page(ctx)
  room.log = [{kind:'system',id:1,at:now,e:'joined',a:{tag:'ada',host:'local'}}]
  const draw = cachedTranscript(ui)
  const hint = () => text(id(draw(),'empty').children.find(node => node.tag === 'p'))
  const selected = () => modeOptions(room,false).find(row => row.checked).label
  const warning = mode => recipientWarning({mode},null,room)
  assert.equal(hint(),t('firstMessageHint'))
  assert.equal(selected(),'自动选择')
  assert.equal(warning('auto'),null)
  room.lead = 'a'
  assert.equal(hint(),t('leadPrompt',{tag:'ada'}))
  assert.equal(selected(),'默认接单 · @ada')
  assert.equal(warning('auto'),null)
  room.people = [{...ada,state:'gone'}]
  assert.equal(text(warning('auto')),'默认接单 · @ada · 不可用')
  assert.equal(warning('mention'),null)
  room.lead = 'missing'
  assert.equal(selected(),'自动选择')
})

test('a group of another computer keeps avatars read-only, invites from its own computer and says why it is away',ctx => {
  const {ui,room,chat,panel,dialog,sent} = page(ctx)
  const far = '["B","home"]'
  Object.assign(room,{id:far,rid:'home',host:'B',hostName:'Desk B'})
  room.log = [{kind:'bot',at:now,id:2,text:'hello',tag:'ada',author:'a'}]
  assert.equal(all(chat(),'aria-label','编辑成员头像 @ada').length,0)
  assert.match(text(chat()),/hello/)
  click(button(panel(),'更多 @ada'))
  assert.equal(all(panel(),'aria-label','编辑成员头像').length,0)
  assert.equal(all(panel(),'aria-label','编辑成员头像 @ada').length,0)
  assert.equal(all(panel(),'id','editGroupAvatar').length,0)
  assert.ok(id(panel(),'leadMode'))
  ui.data.far = {host:'B',name:'Desk B',hosts:[{id:'C',name:'Den',online:true,found:1}],bots:[
    {key:'r',id:'9',handle:'rex',name:'Rex',role:'review',host:'B',label:'Desk B'},
    {key:'m',id:'1',handle:'amy',name:'Amy',role:'db',host:'local',label:'本机'},
    {key:'c',id:'5',handle:'cy',name:'Cy',role:'',host:'C',label:'Den'}]}
  ui.dialog = {type:'inviteMembers',room:far,query:''}
  const tree = dialog()
  assert.deepEqual(all(tree,'class','pick').map(n => n.attrs.key),['r','m','c'])
  assert.deepEqual(['B','local','C'].map(k => text(key(tree,k).children[0])),['Desk B','本机','Den在线 · 共享了 1 位'])
  click(button(tree,'加入 Rex'))
  assert.deepEqual(sent,[{type:'invite',key:'r',room:far}])
  ui.dialog = null
  ui.ops.receive({done:'invite'})
  Object.assign(room,{away:'offline',people:[],log:[]})
  assert.equal(panel(),null)
  assert.match(text(id(chat(),'away')),/Desk B 离线/)
  click(button(chat(),'重试'))
  assert.deepEqual(sent.at(-1),{type:'open',room:far})
  ui.ops.receive({room})
  for (const [away,words,retry] of [['loading',/正在读取 Desk B 上的群聊/,0],['silent',/Desk B 没有回应/,1],
    ['denied',/Desk B 没有开放群聊/,1],['unpaired',/已取消配对/,0]]) {
    room.away = away
    assert.match(text(id(chat(),'away')),words)
    assert.equal(all(chat(),'id','retryAway').length,retry)
  }
})

test('sharing lets a paired computer be shut out of the groups here and let back in',ctx => {
  const {ui,sent,dialog,ack} = page(ctx,'sharing')
  ui.data.hosts = [{id:'peer',name:'Laptop',online:true}]
  const toggle = () => button(dialog(),'允许Laptop查看和使用这台电脑上的群聊')
  assert.equal(toggle().attrs['aria-checked'],'true')
  click(toggle())
  assert.deepEqual(sent,[{type:'guest',host:'peer',on:false,room:'home'}])
  assert.equal(toggle().attrs['aria-busy'],'true')
  ui.data.closed = ['peer']
  ack('guest')
  assert.equal(toggle().attrs['aria-checked'],'false')
  click(toggle())
  assert.deepEqual(sent.at(-1),{type:'guest',host:'peer',on:true,room:'home'})
  ack('guest')
  // A computer that is no longer paired has nothing to shut, unless it still is shut.
  ui.data.hosts = []
  ui.data.shared = [{host:'peer',id:'1'}]
  const gone = '允许已取消配对的电脑查看和使用这台电脑上的群聊'
  assert.equal(button(dialog(),gone).attrs['aria-checked'],'false')
  ui.data.closed = []
  assert.equal(all(dialog(),'aria-label',gone).length,0)
  assert.equal(all(dialog(),'role','switch').length,1)
})

test('member and group avatar controls open editors and keep roster identity',ctx => {
  const {panel,ui,chat,room} = page(ctx)
  click(id(panel(),'editGroupAvatar'))
  click(button(panel(),'编辑成员头像 @ada'))
  click(button(panel(),'更多 @ada'))
  assert.equal(all(panel(),'aria-label','编辑成员头像').length,0)
  room.log = [{kind:'bot',at:now,id:2,text:'hello',tag:'ada',author:'a'}]
  assert.equal(all(chat(),'aria-label','编辑成员头像 @ada').length,0)
  assert.deepEqual(ui.openDialog.mock.calls.map(c=>[c.arguments[0],c.arguments[2]?.key]),
    [['groupAvatar',undefined],['memberAvatar','a']])
})

test('group avatar dialog previews the saved animal, edits palette and validates text before saving',ctx => {
  const {ui,dialog,room,sent,ack} = page(ctx,'groupAvatar')
  room.avatar = {kind:'preset',preset:'owl',palette:'plum'}
  assert.equal(one(id(dialog(),'avatarPreview'),'data-fig','owl').attrs['data-state'],'idle')
  click(id(dialog(),'avatar-monogram'))
  input(id(dialog(),'avatarText'),'ABC')
  assert.equal(button(dialog(),t('save')).attrs.disabled,true)
  input(id(dialog(),'avatarText'),'林🌿')
  click(id(dialog(),'palette-sage'))
  assert.match(text(id(dialog(),'avatarPreview')),/林🌿/)
  click(button(dialog(),t('save')))
  assert.deepEqual(sent,[{room:'home',type:'avatar',target:'group',avatar:{kind:'monogram',text:'林🌿',palette:'sage'}}])
  ack('avatar')
  assert.equal(ui.dialog,null)
})

test('member avatar can follow latest Bot, select a preset, cancel or restore following',ctx => {
  const {ui,room,dialog,sent} = page(ctx,'memberAvatar')
  const bot = room.people[0] = {...ada,avatar:{kind:'preset',preset:'fox',palette:'fox'}}
  assert.equal(id(dialog(),'avatar-auto').attrs['aria-pressed'],'true')
  bot.avatar = {kind:'monogram',text:'AK',palette:'cyan'}
  assert.match(text(id(dialog(),'avatarPreview')),/AK/)
  click(id(dialog(),'avatar-preset'))
  click(id(dialog(),'animal-owl'))
  click(id(dialog(),'palette-cyan'))
  assert.ok(one(id(dialog(),'avatarPreview'),'data-fig','owl'))
  click(button(dialog(),t('cancel')))
  assert.deepEqual(sent,[])
  bot.customized = true
  bot.originalAvatar = {kind:'preset',preset:'whale',palette:'sage'}
  ui.dialog = {type:'memberAvatar',member:bot,room:'home'}
  click(id(dialog(),'avatar-auto'))
  assert.ok(one(id(dialog(),'avatarPreview'),'data-fig','whale'))
  click(button(dialog(),t('save')))
  assert.deepEqual(sent,[{room:'home',type:'avatar',target:'member',key:ada.key,avatar:null}])
})

test('photo editor shows the stored thumbnail and rejects an unsupported or oversized selection',async ctx => {
  const {room,dialog,sent} = page(ctx,'groupAvatar')
  const src = 'data:image/webp;base64,UklGRk4AAABXRUJQVlA4IEIAAAAQBACdASpAAEAAPm02mEkkIyKhIggAgA2JaQB2APwAACTYCvELjALiAAD+7kMf//iGej1Ml3//zBK/IN1yAAAAAAA='
  room.avatar = {kind:'photo',src}
  assert.equal(one(id(dialog(),'avatarPreview'),'src',src).tag,'img')
  for (const file of [{type:'image/svg+xml',size:200},{type:'image/png',size:9000000}]) {
    await id(dialog(),'avatarFile').attrs.onchange({target:{files:[file]}})
    assert.match(text(dialog()),/无法读取图片/)
    assert.equal(button(dialog(),t('save')).attrs.disabled,true)
  }
  assert.deepEqual(sent,[])
})

test('delete is enabled for one group, names it, and waits for confirmation',ctx => {
  const {panel,ui,dialog,sent} = page(ctx)
  const control = id(panel(),'delete')
  assert.ok(!control.attrs.disabled)
  click(control)
  assert.equal(ui.openDialog.mock.calls[0].arguments[0],'delete')
  assert.deepEqual(sent,[])
  ui.dialog = {type:'delete',room:'home'}
  assert.match(text(dialog()),/Alpha/)
  click(button(dialog(),t('cancel')))
  assert.deepEqual(sent,[])
})

for (const [current, mode] of [['discuss','work'], ['work','discuss']]) {
  test('create from ' + current + ' displays and saves global ' + mode + ' defaults', async ctx => {
    const w = world({settings:{defaultExecutionMode:mode, defaultMaxRounds:7, defaultMaxMessages:22,
      defaultTurnTimeoutMinutes:0}})
    await w.ui('open')
    await w.ui('room_execution', {executionMode:current})
    const existing = await w.ui('room_limits', {limits:{maxRounds:2, maxMessages:4, turnTimeoutMinutes:5}})
    const {ui, dialog, sent} = page(ctx, 'create')
    ui.data = existing
    const form = dialog()
    assert.equal(key(form,mode).attrs['aria-pressed'], 'true')
    assert.equal(id(form,'newLimitRounds').attrs.value, '7')
    assert.equal(id(form,'newLimitMessages').attrs.value, '22')
    assert.equal(id(form,'newLimitTimeout').attrs.value, '0')
    input(id(form,'newName'), 'New')
    click(button(dialog(),'新建'))
    const created = await w.ui('create', sent[0])
    assert.equal(created.room.executionMode, mode)
    assert.deepEqual(created.room.limits, existing.defaults.limits)
    assert.equal(ui.ops.receive(created), true)
    ui.data = created
    ui.dialog = {type:'create', room:created.room.id, name:'Custom', query:''}
    click(key(dialog(),current))
    input(id(dialog(),'newLimitRounds'), '8')
    input(id(dialog(),'newLimitTimeout'), '15')
    click(button(dialog(),'新建'))
    const custom = await w.ui('create', sent[1])
    const reload = world({storage:Object.fromEntries(w.plugin.storage)})
    const restored = await reload.ui('open')
    assert.equal(restored.room.id, custom.room.id)
    assert.equal(restored.room.executionMode, current)
    assert.deepEqual(restored.room.limits, {maxRounds:8, maxMessages:22, turnTimeoutMinutes:15})
    assert.equal(reload.room('home').executionMode, current)
    assert.deepEqual(reload.room('home').limits, existing.room.limits)
  })
}

test('a member config receipt only closes the draft whose workspace was saved', ctx => {
  const {room,panel,sent,ack} = page(ctx)
  click(button(panel(),'更多 @ada'))
  const workspace = () => button(key(panel(),'a'), t('memberWorkspace'))
  input(workspace(), '/first')
  click(button(key(panel(),'a'),'保存'))
  assert.equal(sent[0].workspace, '/first')
  input(workspace(), '/second')
  room.people = [{...ada, workspace:'/first'}]
  ack('member_config')
  assert.equal(workspace().attrs.value, '/second')
  click(button(key(panel(),'a'),'保存'))
  assert.equal(sent[1].workspace, '/second')
})

test('draft preview contains just speaker names and chat text and keeps edits through sync', ctx => {
  const {ui,room,dialog,sent} = page(ctx,'draft')
  room.log = [
    {kind:'system',text:'private notification'},
    {kind:'owner',text:'hello',client:'private id'},
    {kind:'bot',who:'Ada',text:'hello back',thinking:'private',sid:'private',tools:[{name:'secret'}]}
  ]
  const field = () => id(dialog(),'draftText')
  assert.equal(field().attrs.value,t('me')+'\nhello\n\nAda\nhello back')
  input(field(),'  ')
  assert.equal(button(dialog(),t('draftOpen')).attrs.disabled,true)
  input(field(),'edited\n/fix')
  room.log.push({kind:'bot',who:'Ben',text:'late'})
  assert.equal(field().attrs.value,'edited\n/fix')
  assert.deepEqual(sent,[])
  click(button(dialog(),t('draftOpen')))
  assert.deepEqual(sent,[{type:'draft',text:'edited\n/fix',room:'home'}])
  ui.ops.receive({error:{code:'draft_unavailable'}})
  assert.equal(field().attrs.value,'edited\n/fix')
  assert.ok(!button(dialog(),t('copyText')).attrs.disabled)
  assert.ok(text(dialog()).includes(t('draft_unavailable')))
})

test('draft copy uses the edited text and selects it for manual copy if the clipboard is blocked', async ctx => {
  const {room,dialog,sent} = page(ctx,'draft')
  room.log = [{kind:'owner',text:'original'}]
  input(id(dialog(),'draftText'),'edited')
  const writes = []
  let selected = false
  class Field { select() { selected = true } }
  const clipboard = {async writeText(value) { writes.push(value) }}
  for (const [key,value] of Object.entries({
    navigator:{clipboard},HTMLTextAreaElement:Field,document:{querySelector:() => new Field()}
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    ctx.after(() => {
      if (previous) Object.defineProperty(globalThis,key,previous)
      else delete globalThis[key]
    })
  }
  await click(button(dialog(),t('copyText')))
  assert.deepEqual(writes,['edited'])
  assert.ok(text(dialog()).includes(t('copiedText')))
  clipboard.writeText = async () => { throw Error('clipboard blocked') }
  await click(button(dialog(),t('copyText')))
  assert.equal(selected,true)
  assert.ok(text(dialog()).includes(t('copyManually')))
  assert.deepEqual(sent,[])
})
