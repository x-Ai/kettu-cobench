import test from 'node:test'
import assert from 'node:assert/strict'
import { pair, world, restart } from '../testing/world.js'

const fox = {kind:'preset',preset:'fox',palette:'amber'}
const letters = {kind:'monogram',text:'林🌿',palette:'sage'}
const photo = {kind:'photo',src:'data:image/webp;base64,UklGRk4AAABXRUJQVlA4IEIAAAAQBACdASpAAEAAPm02mEkkIyKhIggAgA2JaQB2APwAACTYCvELjALiAAD+7kMf//iGej1Ml3//zBK/IN1yAAAAAAA='}
const group = avatar => ({target:'group',avatar})
const member = (key,avatar) => ({target:'member',key,avatar})

test('group avatars are readable in the room and rail after renaming, restart and reset',async () => {
  let w = world()
  await w.ui('open')
  for (const avatar of [fox,letters,photo]) {
    assert.equal((await w.ui('avatar',group(avatar))).done,'avatar')
    await w.ui('rename',{title:'East'})
    w = restart(w)
    const data = await w.ui('open')
    assert.deepEqual(data.room.avatar,avatar)
    assert.deepEqual(data.groups[0].avatar,avatar)
  }
  const next = await w.ui('create',{title:'West'})
  assert.equal(next.room.avatar,null)
  assert.deepEqual(next.groups[1].avatar,photo)
  await w.ui('pick',{id:'home'})
  await w.ui('avatar',group(null))
  const reset = await restart(w).ui('open')
  assert.equal(reset.room.avatar,null)
  assert.equal(reset.groups[1].avatar,null)
  assert.ok(!JSON.stringify(w.room()).includes(photo.src))
})

test('member avatar follows the roster until overridden in just one group and resets to the newest Bot avatar',async () => {
  let w = world()
  await w.ui('open')
  w.state.bots[0].avatar = fox
  const [ada] = (await w.invite(1)).room.people
  assert.deepEqual(ada.avatar,fox)
  assert.equal((await w.ui('avatar',member(ada.key,photo))).done,'avatar')
  w.state.bots[0].avatar = letters
  const synced = await w.ui('sync')
  assert.deepEqual(synced.room.people[0].avatar,photo)
  assert.deepEqual(synced.bots[0].avatar,letters)
  assert.equal(synced.room.people[0].customized,true)
  assert.equal(JSON.stringify(synced).split(photo.src).length,2)
  const other = await w.ui('create',{title:'Elsewhere',keys:[ada.key]})
  assert.deepEqual(other.room.people[0].avatar,letters)
  w = restart(w)
  await w.ui('open')
  assert.deepEqual((await w.ui('pick',{id:'home'})).room.people[0].avatar,photo)
  await w.ui('clear',{confirmed:true})
  assert.deepEqual(w.last().room.people[0].avatar,photo)
  const reset = await w.ui('avatar',member(ada.key,null))
  assert.deepEqual(reset.room.people[0].avatar,letters)
  assert.ok(!reset.room.people[0].customized)
  await w.ui('avatar',member(ada.key,fox))
  await w.ui('remove',{key:ada.key})
  await w.ui('invite',{key:ada.key})
  assert.deepEqual(w.last().room.people[0].avatar,letters)
})

test('local photo edits stay out of shared cards, handoffs, remote jobs and directory updates',async () => {
  const {A,B,join,settle} = pair()
  B.state.bots[0].avatar = fox
  const rex = await join()
  await A.invite(1)
  await A.ui('avatar',group(photo))
  await A.ui('avatar',member(rex.key,photo))
  await B.invite(1)
  await B.ui('avatar',member(B.last().room.people[0].key,photo))
  B.state.bots[0].avatar = letters
  await A.ui('scan')
  await settle()
  assert.deepEqual(A.last().room.people[0].avatar,photo)
  assert.deepEqual(A.last().bots.find(b=>b.key===rex.key).avatar,letters)
  await A.send('@rex hello')
  await settle()
  assert.equal(B.state.handoffs.length,1)
  assert.deepEqual(A.last().room.people[0].avatar,photo)
  assert.ok(!JSON.stringify([A.plugin.remoteSent,B.plugin.remoteSent,B.state.handoffs]).includes(photo.src))
  assert.deepEqual((await A.ui('avatar',member(rex.key,null))).room.people[0].avatar,letters)
})

test('avatar writes validate room, member identity and data, and never accept arbitrary image URLs or paths',async () => {
  const w = world()
  const [ada] = (await w.invite(1)).room.people
  await w.ui('avatar',member(ada.key,letters))
  const saved = JSON.stringify(w.room())
  for (const fields of [group({kind:'image',file:'local.png'}),group({...fox,palette:'bad'}),
    group({...letters,text:'abc'}),group({...letters,text:'\uD800'}),group(undefined),
    group({...photo,src:'https://example.org/a.jpg'}),group({...photo,src:'data:image/svg+xml;base64,AAAA'}),
    group({...photo,src:'data:image/webp;base64,invalid'}),group({...photo,src:photo.src+'a'.repeat(6001)}),
    {target:'group',key:ada.key,avatar:fox},{target:'other',avatar:null}]) {
    assert.equal((await w.ui('avatar',fields)).error?.code,'invalid_avatar')
  }
  assert.equal((await w.ui('avatar',member('missing',fox))).error.code,'missing_member')
  assert.equal((await w.ui('avatar',{...group(fox),room:'old'})).error.code,'switched')
  assert.equal(JSON.stringify(w.room()),saved)
  await w.ui('avatar',member(ada.key,{...photo,file:'private.png'}))
  assert.deepEqual(w.last().room.people[0].avatar,photo)
  assert.ok(!JSON.stringify(w.room()).includes('private.png'))
})
