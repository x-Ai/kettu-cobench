import { botAvatar } from './bot-avatar.js'
import { avatarButton, groupAvatar } from './avatars.js'
import { watchRoster } from './roster-sync.js'
import { applyAvatarPalette } from './avatar-palette.js'
import { turnDots } from './turn-dots.js'
import { avatarStates, observeMotion } from './avatar-state.js'
import { language, t, title, reason, computer } from './i18n.js'
import { clock, day, projectSections } from './text.js'
import { byId, h, span, box, icon, avatar, button, render } from './dom.js'
import { outbox, cachedTranscript, rememberScroll } from './chat.js'
import { syncReadingPopup } from './readings.js'
import { composer } from './compose.js'
import { sessionSizing } from './resize.js'
import { infoPanel } from './panel.js'
import { dialogContent } from './dialogs.js'
import { operations, ACK_MS } from './actions.js'

const narrow = matchMedia('(max-width: 720px)')
const app = byId('app')
const modal = /** @type {HTMLDialogElement} */ (byId('dialog'))
const ui = {
  data:null, error:null, rail:false, info:false, tab:'people', more:false, dismissedProjects:new Set(),
  draw, closeSide, showInfo, openDialog, closeDialog, composerPrefs:kettu.composer
}
const motion = observeMotion()
const avatars = avatarStates(draw)
ui.states = avatars.states
ui.outbox = outbox(draw)
ui.sizing = sessionSizing(app)
const dock = composer(ui, rememberScroll)
const panel = infoPanel(ui)
const ops = ui.ops = operations(ui)
let connectionTimer, sideOpener, dialogOpener
let messages = cachedTranscript(ui)

function connect() {
  clearTimeout(connectionTimer)
  ui.error = null
  draw()
  connectionTimer = setTimeout(() => {
    ui.error = {code:'no_response'}
    draw()
  }, ACK_MS)
  try { kettu.postMessage({type:'open'}) }
  catch {
    clearTimeout(connectionTimer)
    ui.error = {code:'unexpected'}
    draw()
  }
}

function receive(msg) {
  if (msg.composerItems) return ui.items.receive(msg.composerItems)
  if (msg.room || msg.error || msg.refreshNeeded) clearTimeout(connectionTimer)
  if (msg.room) {
    if (msg.layout) ui.sizing.restore(msg.layout)
    avatars.update(msg)
    if (!msg.room.id) {
      ui.info = ui.more = false
      if (!msg.groups.length && !msg.machines?.length) ui.rail = false
      ui.tab = 'people'
      messages = cachedTranscript(ui)
    }
    ui.data = msg
    if (['no_response','page_full'].includes(ui.error?.code) || !app.querySelector('#chat')) ui.error = null
  }
  ui.outbox.receive(msg)
  const handled = ops.receive(msg)
  if (msg.refreshNeeded) ui.error = {code:'page_full'}
  if (msg.error && !handled && (!ui.data || msg.error.client == null)) {
    ui.error = msg.error
  }
  draw()
}

function closeSide(restore = true) {
  const wasRail = ui.rail
  if (ui.rail) ui.rail = false
  else ui.info = false
  draw()
  if (restore) (sideOpener || byId(wasRail ? 'switcher' : 'settings'))?.focus()
}
function showInfo(tab = 'people', opener) {
  ui.info = true
  ui.tab = tab
  ui.rail = false
  ui.more = false
  if (opener) sideOpener = opener
  draw()
  byId('closeInfo')?.focus()
}
function openDialog(type, opener, member, picker) {
  dialogOpener = opener
  ui.error = null
  ui.more = false
  ui.rail = false
  ui.dialog = {type, member, picker, room:ui.data.room.id, query:'', name:''}
  ops.clear('dialog')
  draw()
  modal.showModal()
  const field = modal.querySelector('.avatar-modes [aria-pressed=true],input:not([hidden]),#draftText')
  if (field instanceof HTMLElement) field.focus()
}
function closeDialog() {
  modal.close()
  ui.dialog = null
  draw()
  if (dialogOpener?.isConnected && dialogOpener.getClientRects().length) dialogOpener.focus()
  else (byId('more') || byId('new'))?.focus()
}
modal.oncancel = e => {
  e.preventDefault()
  closeDialog()
}

function connection() {
  const skeleton = () => box('msg', span('avatar'), box('grow', box('skel'), box('skel longer')))
  return [
    h('section', {class:'chat'}, box('top', h('h1', {}, t(ui.error ? 'title' : 'connecting'))),
      ui.error ? box('state-box', box('mark bad', icon('alert',24)),
        h('h3', {}, t('disconnected')), h('p', {}, reason(ui.error)),
        button('retry','reload',connect,'primary',{id:'retry'}))
        : h('div', {class:'log', 'aria-busy':'true'}, [1,2,3].map(skeleton)))
  ]
}

function groupRow(g) {
  const {room} = ui.data
  const name = title(g)
  const last = g.last
  const when = last && day(last.at)
  const who = last?.kind === 'owner' ? t('me') : last?.tag
  const round = room.id === g.id ? ui.data.round : null
  const state = round?.current?.state || g.currentState
  const waiting = ['host','queued','paused','quota'].includes(state)
  let line = t(g.n ? 'no_messages' : 'no_people')
  if (g.n && last) line = t('last_line', {who, text:last.text.replace(/\s+/g,' ')})
  if (g.live) {
    const tag = g.current
    if (g.needs) line = t('approval',{tag})
    else if (round?.selecting) line = t('picking') + '…'
    else if (!tag) line = t('inProgress')
    else if (state === 'host') line = tag + ' ' + t('waitingHost')
    else if (state === 'queued') line = tag + ' ' + t('inQueue')
    else if (state === 'paused' || state === 'quota') line = tag + ' ' + t(state)
    else line = t('working',{tag}) + '…'
  }
  return h('button', {
    key:g.id, type:'button', class:g.unread ? 'group unread' : 'group', title:name, ...ops.attrs('pick',g.id), 'aria-current':String(g.id === room.id),
    onclick:() => {
      if (g.id !== room.id) ops.run('pick', [{type:'pick', id:g.id}], '', () => { ui.rail = false })
      else if (ui.rail) closeSide()
    }
  }, botAvatar({name,avatar:groupAvatar(g)}), span('grow',
    span('rowline', h('b', {class:'grow clip'}, name),
      g.hostName && span('badge clip', icon('monitor',11), g.hostName),
      last && h('time', {}, when[0] === 'today' ? clock(last.at) : t(...when))),
    span('line2', span(g.needs ? 'badge attn clip' : 'clip', line))),
    g.unread > 0 && h('span',{key:'unread',class:'badge unread','aria-label':t('unread',{n:g.unread})},g.unread),
    g.live && !g.needs && !waiting && turnDots)
}

function projectSection(section) {
  const label = section.assigned ? section.name : t('unassignedProject')
  return h('section', {key:section.id},
    h('div', {class:'hosthead', title:label},
      icon(section.assigned ? 'folder' : 'group', 14),
      span('grow clip', label),
      span('note', String(section.groups.length))),
    section.groups.map(groupRow))
}

function groupDropdown() {
  const n = ui.data.hosts.filter(host => host.online).length
  const sections = projectSections(ui.data.groups, ui.data.machines)
  return h('div', {id:'groupMenu', class:'menu group-switcher', role:'region', 'aria-label':t('groups')},
    box('switcher-head', h('b', {class:'grow'}, t('groups')),
      button('create', 'plus', e => openDialog('create', e.currentTarget), 'primary sm', {id:'new'})),
    h('nav', {id:'groups', class:'groups'},
      sections.length ? sections.map(projectSection) : box('note', t('no_groups'))),
    ops.notice('pick'),
    box('rail-foot', h('button', {type:'button', class:'btn', id:'sharing', onclick:e => openDialog('sharing', e.currentTarget)},
      icon('share'), span('clip', t('sharing')), h('small', {}, t(n === 1 ? 'computer' : 'computers', {n})))))
}

// In a group of another computer, the members of that computer are the ones at home.
function summary(people, home = 'local') {
  if (!people.length) return t('no_people')
  const text = t(people.length === 1 ? 'one_member' : 'members', {n:people.length})
  const remote = people.filter(b => b.host !== home)
  if (!remote.length) return text
  const same = remote.every(b => b.host === remote[0].host)
  return text + ' · ' + t(same ? 'remoteCount' : 'otherHosts', {n:remote.length,label:computer(remote[0])})
}
function optionItem(key, subKey, glyph, onclick, cls = '', attrs = {}) {
  return h('button', {
    type:'button', role:'menuitem', class:'btn opt-item' + (cls ? ' ' + cls : ''),
    'aria-label':t(key), onclick, ...attrs
  },
    span('opt-icon', icon(glyph, 15)),
    span('opt-copy grow',
      span('opt-title', t(key)),
      span('opt-sub', t(subKey))))
}
function header(room) {
  // A group of another computer names that computer. Until it has arrived there is nothing to manage.
  const place = room.project?.name || room.projectName || room.workspace || ''
  const peopleInfo = !room.away ? summary(room.people, room.host) : ''
  const whereTitle = [room.effectiveWorkspace || place, room.host && room.hostName, peopleInfo].filter(Boolean).join(' · ')
  const otherUnread = ui.data.groups.reduce((sum, g) => sum + (g.id === room.id ? 0 : (g.unread || 0)), 0)
  const isWork = (room.executionMode || 'discuss') === 'work'
  return h('header', {class:'top chat-header',key:'header'},
    box('header-lead',
      avatarButton(ui),
      h('button', {
        type:'button', id:'switcher', class:'switcher-trigger',
        'aria-haspopup':'true', 'aria-expanded':String(ui.rail),
        'aria-label':t('switchGroup'),
        onclick:e => {
          sideOpener = e.currentTarget
          ui.rail = !ui.rail
          ui.more = false
          draw()
        }
      },
        box('switcher-title',
          h('h1', {class:'clip', title:title(room)}, title(room)),
          otherUnread > 0 && h('span', {class:'badge unread', 'aria-label':t('unread', {n:otherUnread})}, otherUnread),
          icon('down', 16)),
        h('div', {class:'header-meta clip', title:whereTitle},
          place && span('meta-item clip', icon('folder', 12), span('clip', place)),
          room.host && room.hostName && span('meta-item clip', icon('monitor', 12), span('clip', room.hostName)),
          peopleInfo && span('meta-item clip', peopleInfo)))),
    box('header-actions',
      !room.away && !room.host && h('span', {
        class:'mode-pill ' + (isWork ? 'work' : 'discuss'),
        title:t('executionMode')
      }, span('mode-dot'), span('clip', t(isWork ? 'execution_work' : 'execution_discuss'))),
      !room.away && button('settings','settings',e => {
        if (ui.info) closeSide()
        else showInfo('people', e.currentTarget)
      },'line',{id:'settings','aria-haspopup':'dialog','aria-expanded':String(ui.info)}),
      !room.away && button('more','more',() => { ui.more = !ui.more; ui.rail = false; draw() },'icon line',
        {id:'more','aria-expanded':String(ui.more)})),
    ui.rail && groupDropdown(),
    !room.away && ui.more && h('div',{class:'menu options',id:'options',role:'menu'},
      optionItem('draft','draftSub','note',() => openDialog('draft',byId('more')),'',
        {disabled:!room.log.some(m => m.kind !== 'system' && m.text?.trim())}),
      optionItem('sharing','sharingSub','share',() => openDialog('sharing',byId('more'))),
      optionItem('refresh','refreshSub','reload',() => {
        ui.more = false
        ops.run('refresh',[{type:'open'}])
      },'',ops.attrs('refresh')),
      h('div',{class:'options-sep',role:'separator'}),
      optionItem('delete','deleteSub','trash',e => openDialog('delete',e.currentTarget),'danger',{id:'deleteCurrent'})))
}

function alertBox(error, warning = false) {
  if (!error) return null
  if (warning && error.code === 'page_compact') return h('div',{key:'warning',class:'banner',role:'status'},
    icon('note'),span('grow',reason(error)))
  return h('div',{key:warning ? 'warning' : 'error',class:warning ? 'banner' : 'banner bad',role:'alert'},
    icon('alert'), span('grow', reason(error)),
    warning ? button('retry','reload',() => ops.run('refresh',[{type:'open'}]),'sm',ops.attrs('refresh'))
      : button('dismiss','x',() => { ui.error = null; draw() },'sm icon'))
}

function noGroups(warning) {
  return h('section',{id:'chat',class:'chat no-groups'},
    h('header',{class:'top'},h('h1',{class:'grow'},t('title')),
      button('sharing','share',e => openDialog('sharing',e.currentTarget),'',{id:'sharing'})),
    alertBox(warning,true),alertBox(ui.error),ops.notice('refresh'),
    h('div',{id:'noGroups',class:'state-box'},
      box('mark',icon('group',24)),h('h3',{},t('no_groups')),h('p',{},t('create_hint')),
      button('create','plus',e => openDialog('create',e.currentTarget),'primary',{id:'new'})))
}

function recentProjectBanner() {
  const recent = (ui.data?.recentProjects || []).find(p => !ui.dismissedProjects.has(p.key))
  if (!recent) return null
  const label = t('newProjectDetected',{name:recent.name})
  const sub = recent.path || t('newProjectHint')
  const dismiss = () => { ui.dismissedProjects.add(recent.key); draw() }
  return h('div',{key:'recent-project',class:'banner recent-project',role:'status'},
    span('rp-icon', icon('folder',18)),
    box('rp-copy grow',
      span('rp-title clip', label),
      span('rp-sub clip', sub)),
    box('rp-actions',
      h('button',{type:'button',class:'rp-skip',onclick:dismiss},t('ignoreProject')),
      button('enableGroupForProject',null,() => ops.run('recentProject',[{type:'open_project_room',projectKey:recent.key}],''),
        'primary rp-action',{title:sub,...ops.attrs('recentProject')}),
      button('dismiss','x',dismiss,'icon rp-close')))
}

function draw() {
  if (document.title !== t('title')) document.title = t('title')
  if (!ui.data) return render(app, connection())
  const {room, warning} = ui.data
  const restore = rememberScroll()
  const blank = !room.id
  const overlay = ui.info
  const layout = ui.info ? 'open' : 'closed'
  if (app.dataset.info !== layout) app.dataset.info = layout
  render(app, [
    blank ? noGroups(warning) : h('section',{id:'chat',class:'chat',inert:overlay},
      header(room), recentProjectBanner(), alertBox(warning,true), alertBox(ui.error), ops.notice('refresh'),
      h('div',{class:'ks-session',key:'session'},
        messages(), dock(), ui.sizing.widthGrips())),
    !blank && panel(),
    overlay && h('div',{key:'scrim',class:'scrim',onclick:() => closeSide()})
  ])
  motion()
  ui.observeInput()
  ui.sizing.observe()
  if (ui.dialog) {
    modal.dataset.dialog = ui.dialog.type
    render(modal, dialogContent(ui))
  } else {
    delete modal.dataset.dialog
    if (modal.childNodes.length) render(modal, [])
  }
  restore()
  syncReadingPopup(ui)
  if (!overlay && !ui.dialog) acknowledgeVisible()
}

let acknowledged
function acknowledgeVisible() {
  const room = ui.data?.room
  if (!room || document.hidden || ui.dialog || ui.rail || ui.info) return
  if (!ui.data.groups.find(g => g.id === room.id)?.unread) return
  const id = room.id + '/' + room.seq
  if (id === acknowledged) return
  try {
    kettu.postMessage({type:'seen',room:room.id,seq:room.seq})
    acknowledged = id
  } catch { /* Try again on the next render. */ }
}
document.addEventListener('visibilitychange',acknowledgeVisible)

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && modal.open && !e.isComposing) {
    e.preventDefault()
    closeDialog()
    return
  }
  if (e.key !== 'Escape' || e.isComposing || modal.open || e.defaultPrevented) return
  if (ui.more) {
    ui.more = false
    draw()
    byId('more').focus()
  } else if (ui.rail || ui.info) closeSide()
})
document.addEventListener('pointerdown', e => {
  if (!(e.target instanceof Element)) return
  if (ui.more && !e.target.closest('#options,#more')) {
    ui.more = false
    draw()
  }
  if (ui.rail && !e.target.closest('#groupMenu,#switcher')) {
    ui.rail = false
    draw()
  }
})
narrow.onchange = () => { ui.rail = false; draw() }
kettu.onComposer?.(prefs => {
  ui.composerPrefs = prefs
  draw()
})
applyAvatarPalette(kettu.theme)
kettu.onTheme(theme => applyAvatarPalette(theme))
language(kettu.locale)
kettu.onLocale(locale => {
  language(locale)
  messages = cachedTranscript(ui)
  draw()
})
kettu.onMessage(receive)
connect()
watchRoster(document, window, () => kettu.postMessage({type:'sync'}))
