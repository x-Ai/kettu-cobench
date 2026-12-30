/* Ported from Kettu v0.1.108 (KettuAI/Kettu)
 * Copyright (C) 2026 Amigoer
 * SPDX-License-Identifier: AGPL-3.0-only
 * Modified 2026-12-26 for the CoBench custom view.
 */
// bot-figure.tsx and bot-avatar.tsx adapted to the keyed page renderer.
import { h, span } from './vdom.js'
import { BOT_FIGURES } from './bot-figures.js'
import { turnDots } from './turn-dots.js'

export const MICAH_AVATAR_IDS = [
  'maya','leo','chloe','sam','zoe','kai','nina','max','aria','omar','luna','finn'
]

export function micahAvatarSrc(id, state = 'idle') {
  const pack = globalThis.__COBENCH_MICAH_AVATARS
  if (!pack || !id || !Object.hasOwn(pack, id)) return null
  const entry = pack[id]
  return entry[state] || entry.idle || null
}

function frameOf(figure, small) {
  const fit = small ? Math.min(1.06, figure.fit + 0.12) : figure.fit
  const [tx, ty] = small ? [50, 51] : figure.at
  const width = 100 / fit
  const pct = n => +n.toFixed(3)
  return {
    box: [50 - tx * width / 100, 50 - ty * width / 100, width, width].map(pct).join(' '),
    at: (x,y) => pct(tx + (x - 50) * fit) + '% ' + pct(ty + (y - 50) * fit) + '%',
    len: n => pct(n * fit)
  }
}

function shape(node) {
  if (node.k === 'poly') return h('polygon', {class:'kbf-t-' + node.tone, points:node.pts})
  if (node.k === 'line') return h('path', {class:'kbf-s-' + node.kind, d:node.d})
  return h('circle', {class:'kbf-drop', cx:node.cx, cy:node.cy, r:node.r})
}

function eye([x,y], r, frame) {
  const half = r * 1.7
  const size = frame.len(half * 2)
  const [left, top] = frame.at(x,y).split(' ')
  const viewBox = [-half,-half,half * 2,half * 2].join(' ')
  const style = [
    'left:calc(' + left + ' - ' + size/2 + '%)',
    'top:calc(' + top + ' - ' + size/2 + '%)',
    'width:' + size + '%', 'height:' + size + '%'
  ].join(';')
  function lid(y, bend) {
    const d = ['M', -r, y*r, 'Q', 0, bend*r, r, y*r].join(' ')
    return h('svg', {viewBox}, h('path', {d, 'stroke-width':(r*0.62).toFixed(2)}))
  }
  return h('span', {class:'kbf__eye', style},
    span('kbf__dot', h('svg', {viewBox}, h('circle', {r}))),
    span('kbf__closed', lid(-0.1, 0.95)),
    span('kbf__happy', lid(0.55, -0.95)))
}

// Adjacent facets share an SVG. Only the HTML layers around moving parts transform.
function layers(nodes, frame) {
  const out = []
  let facets = []
  function flush() {
    if (facets.length) out.push(h('svg', {viewBox:frame.box}, facets))
    facets = []
  }
  for (const node of nodes) {
    if (node.k === 'part') {
      flush()
      const style = 'transform-origin:' + frame.at(...node.o)
      out.push(h('span', {class:'kbf__p kbf-' + node.name, style},
        h('span', {class:'kbf__a', style}, layers(node.kids,frame))))
    } else if (node.k === 'eyes') {
      flush()
      out.push(span('kbf__look', node.at.map(at => eye(at,node.r,frame))))
    } else facets.push(shape(node))
  }
  flush()
  return out
}

// Shared immutable trees let render skip every facet on a routine page update.
const drawings = new Map()
function drawing(preset, small) {
  const key = preset + '/' + small
  if (!drawings.has(key)) {
    const figure = BOT_FIGURES[preset]
    const frame = frameOf(figure,small)
    const origin = point => 'transform-origin:' + frame.at(...point)
    drawings.set(key, h('span', {class:'kbf__pose',style:origin(figure.pose)},
      h('span', {class:'kbf__loop',style:origin(figure.loop || [50,50])}, layers(figure.nodes,frame))))
  }
  return drawings.get(key)
}

function mark(state) {
  const sign = (d, extra) => h('svg', {viewBox:'-10 -10 20 20'},
    h('circle', {r:9}), h('path', {d}), extra)
  if (state === 'working') return span('kbf-mark kbf-mark--run', turnDots)
  if (state === 'needs') return span('kbf-mark kbf-mark--needs',
    span('kbf-mark__ping', sign('M0 -4.4 V1.1', h('circle', {class:'kbf-mark__point',cy:4.4,r:1.35}))))
  if (state === 'done') return span('kbf-mark kbf-mark--done', sign('M-4 0.4 L-1.2 3.2 L4.2 -2.6'))
  if (state === 'paused') return span('kbf-mark kbf-mark--z', span('','z'), span('','z'))
}

export function botAvatar(bot, size = 32, state = 'idle') {
  const avatar = bot.avatar
  const preset = avatar?.kind === 'preset' && Object.hasOwn(BOT_FIGURES,avatar.preset) && avatar.preset
  const letters = avatar?.kind === 'monogram' && avatar.text.trim()
  const packSrc = avatar?.kind === 'pack' && avatar.pack === 'micah' ? micahAvatarSrc(avatar.avatar, state) : null
  const photo = avatar?.kind === 'photo' && /^data:image\/(?:webp|jpeg);base64,/.test(avatar.src)
  const imageSrc = packSrc || (photo ? avatar.src : null)
  const palette = preset || letters ? avatar.palette : 'slate'
  const offline = bot.state === 'offline'
  const marks = size >= 28
  const quiet = size < 32 || offline
  const attrs = {
    class:'bot-avatar', 'aria-hidden':'true', 'data-palette':palette,
    'data-paused':state === 'paused', 'data-offline':offline,
    style:'--tile:' + size + 'px;--letter:' + Math.round(size * (letters && [...letters].length > 1 ? 0.35 : 0.44)) / 13 + 'rem'
  }
  const initial = Array.from(bot.name?.trim() || 'B')[0].toUpperCase()
  return h('span', attrs,
    !preset && h('span',{class:'bot-letter',hidden:!!imageSrc},letters || initial),
    imageSrc && h('img',{key:imageSrc,src:imageSrc,alt:'',class:'avatar-photo',
      onload:e => {
        const letter = e.currentTarget.previousElementSibling
        if (letter) letter.hidden = true
      },
      onerror:e => {
        e.currentTarget.hidden = true
        const letter = e.currentTarget.previousElementSibling
        if (letter) letter.hidden = false
      }}),
    (preset || (marks && state !== 'idle')) && h('span', {
      key:'figure', class:'kbf', 'data-fig':preset, 'data-state':state,
      'data-quiet':quiet, 'data-marks':marks
    }, preset && span('kbf__glow'), preset && drawing(preset,size <= 24), marks && mark(state)))
}
