import test from 'node:test'
import assert from 'node:assert/strict'
import { world } from '../testing/world.js'
import { artifactReference, pathReference, composerItems } from '../sh.kettu/ui/composer-items.js'
import { modeOptions } from '../sh.kettu/ui/composer-menu.js'
import { recipients } from '../sh.kettu/ui/text.js'

const project = {projectKey:'repo',projectName:'Checkout',projectPath:'/checkout'}
const artifact = {id:'art_01JYE000000000000000000000',title:'Review [@all]',type:'web'}

test('composer choices match saved group settings, including the previous rule behind a lead',async () => {
  const w = world()
  const {room} = await w.invite()
  const selected = (room,execution = false) => modeOptions(room,execution).filter(row => row.checked).map(row => row.id)
  assert.deepEqual(selected({people:[]},true),['discuss'])
  assert.equal(modeOptions({people:[]},false).find(row => row.id === 'lead').disabled,true)
  for (const executionMode of ['work','discuss']) {
    const state = await w.ui('room_execution',{executionMode})
    assert.deepEqual(selected(state.room,true),[executionMode])
  }
  for (const mode of ['all','mention','auto']) {
    const state = await w.ui('mode',{mode})
    assert.deepEqual(selected(state.room),[mode])
    assert.equal(state.room.lead,null)
    const lead = await w.ui('mode',{mode:'lead',key:room.people[0].key})
    assert.deepEqual(selected(lead.room),['lead'])
    assert.equal(lead.room.replyMode,mode)
  }
})

test('file picker lists names only from the bound project, only to the requesting frame',async () => {
  const w = world({workspace:{projects:[project]}, files:{projects:{repo:{
    'src/checkout.ts':'private content', 'photo.png':'image bytes'
  }, other:{'outside.txt':'not part of the group'}}}})
  await w.ui('open')
  const list = async fields => (await w.ui('composer_items',{request:1,source:'paths',...fields},'owner')).composerItems
  assert.equal((await list({project:'other'})).error,'missing_project')
  await w.ui('room_workspace',{projectKey:'repo',workspace:''})
  assert.deepEqual((await list({project:'other'})).items,[{path:'photo.png',kind:'file'},{path:'src',kind:'folder'}])
  assert.equal(w.plugin.posted.at(-1).frame,'owner')
  assert.deepEqual((await list({path:'src'})).items,[{path:'src/checkout.ts',kind:'file'}])
  for (const path of ['../other','src/../outside','/outside','C:\\outside']) {
    assert.equal((await list({path})).error,'invalid_workspace')
  }
  assert.equal((await list({room:'different'})).error,'switched')
  assert.equal(w.state.handoffs.length,0)
})

test('artifact and command lookups expose references without dispatching anything',async () => {
  const w = world({workspace:{commands:[{name:'review',plugin:'Tools',source:'plugin'}],
    artifacts:[{...artifact,projectName:'Checkout',sessionId:'not sent'}]}})
  await w.ui('open')
  const {composerItems:artifacts} = await w.ui('composer_items',{source:'artifacts',request:3})
  assert.deepEqual(artifacts.items,[{...artifact,project:'Checkout'}])
  const {composerItems:commands} = await w.ui('composer_items',{source:'commands',request:4})
  assert.deepEqual(commands.items,[{name:'review',plugin:'Tools'}])
  assert.equal(w.state.handoffs.length,0)
})

test('references cannot change who receives a message, including when dispatched to the host',async () => {
  const w = world()
  const {room} = await w.invite()
  const ref = artifactReference(artifact)
  assert.ok(ref.includes('kettu://artifact/' + artifact.id))
  assert.equal(pathReference('src',true),'`src/`')
  const text = `@ada ${ref} ${pathReference('src/@ben/＠所有人.png')}`
  assert.deepEqual(recipients(text,room.people),{mode:'mention',tags:['ada']})
  await w.send(text)
  assert.equal(w.room().log.find(m => m.kind === 'owner').text,text)
  assert.deepEqual(w.room().active.route.tags,['ada'])
})

test('a stale lookup never overwrites the active command menu or a different room',ctx => {
  const requests = []
  const ui = {data:{room:{id:'a'}}}
  globalThis.kettu = {postMessage:m => requests.push(m)}
  ctx.after(() => { delete globalThis.kettu })
  const sources = composerItems(ui,()=>{},()=>{})
  sources.slash()
  sources.slash()
  sources.receive({...requests[0],items:[{name:'stale'}]})
  assert.equal(sources.commands.loading,true)
  sources.receive({...requests[1],items:[{name:'ready'}]})
  assert.deepEqual(sources.commands.items,[{name:'ready'}])
  sources.slash()
  ui.data.room.id = 'b'
  sources.receive({...requests[2],items:[{name:'old room'}]})
  assert.equal(sources.commands,null)
})
