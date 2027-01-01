// Adapted from Kettu v0.2.1, components/affect/chat-composer.tsx and
// features/session/composer/mode-control.tsx. © 2026 Amigoer · AGPL-3.0-only.
import { byId, h, span, icon } from './dom.js'
import { t } from './i18n.js'

export function modeOptions(room, execution) {
  const lead = room.people.find(person => person.key === room.lead)
  const modes = execution ? ['work', 'discuss'] : ['auto', 'all', 'mention', 'lead']
  const current = execution ? room.executionMode === 'work' ? 'work' : 'discuss' :
    lead ? 'lead' : ['all','mention'].includes(room.replyMode) ? room.replyMode : 'auto'
  return modes.map(mode => ({
    id:mode,
    label:execution ? t(mode === 'work' ? 'execution_work' : 'execution_discuss') : mode === 'lead' && lead ? t('leadTag',{tag:lead.tag}) :
      t(mode === 'mention' ? 'only' : mode),
    glyph:({work:'edit', discuss:'group', auto:'route', all:'users', mention:'at', lead:'reply'})[mode],
    checked:mode === current,
    disabled:mode === 'lead' && !room.people.length
  }))
}

// Only one popup owns keyboard navigation at a time. The menu belongs to the
// room that opened it, even if a background update replaces the room object.
export function composerMenus(ui, refresh, add) {
  let popup
  function close(focus = false) {
    if (!popup) return
    const {id} = popup
    popup = null
    refresh()
    if (focus) byId(id)?.focus()
  }
  function open(id, last = false) {
    if (popup?.id === id) return close(true)
    popup = {id, room:ui.data.room.id}
    refresh()
    const panel = byId('composerMenu')
    const trigger = byId(id)
    panel.style.setProperty('--anchor',trigger.offsetLeft + 'px')
    const buttons = panel.querySelectorAll('button:enabled')
    const selected = panel.querySelector('[aria-checked=true]:enabled')
    const next = last ? buttons[buttons.length - 1] : selected || buttons[0]
    if (next instanceof HTMLElement) next.focus()
  }
  function trigger(id, label, disabled) {
    return {
      type:'button', id, title:label, 'aria-label':label, disabled,
      'aria-haspopup':'menu', 'aria-expanded':String(popup?.id === id),
      'aria-controls':popup?.id === id ? 'composerMenu' : null,
      onclick:() => open(id),
      onkeydown:e => {
        if (!['ArrowDown','ArrowUp'].includes(e.key)) return
        e.preventDefault()
        open(id, e.key === 'ArrowUp')
      }
    }
  }
  function keydown(e) {
    if (e.isComposing) return
    if (e.key === 'Tab') return close(true)
    if (!['ArrowDown','ArrowUp','Home','End','Escape'].includes(e.key)) return
    e.preventDefault()
    if (e.key === 'Escape') return close(true)
    const items = Array.from(e.currentTarget.querySelectorAll('button:enabled'))
    const index = items.indexOf(e.target)
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 :
      (index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length
    items[next]?.focus()
  }
  function option(item, pick) {
    const radio = item.checked != null
    return h('button', {
      key:item.id, type:'button', role:radio ? 'menuitemradio' : 'menuitem', tabindex:-1,
      class:'ui-ccc__option', 'aria-checked':radio ? String(item.checked) : null,
      disabled:item.disabled, 'aria-disabled':item.disabled ? 'true' : null,
      onclick:() => { close(); pick(item) }
    }, span('ui-ccc__option-logo', icon(item.glyph)),
    span('ui-ccc__option-text',span('ui-ccc__option-name',item.label),
      item.description && span('ui-ccc__option-desc',item.description)),
    item.checked && span('ui-ccc__option-check', icon('check')),
    item.shortcut && h('kbd',{class:'ui-ccc__option-key'},item.shortcut))
  }
  function addButton(disabled) {
    const remote = !!ui.data.room.host
    return h('button',{...trigger('addMenu',t('addMenu'),disabled || remote),class:'ui-ccc__icon-btn',
      title:remote ? t('far_only') : t('addMenu'),'aria-keyshortcuts':'Meta+U Control+U'},icon('plus',18))
  }
  // Kettu's add-menu.tsx, limited to actions available in a custom group view.
  function addSections() {
    const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘U' : 'Ctrl+U'
    const section = rows => h('div',{class:'ui-ccc__menu-section',role:'group'},rows.map(row =>
      option({...row,label:t(row.id)},item => add(item.id))))
    return [
      section([{id:'addFiles',glyph:'attachment',shortcut}, {id:'addFolder',glyph:'folderAdd'},
        {id:'attachArtifact',glyph:'artifact'}, {id:'screenshot',glyph:'camera',disabled:true,description:t('noPage')}]),
      section([{id:'mentionFile',glyph:'at',shortcut:'@'},{id:'slashCommands',glyph:'commands',shortcut:'/'}])
    ]
  }
  function modeButton(execution) {
    const room = ui.data.room
    if (execution && room.host) return null
    const id = execution ? 'executionMode' : 'replyMode'
    const item = modeOptions(room, execution).find(row => row.checked)
    const label = t(id) + ' · ' + item.label
    return h('button', {
      ...trigger(id, label, !!room.away || ui.ops.attrs('composerMode').disabled),
      class:'ui-ccc__approval'
    }, span('ui-ccc__approval-face', icon(item.glyph), span('mode-label',t(id)),
      span('ui-ccc__approval-text clip',item.label), icon('down',14)))
  }
  function panel() {
    if (!popup) return null
    const {id} = popup
    const execution = id === 'executionMode'
    function choose(item) {
      if (item.id === 'lead') return ui.openDialog('leadMember',byId(id))
      if (!item.checked) {
        const command = execution ? {type:'room_execution',executionMode:item.id} : {type:'mode',mode:item.id}
        ui.ops.run('composerMode',[command],'')
      }
      byId('input')?.focus()
    }
    return h('div',{id:'composerMenu',class:'ui-ccc__menu',role:'menu','aria-label':t(id),
      'data-composer-own':'', 'data-above':id === 'addMenu', onkeydown:keydown},
      h('div',{class:'ui-ccc__menu-panel'},id === 'addMenu' ? addSections() : [
        span('ui-ccc__menu-head', t(id)),
        modeOptions(ui.data.room,execution).map(item => option(item,choose))]))
  }
  function reset() {
    if (popup && (popup.room !== ui.data.room.id || ui.data.room.away || ui.info || ui.dialog)) popup = null
  }
  function outside(e) {
    if (popup && e.target instanceof Element && !e.target.closest('#composerMenu,#' + popup.id)) close()
  }
  document.addEventListener('pointerdown',outside)
  document.addEventListener('focusin',outside)
  return {addButton,modeButton,panel,reset,close}
}
