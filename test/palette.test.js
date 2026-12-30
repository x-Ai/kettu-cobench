import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { avatarPalette, applyAvatarPalette, parseRGB } from '../sh.kettu/ui/avatar-palette.js'

const papers = {
  fox:'#fa5615', slate:'#5d6e84', sage:'#2e9e64', indigo:'#4f5be6',
  amber:'#f2a516', rose:'#e8457a', cyan:'#169cb8', plum:'#9455d0', dots:'#f2581b'
}
const custom = {
  '--attention-dot':'#D97757', '--text-tertiary':'#6A6264', '--link':'#184F95',
  '--focus':'#2A78D6', '--primary-from':'rgba(201, 100, 66, 0.14)', '--success':'#2B784B',
  '--warning':'#946200', '--danger':'#B3261E', '--attention':'#B44E2E',
  '--merged':'#7454B5', '--agent-teal':'#1F7A8C'
}

test('the original nine CSS colors survive both default appearances and equivalent RGB spellings', () => {
  const css = readFileSync('sh.kettu/ui/bot-avatar.css','utf8')
  const original = Object.fromEntries([...css.matchAll(/var\(--room-avatar-(\w+), (#[\da-f]+)\)/g)]
    .map(([,key,color]) => [key,color]))
  assert.deepEqual(original,papers)
  for (const [mode,values] of Object.entries({
    light:['#FA5615','#686868','#10161e','#0060e2','rgba(0,96,226,.09)','#2e7550',
      '#936600','#ac3b2d','#c2410c','#6f4c8e','#2f8f83'],
    dark:['rgb(250 110 40)','#98989b','#e8ecf1','#5b9aff','rgb(91 154 255 / 16%)',
      '#6fbf8f','#d9b463','#ea8a7d','#fb8a55','#b798d4','#45a99a']
  })) {
    const tokens = Object.fromEntries(Object.keys(custom).map((name,i) => [name,values[i]]))
    const palette = avatarPalette({mode,tokens})
    for (const key of Object.keys(papers)) assert.equal(palette[key],null,mode + ' ' + key)
  }
})

test('user palette follows public tokens, averages blue accents and strips button alpha', () => {
  assert.deepEqual(avatarPalette({mode:'light',tokens:custom}), {
    fox:'#d97757', slate:'#6a6264', cyan:'#1f7a8c', indigo:'#2164b6', dots:'#c96442',
    sage:'#2b784b', amber:'#946200', rose:'#b3261e', plum:'#7454b5'
  })
})

test('private tokens win, neutral buttons fall back by mode and orange never tints indigo', () => {
  const tokens = {...custom, '--bot-avatar-indigo-paper':'#123456','--thread-fox':'#def','--send':'#abc'}
  const get = (mode='light') => avatarPalette({mode,tokens})
  assert.equal(get().indigo,'#123456')
  assert.equal(get().dots,'#def')
  delete tokens['--thread-fox']
  assert.equal(get().dots,'#abc')
  delete tokens['--send']
  delete tokens['--bot-avatar-indigo-paper']
  tokens['--focus'] = '#f80'
  tokens['--primary-from'] = 'hsl(22 2% 50%)'
  assert.equal(get().indigo,'#184f95')
  assert.equal(get().dots,'#b44e2e')
  assert.equal(get('dark').dots,'#ff8800')
  tokens['--link'] = '#777'
  assert.equal(get().indigo,null)
})

test('CSS colors convert to sRGB and malformed tokens are ignored', () => {
  for (const [expected,values] of [
    [[255,0,0],['#f00','#f00c','#ff0000FF','RGB(100% 0% 0% / 12%)','rgba(255,0,0,0.5)',
      'hsl(360deg, 100%, 50%)','oklch(62.7955% .257683 29.2339 / 1)','oklab(.627955 .224863 .125846)']],
    [[0,255,255],['hsl(.5turn 100% 50% / .4)','hsla(200grad, 100%, 50%, 1)','#0ff']],
    [[119,119,119],['oklab(56.926% 0 0)','oklch(.56926 0 0)']],
    [[0,0,0],['transparent','#000']]
  ]) for (const value of values) assert.deepEqual(parseRGB(value),expected,value)
  for (const value of [null, {}, 1, 'url(a)', '#abcdz', '#abcdef0','rgb(10 20)','rgb(1 2 3 /)',
    'hsl(# 2% 10%)', 'rgb(3,4,5,6,7)','oklab(0.5 x 0)','oklch(1 1 3bad)','rgb(0 0 1);bad']) {
    assert.equal(parseRGB(value),null)
    assert.equal(avatarPalette({tokens:{'--danger':value}}).rose,null)
  }
})

test('equal theme results do not touch the root style, returning to defaults removes overrides', () => {
  const values = new Map()
  let writes = 0
  const style = {
    getPropertyValue:key => values.get(key) || '',
    setProperty(key,value) { writes++; values.set(key,value) },
    removeProperty(key) { writes++; values.delete(key) }
  }
  applyAvatarPalette({tokens:custom},style)
  assert.equal(writes,9)
  applyAvatarPalette({tokens:{...custom,'--link':'rgb(24 79 149)'}},style)
  assert.equal(writes,9)
  applyAvatarPalette({mode:'dark',tokens:{}},style)
  assert.equal(writes,18)
  assert.equal(values.size,0)
})
