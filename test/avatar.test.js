import { avatarStates, expression } from '../sh.kettu/ui/avatar-state.js'
import { transcript } from '../sh.kettu/ui/chat.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BOT_FIGURES } from '../sh.kettu/ui/bot-figures.js'
import '../sh.kettu/ui/micah-avatars.js'
import { MICAH_AVATAR_IDS, micahAvatarSrc, botAvatar } from '../sh.kettu/ui/bot-avatar.js'
import { chase, dotClock, turnDots } from '../sh.kettu/ui/turn-dots.js'

const css = readFileSync('sh.kettu/ui/bot-avatar.css', 'utf8')
const rabbit = {name:'Ada', avatar:{kind:'preset',preset:'rabbit',palette:'indigo'}}
function classes(tree, found = new Set()) {
  if (!tree?.attrs) return found
  for (const value of (tree.attrs.class || '').split(' ')) found.add(value)
  for (const child of tree.children) classes(child,found)
  return found
}

test('all 12 animals render the layers targeted by the animation sheet in all five states', () => {
  const animals = 'whale fox elephant penguin rabbit bear owl lion turtle snail bat lamb'.split(' ')
  assert.deepEqual(Object.keys(BOT_FIGURES).sort(), animals.sort())
  for (const preset of animals) {
    const bot = {avatar:{...rabbit.avatar,preset}}
    for (const state of ['idle','working','needs','paused','done']) {
      const tree = botAvatar(bot,32,state)
      const names = classes(tree)
      const prefix = ".kbf[data-fig='" + preset + "'][data-state='" + state + "']"
      const lines = css.split('\n').filter(line => line.startsWith(prefix))
      assert.ok(lines.length, prefix)
      for (const line of lines) {
        for (const [,name] of line.matchAll(/\.(kbf[-\w]+)/g)) assert.ok(names.has(name),line)
      }
      for (const name of names) {
        if (name.startsWith('kbf-')) assert.ok(css.includes('.' + name),preset + ' ' + name)
      }
      assert.equal(names.has('kbf-mark'),state !== 'idle')
    }
  }
  for (const [,name] of css.matchAll(/animation:\s*(kbf-[\w-]+)/g)) assert.ok(css.includes('@keyframes '+name))
  assert.match(css, /prefers-reduced-motion:\s*reduce[^}]*animation: none[^}]*transition: none/)
  assert.match(css, /data-page-hidden[^}]*animation-play-state: paused/)
})

test('palette, monogram and unavailable image fallback match the tile contract', () => {
  const palettes = Array.from(css.matchAll(/\[data-palette="(\w+)"\]/g), m => m[1])
  assert.deepEqual(palettes.sort(), 'fox slate sage indigo amber rose cyan plum'.split(' ').sort())
  const tile = botAvatar({avatar:{kind:'monogram',text:'AB',palette:'sage'}})
  assert.equal(tile.attrs['data-palette'],'sage')
  assert.deepEqual(tile.children[0].children,['AB'])
  for (const avatar of [null,undefined,{kind:'pack'},{kind:'image'}]) {
    const fallback = botAvatar({name:' dana', avatar})
    assert.equal(fallback.attrs['data-palette'],'slate')
    assert.deepEqual(fallback.children[0].children,['D'])
  }
})

test('tiles share drawings across redraws and change geometry and motion at size thresholds', () => {
  const figure = size => botAvatar(rabbit,size,'needs').children[0]
  for (const size of [18,24,26,28,30,32]) {
    assert.equal(figure(size).attrs['data-quiet'],size < 32)
    assert.equal(classes(figure(size)).has('kbf-mark--needs'), size >= 28)
  }
  assert.equal(figure(32).children[1],botAvatar(rabbit).children[0].children[1])
  assert.notEqual(figure(24).children[1],figure(26).children[1])
  assert.ok(botAvatar({...rabbit,state:'offline'}).children[0].attrs['data-quiet'])
})

test('chase matches Kettu 0.1.108 sampleDotOpacities snapshots in row-major order', () => {
  assert.deepEqual(chase(0), [1,.22,.22,.76,null,.22,.51,.27,.22])
  assert.deepEqual(chase(60), [.88,.22,.22,.63,null,.22,.39,.22,.22])
  assert.deepEqual(chase(240), [.51,.76,1,.27,null,.22,.22,.22,.22])
  assert.deepEqual(chase(775), [.22,.22,.22,.22,null,.22,.89,.64,.4])
  assert.deepEqual(chase(960),chase(0))
})

test('only the current Bot acts, and availability takes precedence', () => {
  const bot = {tag:'ada'}
  for (const [state,expected] of Object.entries({
    sending:'working', working:'working', needs:'needs', queued:'idle', host:'idle'
  })) {
    const current = {tag:'ada',state}
    assert.equal(expression(bot,current),expected)
    assert.equal(expression({...bot,state:'offline'},current),'idle')
    assert.equal(expression({...bot,state:'gone'},current),'paused')
    assert.equal(expression({tag:'ben'},current),'idle')
  }
})

test('done lasts 1.8s without resetting on refresh and can be interrupted by another turn', ctx => {
  ctx.mock.timers.enable({apis:['setTimeout']})
  let draws = 0
  const {states,update} = avatarStates(() => draws++)
  const room = {id:'home',seq:0,log:[],people:[{tag:'ada'}]}
  const round = {current:{tag:'ada',state:'working'},failed:[]}
  update({room,round})
  update({room})
  assert.equal(states.get('ada'),'done')
  ctx.mock.timers.tick(1100)
  update({room})
  ctx.mock.timers.tick(699)
  assert.equal(states.get('ada'),'done')
  ctx.mock.timers.tick(1)
  assert.equal(states.get('ada'),'idle')
  assert.equal(draws,1)
  update({room,round})
  update({room})
  update({room,round})
  ctx.mock.timers.tick(2000)
  assert.equal(states.get('ada'),'working')
  assert.equal(draws,1)
})

test('stops, failures, host waits and switching groups never trigger done', () => {
  const room = {id:'home',seq:3,log:[],people:[{tag:'ada'}]}
  const round = {current:{tag:'ada',state:'working'},failed:[]}
  const event = e => ({room:{...room,seq:4,log:[{id:4,kind:'system',e,a:{tag:'ada'}}]}})
  for (const next of [event('unfinished'), event('stopped'), event('members_changed'), event('help_disabled'),
    {room,done:'stop'}, {room,round:{failed:['ada']}}, {room:{...room,id:'other'}},
    ...['host','queued'].map(state => ({room,round:{...round,current:{tag:'ada',state}}}))]) {
    const {states,update} = avatarStates(() => {})
    update({room,round})
    update(next)
    assert.equal(states.get('ada'),'idle',JSON.stringify(next))
  }
})

test('only the latest message from the active Bot shares the live avatar state', () => {
  const people = ['ada','ben'].map(tag => ({...rabbit,tag,key:tag,host:'local'}))
  const log = ['ada','ada','ben'].map((tag,id) => ({kind:'bot',tag,author:tag,id,text:'ok',at:1}))
  const tree = transcript({data:{room:{people,log}}, states:new Map([['ada','working']]),
    outbox:{forRoom:() => []}})
  const column = tree.children[0].children.find(c => c.attrs.class === 'ks-thread__column')
  const messages = column.children.filter(c => c.tag === 'article')
  assert.deepEqual(messages.map(m => m.children[0].children[0].attrs['data-state']),['idle','working','idle'])
})

test('chase freezes at the first frame for reduced motion and stops when hidden', ctx => {
  ctx.mock.timers.enable({apis:['setInterval']})
  const media = Object.assign(new EventTarget(), {matches:true})
  globalThis.matchMedia = () => media
  globalThis.document = Object.assign(new EventTarget(), {hidden:false})
  ctx.after(() => {
    delete globalThis.document
    delete globalThis.matchMedia
  })
  let time = 0
  ctx.mock.method(performance, 'now', () => time)
  const grid = {children:Array.from({length:9}, () => ({style:{}}))}
  const values = () => grid.children.map(cell => cell.style.opacity)
  const advance = ms => { time += ms; ctx.mock.timers.tick(ms) }
  const show = dotClock()
  show(grid,true)
  const initial = values()
  assert.equal(initial[0],'0.999')
  advance(480)
  assert.deepEqual(values(),initial)
  media.matches = false
  media.dispatchEvent(new Event('change'))
  advance(120)
  const frame = values()
  assert.equal(frame[1],'0.999')
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  advance(480)
  assert.deepEqual(values(),frame)
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  advance(120)
  assert.equal(values()[2],'0.999')
  show(grid,false)
  advance(120)
  assert.equal(values()[2],'0.999')
})

test('a live dot grid keeps its own identity when an unread count replaces it', () => {
  // The renderer otherwise reuses a span by position while its dot clock is still active.
  assert.equal(typeof turnDots.attrs.key,'string')
  assert.equal(turnDots.children.length,9)
})

test('photo tiles do not show initials through transparent pixels and fall back on decode failure',() => {
  const src = 'data:image/webp;base64,UklGRk4AAABXRUJQVlA4IEIAAAAQBACdASpAAEAAPm02mEkkIyKhIggAgA2JaQB2APwAACTYCvELjALiAAD+7kMf//iGej1Ml3//zBK/IN1yAAAAAAA='
  const tile = botAvatar({name:'Ada',avatar:{kind:'photo',src}},32,'working')
  const image = tile.children.find(node=>node.tag==='img')
  const fallback = tile.children.find(node=>node.attrs.class==='bot-letter')
  assert.equal(image.attrs.src,src)
  assert.equal(fallback.attrs.hidden,true)
  assert.ok(classes(tile).has('kbf-mark--run'))
  const letter = {hidden:true}
  const element = {previousElementSibling:letter}
  image.attrs.onerror({currentTarget:element})
  assert.ok(element.hidden)
  assert.equal(letter.hidden,false)
})

test('micah pack avatars render all 12 characters across all five states and reject unknown ids', () => {
  assert.equal(MICAH_AVATAR_IDS.length, 12)
  for (const id of MICAH_AVATAR_IDS) {
    const seen = new Set()
    for (const state of ['idle','working','needs','paused','done']) {
      const src = micahAvatarSrc(id, state)
      assert.match(src, /^data:image\/svg\+xml;base64,/)
      seen.add(src)
      const tile = botAvatar({name:'Ada',avatar:{kind:'pack',pack:'micah',avatar:id}},32,state)
      const image = tile.children.find(node => node.tag === 'img')
      const fallback = tile.children.find(node => node.attrs.class === 'bot-letter')
      assert.equal(image.attrs.src, src)
      assert.equal(fallback.attrs.hidden, true)
      assert.equal(classes(tile).has('kbf-mark'), state !== 'idle')
    }
    assert.ok(seen.size >= 4, 'distinct state expressions for ' + id)
  }
  const bad = botAvatar({name:'Ada',avatar:{kind:'pack',pack:'micah',avatar:'__proto__'}},32,'idle')
  assert.equal(bad.children.find(node => node.tag === 'img'), undefined)
  assert.deepEqual(bad.children[0].children, ['A'])
})
