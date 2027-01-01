import { botAvatar } from './bot-avatar.js'
import { turnDots } from './turn-dots.js'
import { t, tagList, reason, computer, formatTurnClock } from './i18n.js'
import { atCursor, rankMentions, editingMention, recipients, elapsed, turnStates } from './text.js'
import { h, span, box, button, icon, byId, render } from './dom.js'

function roundStrip(ui) {
  const {room, round} = ui.data
  if (!round && !room.pending.length) return null
  const chips = []
  for (const [tag, status] of turnStates(round)) {
    const person = room.people.find(b => b.tag === tag)
    const current = tag === round.current?.tag
    const working = current && status === 'replying'
    const style = current ? (status === 'needs' ? 'needs' : 'working') :
      status === 'unfinishedState' ? 'failed' : ''
    chips.push(h('span', {key:tag,class:'chip ' + style},
      botAvatar(person || {name:tag},18), span('clip',tag),
      current && (working || status === 'sending') && turnDots, t(status),
      working && h('time',{id:'elapsed'},elapsed(round.current.since)),
      working && room.limits?.turnTimeoutMinutes === 0 && span('note',t('unlimited')),
      current && status === 'needs' && (round.current.sid ?
        button('goHandle','open',() => kettu.postMessage({type:'focus',room:room.id,token:round.token}),'sm primary')
        : person?.host !== 'local' && span('note',t('otherDevice')))))
  }
  const label = !round ? t('waiting',{n:room.pending.length}) :
    round.selecting ? t('picking') + '…' : t(round.route.mode)
  return h('div',{key:'round', class:'round'},
    box('chips grow',span('rowline',icon('route',14),label),chips),
    button('stop','stop',() => ui.ops.run('stop',[{type:'stop',token:round?.token}],''),
      'sm danger',{id:'stop',...ui.ops.attrs('stop')}))
}

export function audience(result, menu, room) {
  if (result.error && editingMention(result.error, menu)) return span('aud', t('mentionMember'))
  if (result.error) return h('span',{class:'aud bad',role:'alert'},reason(result.error))
  const lead = room.people.find(b => b.key === room.lead)
  // Warn before sending: an unavailable default assignee gets no fallback.
  const down = ['offline','gone'].includes(lead?.state) ? ' · ' + t(lead.state) : ''
  const value = result.mode === 'all' ? t('everyone',{n:result.tags.length}) :
    result.mode === 'mention' ? tagList(result.tags) :
    lead ? t('leadTag',{tag:lead.tag}) + down :
    room.replyMode === 'all' ? t('everyone',{n:room.people.length}) :
    room.replyMode === 'mention' ? t('only') : t('auto')
  return span('aud',t('audience'),h('b',{},value))
}

function resize(input) {
  const style = getComputedStyle(input)
  const row = parseFloat(style.lineHeight)
  const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
  input.style.height = 'auto'
  input.style.height = Math.min(input.scrollHeight, 8 * row + padding) + 'px'
}

export function composer(ui, rememberScroll = () => () => {}) {
  const drafts = new Map()
  let menu, active = 0
  const room = () => ui.data.room
  const input = () => /** @type {HTMLTextAreaElement & {composing?:boolean}} */ (byId('input'))
  const value = () => drafts.get(room().id) || ''

  let observed, width, lastRoom, lastPlaceholder
  function scheduleResize() {
    requestAnimationFrame(() => {
      if (observed?.isConnected && !observed.composing) resize(observed)
    })
  }
  // Only width changes affect wrapping. Updating height inside observer delivery
  // would otherwise trigger another resize notification in the same frame.
  const observer = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === width) return
    width = entry.contentRect.width
    scheduleResize()
  })
  ui.observeInput = () => {
    const field = input()
    if (field !== observed) {
      observer.disconnect()
      observed = field
      if (field) observer.observe(field)
    }
    if (!field) return
    if (lastRoom !== room().id || lastPlaceholder !== field.placeholder) {
      lastRoom = room().id
      lastPlaceholder = field.placeholder
      scheduleResize()
    }
  }

  function refresh() {
    const restore = rememberScroll()
    render(byId('composer'), controls())
    if (!input().composing) resize(input())
    restore()
  }

  function update() {
    const field = input()
    drafts.set(room().id, field.value)
    const match = !field.composing && atCursor(field.value,field.selectionStart)
    menu = match && {...match,room:room().id}
    active = 0
    refresh()
  }

  function insert(tag, range) {
    if (ui.info) ui.closeSide(false)
    const field = input()
    const start = range?.start ?? field.selectionStart
    const end = range?.end ?? field.selectionEnd
    const prefix = start && !/\s/.test(field.value[start-1]) ? ' ' : ''
    const text = prefix + '@' + tag + ' '
    if (field.value.length + text.length - (end - start) > field.maxLength) return
    field.focus()
    field.setRangeText(text,start,end,'end')
    update()
  }
  ui.mention = tag => insert(tag)

  function choices() {
    if (!menu || menu.room !== room().id) return []
    const list = room().people.map(b => ({
      ...b, description:computer(b) + (b.role ? ' · ' + b.role : '')
    }))
    list.push({all:true, key:'all', name:'@' + t('allTag'), tag:t('allTag'), description:t('allHint')})
    return rankMentions(list, menu.query)
  }

  function suggestions() {
    if (!menu || menu.room !== room().id) return null
    const items = choices()
    if (active >= items.length) active = 0
    return h('div',{id:'suggest',class:'menu',role:'listbox','aria-label':t('mentionMember')},
      items.length ? items.map((item,i) => h('button',{
        key:item.key, type:'button', role:'option','aria-selected':String(i === active),
        onmousedown:e => e.preventDefault(), onclick:() => insert(item.tag,menu)
      }, item.all ? span('avatar sm',icon('users')) : botAvatar(item,24),
      span('grow', span('clip',item.name + (item.all ? '' : ' @' + item.tag)),
        h('small',{class:'clip'},item.description)))) : box('note',t('noMatch')))
  }

  function hide() {
    if (!menu) return
    menu = null
    refresh()
  }

  function send() {
    const text = value().trim()
    if (!text || input().composing || !room().people.length || recipients(text,room().people).error) return
    menu = null
    drafts.delete(room().id)
    ui.outbox.send(room().id,text)
    resize(input())
    input().focus()
  }

  function keydown(e) {
    if (e.isComposing || input().composing || e.keyCode === 229) return
    if (menu && menu.room === room().id) {
      const list = choices()
      if (e.key === 'Escape') {
        e.preventDefault()
        return hide()
      }
      if (list.length && ['ArrowUp','ArrowDown'].includes(e.key)) {
        e.preventDefault()
        active = (active + (e.key === 'ArrowUp' ? -1 : 1) + list.length) % list.length
        refresh()
        byId('suggest').children[active].scrollIntoView({block:'nearest'})
        return
      }
      if (list.length && !e.shiftKey && ['Enter','Tab'].includes(e.key)) {
        e.preventDefault()
        return insert(list[active].tag,menu)
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send()
    }
  }

  function openMenu() {
    const field = input()
    const current = atCursor(field.value, field.selectionStart)
    menu = {room:room().id, start:field.selectionStart, end:field.selectionEnd, query:'', ...current}
    active = 0
    field.focus()
    refresh()
  }

  function controls() {
    const text = value()
    const result = recipients(text,room().people)
    const disabled = !room().people.length
    const lead = room().people.find(b => b.key === room().lead)
    return [
      suggestions(),
      h('div', {
        key:'write',
        class:'composer-write',
        onpointerdown:e => {
          if (e.target.closest('textarea,button')) return
          const field = input()
          if (field && !field.disabled) {
            e.preventDefault()
            field.focus()
          }
        }
      },
        h('textarea', {
          id:'input', value:text, rows:1, maxlength:1800, disabled, 'aria-label':t('message'),
          placeholder:lead ? t('leadPrompt',{tag:lead.tag}) : t(room().away ? 'awayInput' : disabled ? 'no_members' : room().replyMode === 'mention' ?
            'mentionPrompt' : room().replyMode === 'all' ? 'allPrompt' : 'placeholder'), 'aria-controls':'suggest',
          oncompositionstart:e => {
            e.target.composing = true
            hide()
          },
          oncompositionend:e => { e.target.composing = false; update() },
          oninput:update, onkeydown:keydown, onclick:hide,
          onblur:hide,
          onselectionchange:({target}) => {
            if (menu && (target.selectionStart !== menu.end || target.selectionEnd !== menu.end)) hide()
          }
        }),
        h('div',{key:'bar',class:'bar'},
          box('composer-tools',
            button('mentionMember','at',openMenu,'icon composer-icon',{id:'at',disabled})),
          box('composer-end',
            button('send','up',send,'icon primary send-btn',{id:'send',disabled:disabled || !text.trim() || !!result.error})))),
      h('div',{key:'foot',class:'composer-foot'},
        box('composer-foot-start',icon('route',14),audience(result,menu,room())),
        box('composer-foot-end',text.length > 1500 ? span('count',text.length + '/1800') : span('hint',t('keys'))))
    ]
  }

  document.addEventListener('pointerdown',e => {
    if (menu && e.target instanceof Element && !e.target.closest('#suggest,#at,#input')) hide()
  })
  setInterval(() => {
    const since = ui.data?.round?.current?.since
    if (since == null) return
    const time = byId('elapsed')
    if (time) time.firstChild.nodeValue = elapsed(since)
    const live = byId('liveElapsed')
    if (live) live.firstChild.nodeValue = formatTurnClock(since)
  },1000)
  return () => {
    if (menu && menu.room !== room().id) menu = null
    return h('footer',{class:'dock',key:'dock'},
      roundStrip(ui),ui.ops.notice('stop'),h('div',{class:'composer',id:'composer'},controls()))
  }
}
