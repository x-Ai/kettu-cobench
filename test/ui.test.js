import { watchRoster } from '../sh.kettu/ui/roster-sync.js'
import { dialogContent } from '../sh.kettu/ui/dialogs.js'
import { outbox, prose, transcript } from '../sh.kettu/ui/chat.js'
import { operations } from '../sh.kettu/ui/actions.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { loadPluginFromSource } from '../testing/sdk.js'
import { language, messages, t, eventText, title } from '../sh.kettu/ui/i18n.js'
import { markdown, highlights, recipients, atCursor, rankMentions, editingMention, clock, day, elapsed, turnStates, machineSections } from '../sh.kettu/ui/text.js'

const source = readFileSync('sh.kettu/main.js', 'utf8')
const manifest = JSON.parse(readFileSync('plugin.json', 'utf8'))
function inspect(expression) {
  const plugin = loadPluginFromSource({manifest, source:source +
    '\nexports.group_help = input => JSON.stringify(' + expression + ')'})
  return async input => JSON.parse(await plugin.tool('group_help', input))
}

test('page translations match placeholders and cover all script codes', async () => {
  const fields = str => (str.match(/\{\w+\}/g) || []).sort()
  for (const [key, pair] of Object.entries(messages)) {
    assert.equal(pair.length, 2, key)
    assert.ok(pair.every(v => v.trim()), key)
    assert.deepEqual(fields(pair[0]), fields(pair[1]), key)
    assert.doesNotMatch(pair[1], /\p{Script=Han}/u, key)
  }
  const keys = await inspect('Object.keys(messages)')({})
  const nativeOnly = new Set(['compose_quota','sent','no_groups','create_hint','read','write','switch_group',
    'group','roster','full','replyTo','method','history','missing_message','none_available','eligible',
    'remove_confirm','target','automatic','stop_confirm','invite_hint','first_hint','next','queued','host','live','incomplete'])
  for (const key of keys) if (!nativeOnly.has(key)) assert.ok(messages[key], key)
  const group = {id:'home', title:'我的群聊'}
  language('zh-TW')
  assert.equal(title(group), '我的群聊')
  assert.equal(eventText({e:'picked',a:{mode:'keyword',tags:['ada','ben']}}), '按职责匹配：@ada、@ben')
  assert.equal(eventText({e:'lead_unavailable',a:{tag:'ada',reason:'offline'}}),
    '默认接单成员 @ada 无法接单：离线。消息已记录，没有交给任何成员。请用 @ 点名，或在群设置里更换。')
  assert.equal(eventText({e:'lead_cleared',a:{tag:'ada',mode:'mention'}}),
    '默认接单成员 @ada 已移出，本群不再有默认接单成员。不点名的消息改按「仅点名时」处理。')
  language('fr')
  assert.match(eventText({e:'lead_cleared',a:{tag:'ada',mode:'auto'}}), /follow “auto-pick”\.$/)
  assert.equal(title(group), 'My group')
  assert.equal(eventText({e:'joined',a:{tag:'ada',host:'local',label:'本机'}}), '@ada joined · This computer')
  assert.equal(eventText({e:'unfinished',a:{tag:'ben',reason:'raw',detail:'exact $&'}}), '@ben did not finish: exact $&')
  assert.equal(eventText({text:'老通知'}), '老通知')
  assert.equal(t('me'), 'You')
})

test('recipient decisions match the real script validator, including mention boundaries', async () => {
  const people = [{tag:'ada'}, {tag:'ben'}]
  const validate = inspect('(() => { try { return messageInput({people:input.people,pending:[]},input.text).tags } catch (e) { return e.problem } })()')
  for (const text of ['x@y.com','a+q@ada','foo.@ben','a-@ada','@','＠','@ADA','＠BeN @ada @BEN',
    '试试@ada','@unknown','@no @ALL','＠所有人','@all @ben','@?','hello @','@ada @','x@所有人','@ada_2']) {
    const result = recipients(text, people)
    assert.deepEqual(result.error || result.tags, await validate({text, people}), text)
  }
  assert.equal(atCursor('abc@ada', 7), null)
  assert.deepEqual(atCursor('hi ＠Ad', 6), {start:3,end:6,query:'ad'})
  assert.deepEqual(recipients('@ALL',people), {mode:'all',tags:['ada','ben']})
})

test('Markdown produces safe data for headings, quotes, inline formatting, links, lists and fences', () => {
  const tags = new Set(['ada'])
  const blocks = markdown('# Heading\n\n> one\n> two\n\n**hi** *x* \x60@ada\x60 @ADA\n\n1. first\n   - sub\n2. next\n\n[report](https://ex.test/a) https://ex.test/b\n\x60\x60\x60js\n<img onerror=bad>',tags)
  assert.deepEqual(blocks.map(b => b.type), ['p','blockquote','p','ol','p','pre'])
  assert.equal(blocks[0].children[0].type, 'strong')
  assert.equal(blocks[1].children[0], 'one\ntwo')
  assert.deepEqual(blocks[2].children.filter(v => v.type).map(v => v.type), ['strong','em','code','mark'])
  assert.equal(blocks[3].children[0].children[1].type, 'ul')
  assert.equal(blocks[3].children.length, 2)
  assert.equal(blocks[4].children.join(''), 'report (https://ex.test/a) https://ex.test/b')
  assert.deepEqual(blocks[5].children[0].children, ['<img onerror=bad>'])
  assert.deepEqual(highlights('a@ada, @unknown',tags), ['a@ada, @unknown'])
  assert.deepEqual(markdown('~~~\na\n~~~\nb').map(b => b.type), ['pre','p'])
})

test('deep emphasis preserves the words and renders at most five levels', () => {
  function render(source) {
    let levels = 0
    function visible(part, depth = 0) {
      if (typeof part === 'string') return part
      if (part.type === 'em' || part.type === 'strong') depth++
      levels = Math.max(levels,depth)
      return part.children.map(child => visible(child,depth)).join('')
    }
    const [paragraph] = markdown(source)
    return {text:visible(paragraph),levels}
  }
  assert.deepEqual(render('# **one __two *three _four center_ three* two__ one**'), {
    text:'one two three four center three two one',levels:5
  })
  for (const marks of [['*','_'],['**','__','*','_']]) {
    let source = 'center'
    let words = source
    for (let i = 1; i <= 8; i++) {
      const mark = marks[i % marks.length]
      source = mark + 'left' + i + ' ' + source + ' right' + i + mark
      words = 'left' + i + ' ' + words + ' right' + i
    }
    const {text,levels} = render(source)
    assert.ok(levels <= 5)
    assert.equal(text.replace(/[*_]/g,''), words)
  }
})

test('local calendar and elapsed time handle midnight and clock skew', () => {
  const now = new Date(2026,0,1,0,3).getTime()
  assert.equal(clock(now),'00:03')
  assert.deepEqual(day(now,now),['today'])
  assert.deepEqual(day(now-300000,now),['yesterday'])
  assert.deepEqual(day(new Date(2025,11,26),now),['date',{month:12,day:26}])
  assert.equal(elapsed(1000,63000),'1:02')
  assert.equal(elapsed(2000,1000),'0:00')
})

test('round members appear once, with current work overriding past and future turns', () => {
  const states = turnStates({route:{tags:['ada','ben']}, done:['ada','ben'], queue:['ada','ben'],
    current:{tag:'ada',state:'working'}, failed:['cy']})
  assert.deepEqual([...states], [['ada','replying'],['ben','inQueue'],['cy','unfinishedState']])
})

test('the rail groups by computer only when a computer is paired', () => {
  const groups = [{id:'home'},{id:'["B","home"]',host:'B'},{id:'x'},{id:'["C","y"]',host:'C'}]
  assert.equal(machineSections(groups,[]), null)
  assert.equal(machineSections(groups), null)
  const sections = machineSections(groups,[{id:'B',name:'Desk',online:true,state:'ok'},{id:'D',name:'Den',online:false,state:'offline'}])
  assert.deepEqual(sections.map(s => [s.id,s.name,s.state,s.groups.map(g => g.id)]),
    [['local',undefined,undefined,['home','x']],['B','Desk','ok',['["B","home"]']],['D','Den','offline',[]]])
  language('en')
  assert.equal(title({id:'["B","home"]',rid:'home',title:'我的群聊'}), 'My group')
  assert.equal(title({id:'["B","home"]',rid:'home',title:'Ops'}), 'Ops')
})

test('the page stays local and uses theme tokens and scalable type', () => {
  const dir = 'sh.kettu/ui/'
  for (const name of readdirSync(dir)) {
    const file = readFileSync(dir + name,'utf8')
    if (name.endsWith('.css')) {
      const css = file.replace(/\/\*[\s\S]*?\*\//g,'')
      if (name !== 'bot-avatar.css') assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklch|oklab|color)\s*\(/i)
      assert.doesNotMatch(css, /(?:^|[\s:,(])(?:white|black|red|blue|orange|gray|grey|green)(?=[\s;,)])/i)
      assert.doesNotMatch(css, /(?:box|text)-shadow\s*:|font(?:-size)?\s*:[^;]*\dpx/i)
      for (const [,size] of css.matchAll(/(?:font-size|--fs-\w+)\s*:\s*([\d.]+)rem/g)) {
        assert.ok(Number(size) >= .846)
      }
      assert.match(css, /prefers-reduced-motion/)
      if (name !== 'bot-avatar.css') assert.match(css, /:focus-visible/)
    } else {
      assert.doesNotMatch(file, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval|new Function|DOMParser)\b/,name)
      assert.doesNotMatch(file, /\b(?:fetch|WebSocket|XMLHttpRequest|EventSource|sendBeacon|importScripts)\b|(?:href|src)=["']https?:/i,name)
      for (const [,key] of file.matchAll(/\b(?:t|button)\('(\w+)'/g)) assert.ok(messages[key],key)
    }
  }
})

function fakePage(ctx) {
  const sent = []
  ctx.mock.timers.enable({apis:['setTimeout']})
  globalThis.kettu = {postMessage:message => sent.push(message)}
  ctx.after(() => { delete globalThis.kettu })
  return sent
}

test('independent sends survive a room switch, rejection, retry and late confirmation', ctx => {
  const sent = fakePage(ctx)
  const queue = outbox(() => {})
  queue.send('a','one')
  queue.send('b','two')
  const [a,b] = sent
  assert.notEqual(a.client,b.client)
  queue.receive({error:{client:b.client,code:'queue_full',a:{}}})
  assert.equal(queue.forRoom('b')[0].error.code,'queue_full')
  ctx.mock.timers.tick(29999)
  assert.ok(!queue.forRoom('a')[0].error)
  ctx.mock.timers.tick(1)
  assert.equal(queue.forRoom('a')[0].error.code,'noAck')
  queue.retry(queue.forRoom('a')[0])
  assert.deepEqual(sent[2],a)
  assert.equal(queue.forRoom('a').length,1)
  queue.receive({accepted:a.client})
  ctx.mock.timers.tick(15000)
  assert.equal(queue.forRoom('a')[0].accepted,true)
  assert.equal(queue.forRoom('a')[0].error,undefined)
  queue.receive({room:{log:[{client:a.client}]}})
  assert.equal(queue.forRoom('a').length,0)
  queue.receive({room:{log:[{client:b.client}]}})
  assert.equal(queue.forRoom('b').length,0)
})

test('operations given together wait for the right acknowledgement and unlock after a timeout', ctx => {
  const sent = fakePage(ctx)
  const ops = operations({data:{room:{id:'test'}},draw() {}})
  ops.run('member',[{type:'role',role:'UI'},{type:'authorize',on:true}])
  assert.equal(ops.attrs('member')['aria-busy'],'true')
  assert.deepEqual(sent,[{type:'role',room:'test',role:'UI'}])
  assert.equal(ops.receive({done:'memory'}),false)
  assert.equal(ops.receive({error:{client:'x',code:'queue_full'}}),false)
  assert.equal(sent.length,1)
  ops.receive({done:'role'})
  assert.deepEqual(sent[1],{type:'authorize',room:'test',on:true})
  ctx.mock.timers.tick(30000)
  assert.equal(ops.attrs('member').disabled,false)
  assert.deepEqual(ops.notice('member').children,[t('noAck')])
  ops.run('dialog',[{type:'create',title:''}])
  ops.receive({error:{code:'name_required',a:{}}})
  assert.deepEqual(ops.notice('dialog').children,[t('name_required')])
  assert.equal(ops.attrs('dialog').disabled,false)
})

test('loose numbered lists retain paragraphs and actual start attributes', () => {
  const blocks = prose(markdown('1. a\n\n2. b\n\n   补充说明\n\n3. c'))
  assert.equal(blocks.length,1)
  assert.equal(blocks[0].tag,'ol')
  assert.equal(blocks[0].attrs.start,1)
  const items = blocks[0].children
  assert.deepEqual(items.map(li => li.children[0]),['a','b','c'])
  assert.equal(items[1].children[1].tag,'p')
  assert.deepEqual(items[1].children[1].children,['补充说明'])
  const split = prose(markdown('4. a\n\nnot indented\n\n5. b\n\n6. c'))
  assert.deepEqual(split.map(b => b.tag),['ol','p','ol'])
  assert.equal(split[0].attrs.start,4)
  assert.equal(split[2].attrs.start,5)
  assert.equal(split[2].children.length,2)
})

test('indented fences, literal code and nested lists stay in their parent item', () => {
  const [list] = markdown('7. A\n\n   ~~~js\n   if (x) {\n     f()\n   }\n   ~~~\n\n8. B\n\n       literal **code**\n\n9. C\n\n   - one\n\n   - two\n\n   more\n\n10. D')
  assert.equal(list.start,7)
  assert.equal(list.children.length,4)
  const [first,second,third] = list.children
  assert.equal(first.children[1].type,'pre')
  assert.deepEqual(first.children[1].children[0].children,['if (x) {\n  f()\n}'])
  assert.deepEqual(second.children[1].children[0].children,['literal **code**'])
  assert.equal(third.children[1].type,'ul')
  assert.equal(third.children[1].children.length,2)
  assert.deepEqual(third.children[2].children,['more'])
  const [open] = markdown('- A\n\n  \x60\x60\x60\n  x')
  assert.deepEqual(open.children[0].children[1].children[0].children,['x'])
})

test('only the active incomplete mention defers its warning, without changing validation', () => {
  const people = [{tag:'dan'}]
  for (const text of ['@', 'hey ＠', '@Da', '＠DA', '@dan @da', '@所']) {
    const menu = atCursor(text, text.length)
    const result = recipients(text, people)
    assert.ok(result.error, text)
    assert.equal(editingMention(result.error, menu), true, text)
    assert.equal(editingMention(result.error, null), false, text)
    assert.deepEqual(result, recipients(text, people))
  }
  const text = '@missing @da'
  const {error} = recipients(text, people)
  assert.equal(editingMention(error, atCursor(text, text.length)), false)
})

test('mention results prefer handle prefixes, then names, preserving member order within each rank', () => {
  const items = [
    {tag:'ada', name:'Ada'}, {tag:'z', name:'DA team'}, {tag:'dan', name:'Doc'},
    {tag:'x', name:'Brenda'}, {tag:'daisy', name:'Test'}, {tag:'a', name:'Dan'},
    {tag:'other', name:'Other'}
  ]
  assert.deepEqual(rankMentions(items, 'Da').map(b => b.tag), ['dan','daisy','z','a','ada','x'])
  assert.deepEqual(rankMentions(items, ''), items)
  assert.deepEqual(rankMentions(items, 'not-found'), [])
})

test('one Bot keeps its color across chat, filtered invitations, sharing and membership changes', () => {
  const bot = (id, tag) => ({id, key:JSON.stringify(['local', id]), host:'local', tag, handle:tag, name:tag})
  const ada = bot('b1','ada'), ben = bot('b2','ben'), dan = bot('b4','dan')
  dan.avatar = {kind:'preset',preset:'fox',palette:'amber'}
  const room = {people:[ada,ben,dan], log:[{kind:'bot', id:1, tag:'dan', author:dan.key, text:'ok', at:1}]}
  const ui = {
    states:new Map(), data:{room, bots:[ben,dan], shared:[], hosts:[{id:'other',name:'Remote'}]},
    dialog:{type:'inviteMembers', query:'dan'},
    outbox:{forRoom:() => []}, ops:{attrs:() => ({}), notice:() => null}
  }
  function color(nodes) {
    for (const node of nodes) {
      if (node.attrs?.class === 'bot-avatar' && node.children.some(c => c.attrs?.['data-fig'] === 'fox')) {
        return node.attrs['data-palette']
      }
      const child = node.children && color(node.children)
      if (child) return child
    }
  }
  const initial = color([transcript(ui)])
  assert.equal(initial,'amber')
  assert.equal(color(dialogContent(ui)), initial)
  ui.dialog.type = 'sharing'
  assert.equal(color(dialogContent(ui)), initial)
  room.people.shift()
  assert.equal(color([transcript(ui)]), initial)
  ui.data.bots.pop()
  ui.data.shared.push({host:'other',id:dan.id})
  assert.equal(color(dialogContent(ui)), initial)
})

test('the narrow composer reserves space for two full lines plus padding', () => {
  const css = readFileSync('sh.kettu/ui/style.css','utf8')
  const narrow = css.split(/@media\s*\(max-width:\s*720px\)\s*\{/).slice(1)
  const rules = narrow.map(section => section.split('\n}')[0]).join('\n')
  const height = rules.match(/\.composer textarea\s*\{[^}]*min-height:\s*calc\(([\d.]+)lh\s*\+\s*([\d.]+)rem\)/)
  const padding = css.match(/\.composer textarea\s*\{[^}]*padding:\s*([\d.]+)rem/)
  assert.ok(height && padding)
  assert.ok(Number(height[1]) >= 2)
  assert.ok(Number(height[2]) >= 2 * Number(padding[1]))
})

test('visible pages poll every ten seconds and coalesce focus and visibility for two seconds', ctx => {
  ctx.mock.timers.enable({apis:['setInterval']})
  let now = 0
  ctx.mock.method(performance,'now', () => now)
  const page = Object.assign(new EventTarget(), {hidden:false})
  const window = new EventTarget()
  const checks = []
  function advance(ms) { now += ms; ctx.mock.timers.tick(ms) }
  function visibility(hidden) {
    page.hidden = hidden
    page.dispatchEvent(new Event('visibilitychange'))
  }
  const focus = () => window.dispatchEvent(new Event('focus'))
  watchRoster(page, window, () => checks.push(now))
  advance(9999)
  assert.deepEqual(checks,[])
  advance(1)
  advance(10000)
  assert.deepEqual(checks,[10000,20000])
  visibility(true)
  advance(20000)
  focus()
  assert.equal(checks.length,2)
  visibility(false)
  focus()
  advance(1999)
  focus()
  assert.deepEqual(checks,[10000,20000,40000])
  advance(1)
  focus()
  advance(8000)
  assert.deepEqual(checks,[10000,20000,40000,42000,50000])
})

test('silent roster pushes cannot acknowledge a manual refresh or scan', ctx => {
  fakePage(ctx)
  const room = {id:'home'}
  const ops = operations({data:{room},draw() {}})
  for (const type of ['open','scan']) {
    ops.run('refresh',[{type}])
    assert.equal(ops.receive({room,sync:true,warning:{code:'hosts_unavailable'}}),false)
    assert.equal(ops.attrs('refresh').disabled,true)
    assert.equal(ops.receive({room}),true)
    assert.equal(ops.attrs('refresh').disabled,false)
  }
})

test('slow frames and late acknowledgements cannot complete the next save', ctx => {
  const sent = fakePage(ctx)
  const ops = operations({data:{room:{id:'home'},receipts:true}, draw(){}})
  const box = outbox(() => {})
  let saves = 0
  const save = title => ops.run('name',[{type:'rename',title}],'saved',() => saves++)
  save('first')
  box.send('home','hello')
  ctx.mock.timers.tick(11000)
  assert.equal(ops.attrs('name').disabled,true)
  assert.equal(box.forRoom('home')[0].error,null)
  box.receive({accepted:sent[1].client,room:{log:[{client:sent[1].client}]}})
  ctx.mock.timers.tick(20000)
  assert.equal(ops.attrs('name').disabled,false)
  save('second')
  assert.notEqual(sent[0].opId,sent[2].opId)
  for (const msg of [{sync:true},{done:'rename'}, {done:'rename',opId:sent[0].opId},
    {error:{code:'switched'},opId:sent[0].opId}]) ops.receive(msg)
  assert.equal(ops.attrs('name').disabled,true)
  assert.equal(saves,0)
  ops.receive({done:'rename',opId:sent[2].opId})
  assert.equal(saves,1)
  assert.deepEqual(box.forRoom('home'),[])
})

test('a compact refresh and a receipt without a full page each finish only their own operation', ctx => {
  const sent = fakePage(ctx)
  const room = {id:'home'}
  const ops = operations({data:{room,receipts:true}, draw(){}})
  const completed = []
  ops.run('refresh',[{type:'open'}],'',() => completed.push('open'))
  ctx.mock.timers.tick(12000)
  ops.receive({room,sync:true})
  assert.equal(ops.attrs('refresh').disabled,true)
  ops.receive({room,opId:sent[0].opId,warning:{code:'page_compact'}})
  ops.run('name',[{type:'rename',title:'renamed'}],'',() => completed.push('rename'))
  ops.receive({refreshNeeded:true,opId:sent[0].opId})
  assert.equal(ops.attrs('name').disabled,true)
  ops.receive({refreshNeeded:true,opId:sent[1].opId,done:'rename'})
  assert.deepEqual(completed,['open','rename'])
})
