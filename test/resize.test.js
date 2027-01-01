import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clampGripOffset, dragThreadWidth, stepThreadWidth, fixedHeight, draggedHeight, composerBoxHeightValue
} from '../sh.kettu/ui/kettu-sizing.js'
import { world } from '../testing/world.js'
import { rememberScroll, transcript } from '../sh.kettu/ui/chat.js'

test('Kettu edges mirror each other and clamp to the available column', () => {
  assert.equal(dragThreadWidth(728, 1216, 'left', -40), 808)
  assert.equal(dragThreadWidth(728, 1216, 'right', 40), 808)
  assert.equal(dragThreadWidth(728, 1216, 'right', -400), 480)
  assert.equal(dragThreadWidth(728, 820, 'left', -100), 820)
  assert.equal(dragThreadWidth(480, 390, 'right', -20), 390)
  assert.equal(stepThreadWidth(728, 1216, 'right', 'ArrowLeft'), 680)
  assert.equal(stepThreadWidth(728, 1216, 'left', 'ArrowLeft', true), 920)
  assert.equal(stepThreadWidth(920, 1216, 'right', 'Home'), null)
  assert.equal(stepThreadWidth(920, 1216, 'right', 'ArrowUp'), undefined)
  assert.equal(clampGripOffset(0, 60, 400), -164)
  assert.equal(clampGripOffset(270, 60, 400), 10)
  assert.equal(clampGripOffset(500, 60, 400), 164)
})

test('composer distinguishes a press, a fixed height and returning to automatic growth', () => {
  const start = {height:96, least:46, most:400}
  assert.equal(draggedHeight(start, 2), undefined)
  assert.equal(draggedHeight(start, -2), undefined)
  assert.equal(draggedHeight(start, 3), 99)
  assert.equal(fixedHeight(46, start), null)
  assert.equal(draggedHeight(start, -50), null)
  assert.equal(draggedHeight(start, 520), 400)
  assert.equal(composerBoxHeightValue(400), 'min(400px, 50svh)')
})

test('sizes survive opening a new view without rewriting a group or sending a snapshot per drag', async () => {
  const {ui, plugin} = world()
  await ui('open')
  const before = plugin.posted.length
  const layout = {width:840, height:156}
  await ui('resize', {...layout, other:'discard'})
  await ui('resize', {width:479, height:null})
  await ui('resize', {width:840, height:-1})
  await ui('resize', {width:'840px', height:100})
  assert.equal(plugin.posted.length, before)
  assert.deepEqual(Object.fromEntries(plugin.storage), {'room-layout':layout})
  const restart = world({storage:Object.fromEntries(plugin.storage)})
  assert.deepEqual((await restart.ui('open')).layout, layout)
  await restart.ui('resize', {width:null, height:156})
  assert.deepEqual((await restart.ui('open')).layout, {width:null, height:156})
  await restart.ui('resize', {width:null, height:null})
  assert.equal((await restart.ui('open')).layout, undefined)
  assert.equal(restart.plugin.storage.size, 0)
})

test('reflow keeps the log pinned during dragging but respects a reader who scrolled up', ctx => {
  let observer, top = 0
  const elements = {newMessages:{hidden:true}}
  globalThis.document = {getElementById:id => elements[id]}
  globalThis.ResizeObserver = class {
    constructor(fn) { observer = fn }
    observe() {}
    disconnect() {}
  }
  ctx.after(() => {
    delete globalThis.document
    delete globalThis.ResizeObserver
  })
  const room = {id:'a', people:[], pending:[], log:[{id:1, kind:'owner', text:'hello', at:1}]}
  const stream = transcript({data:{room}, outbox:{forRoom:() => []}})
  const scroll = stream.children[0].attrs.onscroll
  const restore = rememberScroll()
  const log = elements.log = {
    firstElementChild:{}, clientHeight:400, scrollHeight:800,
    get scrollTop() { return top },
    set scrollTop(y) { top = Math.min(y, this.scrollHeight - this.clientHeight) }
  }
  restore()
  assert.equal(top, 400)
  log.scrollHeight += 92
  scroll({currentTarget:log})
  observer()
  assert.equal(top, 492)
  log.scrollTop = 100
  scroll({currentTarget:log})
  log.clientHeight -= 120
  observer()
  assert.equal(top, 100)
})
