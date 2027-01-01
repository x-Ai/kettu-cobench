import { botAvatar } from './bot-avatar.js'
import { turnDots } from './turn-dots.js'
import { t, reason, computer, formatTurnClock } from './i18n.js'
import { composerMenus } from './composer-menu.js'
import { composerItems } from './composer-items.js'
import { atCursor, rankMentions, editingMention, recipients, elapsed, turnStates } from './text.js'
import { h, span, box, button, icon, byId, render } from './dom.js'
import { autoSizeInput } from './resize.js'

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

export function recipientWarning(result, menu, room) {
  if (result.error) {
    if (editingMention(result.error,menu)) return null
    return h('span',{class:'aud bad',role:'alert'},reason(result.error))
  }
  if (result.mode !== 'auto') return null
  const lead = room.people.find(b => b.key === room.lead)
  if (!['offline','gone'].includes(lead?.state)) return null
  return h('span',{class:'aud bad',role:'status'},t('leadTag',{tag:lead.tag}) + ' · ' + t(lead.state))
}

export function composer(ui, rememberScroll = () => () => {}) {
  const drafts = new Map()
  const menus = composerMenus(ui,refresh,add)
  const sources = ui.items = composerItems(ui, replace, refresh)
  let menu, active = 0
  const room = () => ui.data.room
  const input = () => /** @type {HTMLTextAreaElement & {composing?:boolean}} */ (byId('input'))
  const value = () => drafts.get(room().id) || ''

  let observed, width, lastRoom, lastPlaceholder
  function scheduleResize() {
    requestAnimationFrame(() => {
      if (observed?.isConnected) autoSizeInput(observed)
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
    if (!byId('composer')) return
    const restore = rememberScroll()
    render(byId('composer'), controls())
    autoSizeInput(input())
    restore()
  }

  function update() {
    const field = input()
    drafts.set(room().id, field.value)
    const end = field.selectionStart
    const match = !field.composing && atCursor(field.value,end)
    const slash = !field.composing && !room().host && field.value.slice(0,end).match(/(?:^|\s)\/([\w-]*)$/)
    const load = slash && !menu?.slash
    menu = slash ? {slash:true, start:end - slash[1].length - 1,end,query:slash[1].toLowerCase(),room:room().id} :
      match && {...match,room:room().id}
    if (load) sources.slash()
    active = 0
    refresh()
  }

  function replace(text, range) {
    const field = input()
    const start = range?.start ?? field.selectionStart
    const end = range?.end ?? field.selectionEnd
    if (field.value.length + text.length - (end - start) > field.maxLength) {
      ui.error = {code:'referenceTooLong'}
      return ui.draw()
    }
    field.focus()
    field.setRangeText(text,start,end,'end')
    update()
  }
  function insert(word,range) {
    if (ui.info) ui.closeSide(false)
    const field = input()
    const start = range?.start ?? field.selectionStart
    const prefix = start && !/\s/.test(field.value[start-1]) ? ' ' : ''
    replace(prefix + word,range)
  }
  ui.mention = tag => insert('@' + tag + ' ')
  function add(type) {
    const field = input()
    if (type === 'slashCommands') return insert('/')
    sources.open(type,{start:field.selectionStart,end:field.selectionEnd})
  }
  function choose(item) {
    if (item.file) return sources.open('mentionFile',menu)
    insert((item.command ? item.name : '@' + item.tag) + ' ',menu)
  }

  function choices() {
    if (!menu || menu.room !== room().id) return []
    if (menu.slash) return (sources.commands?.items || [])
      .filter(c => c.name.toLowerCase().replace(/^\//,'').startsWith(menu.query))
      .map(c => ({command:true,key:c.name,name:'/' + c.name.replace(/^\//,''),description:c.plugin || t('commandHint')}))
    const list = room().people.map(b => ({
      ...b, description:computer(b) + (b.role ? ' · ' + b.role : '')
    }))
    list.push({all:true, key:'all', name:'@' + t('allTag'), tag:t('allTag'), description:t('allHint')})
    const matches = rankMentions(list, menu.query)
    if (!room().host && !menu.query) matches.push({key:'mentionFile',file:true,name:t('mentionFile'),description:t('pathHint')})
    return matches
  }

  function suggestions() {
    if (!menu || menu.room !== room().id) return null
    const items = choices()
    if (active >= items.length) active = 0
    const empty = menu.slash ? sources.commands?.loading ? 'progress' : sources.commands?.error || 'noItems' : 'noMatch'
    return h('div',{id:'suggest',class:'menu',role:'listbox','aria-label':t(menu.slash ? 'slashCommands' : 'mentionMember')},
      items.length ? items.map((item,i) => h('button',{
        key:item.key, type:'button', role:'option','aria-selected':String(i === active),
        onmousedown:e => e.preventDefault(), onclick:() => choose(item)
      }, item.tag && !item.all ? botAvatar(item,24) : span('avatar sm',icon(item.command ? 'commands' : item.file ? 'file' : 'users')),
      span('grow', span('clip',item.name + (item.tag && !item.all ? ' @' + item.tag : '')),
        h('small',{class:'clip'},item.description)))) : box('note',t(empty)))
  }

  function hide() {
    if (!menu) return
    menu = null
    refresh()
  }

  const savingMode = () => ui.ops.attrs('composerMode')['aria-busy'] === 'true'
  function send() {
    const text = value().trim()
    if (savingMode() || !text || input().composing || !room().people.length || recipients(text,room().people).error) return
    menu = null
    drafts.delete(room().id)
    ui.outbox.send(room().id,text)
    autoSizeInput(input())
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
      if (menu.slash && sources.commands?.loading && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        return
      }
      if (list.length && !e.shiftKey && ['Enter','Tab'].includes(e.key)) {
        e.preventDefault()
        return choose(list[active])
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
    menus.reset()
    return [
      suggestions(), menus.panel(),
      h('div', {
        key:'write',
        class:'composer-write ui-ccc__write',
        onpointerdown:e => {
          if (e.target.closest('textarea,button,[data-composer-own]')) return
          const field = input()
          if (field && !field.disabled) {
            e.preventDefault()
            field.focus()
          }
        }
      },
        ui.sizing.heightGrip(),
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
        h('div',{key:'bar',class:'bar ui-ccc__tools'},
          box('ui-ccc__group',
            menus.addButton(disabled),
            button('mentionMember','at',openMenu,'icon ui-ccc__icon-btn',{id:'at',disabled})),
          box('ui-ccc__group',
            recipientWarning(result,menu,room()),
            text.length > 1500 && span('count',text.length + '/1800'),
            button('send','up',send,'icon ui-ccc__send kettu-send',{id:'send',disabled:disabled || savingMode() || !text.trim() || !!result.error})))),
      h('div',{key:'foot',class:'composer-foot ui-ccc__foot'},
        box('ui-ccc__group',menus.modeButton(true),menus.modeButton(false)),
        span('hint',t('keys')))
    ]
  }

  document.addEventListener('keydown',e => {
    if (e.defaultPrevented || e.isComposing || e.altKey || e.shiftKey || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'u') return
    const field = input()
    if (!field || field.disabled || field.composing || room().host || ui.info || ui.dialog || ui.rail || ui.more) return
    e.preventDefault()
    menus.close()
    add('addFiles')
  })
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
    return h('footer',{class:'dock',key:'dock'},box('ks-thread__column',
      roundStrip(ui),ui.ops.notice('stop'),ui.ops.notice('composerMode'),
      h('div',{class:'composer ui-ccc__body',id:'composer'},controls())))
  }
}
