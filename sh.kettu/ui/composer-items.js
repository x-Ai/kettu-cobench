import { byId, h, span, box, button, icon } from './dom.js'
import { t } from './i18n.js'
import { ACK_MS } from './actions.js'

// A file name or artifact title can itself contain @all or a member's handle.
// Encode those characters only in references, never in the owner's message.
export function pathReference(path, folder = false) {
  const name = folder && !/[\\/]$/.test(path) ? path + '/' : path
  const safe = /[@＠`\r\n]/.test(name) ? name.replace(/[%@＠`\r\n]/g,encodeURIComponent) : name
  return '`' + safe + '`'
}

// Adapted from Kettu v0.2.1, features/session/composer/artifact-attachments.ts
// © 2026 Amigoer · AGPL-3.0-only. The ID lets a recipient use read_artifact.
export function artifactReference(item) {
  const title = item.title.replace(/\s+/g,' ').trim().replace(/([[\]\\])/g,'\\$1')
    .replace(/[@＠]/g,c => `&#${c.charCodeAt(0)};`)
  return `[${title}](kettu://artifact/${item.id}) (\`${item.id}\`, ${item.type || 'web'})`
}

// The list is transient and frame-local. A late response must not replace a
// newer folder, a reopened picker, or a different room's slash suggestions.
export function composerItems(ui, insert, refresh) {
  let sequence = 0, pending, commands
  function load(source, state, update, cursor = null) {
    clearTimeout(pending?.timer)
    const room = ui.data.room.id
    const request = ++sequence
    state.loading = true
    state.error = null
    const timer = setTimeout(() => receive({request,room,error:'noAck'}), ACK_MS)
    pending = {request,room,timer,finish(reply) {
      state.loading = false
      state.error = reply.error
      if (!reply.error) {
        state.items = cursor ? state.items.concat(reply.items) : reply.items
        state.cursor = reply.cursor
      }
      update()
    }}
    try {
      kettu.postMessage({type:'composer_items',source,room,request,...(state.path && {path:state.path}),...(cursor && {cursor})})
    } catch { receive({request,room,error:'itemsUnavailable'}) }
  }
  function receive(reply) {
    if (!pending || reply.request !== pending.request || reply.room !== pending.room) return
    const job = pending
    clearTimeout(job.timer)
    pending = null
    if (ui.data.room.id === reply.room) job.finish(reply)
  }
  function slash() {
    commands = {items:[],room:ui.data.room.id}
    load('commands',commands,refresh)
  }
  function open(type, range) {
    const {room,projects} = ui.data
    const source = type === 'attachArtifact' ? 'artifacts' : 'paths'
    const project = room.project || projects?.find(p => p.path && p.path === room.workspace)
    const state = {source,project,items:[],path:'',query:'',room:room.id}
    function browse(path, cursor = null) {
      if (!cursor) {
        state.path = path
        state.items = []
        state.cursor = null
        state.query = ''
      }
      load(source,state,() => { if (ui.dialog?.picker === state) ui.draw() },cursor)
      ui.draw()
    }
    function select(text) {
      if (ui.data.room.id !== state.room) return
      const input = /** @type {HTMLTextAreaElement} */ (byId('input'))
      const prefix = range.start && !/\s/.test(input.value[range.start - 1]) ? ' ' : ''
      const replacement = prefix + text + ' '
      if (input.value.length + replacement.length - (range.end - range.start) > input.maxLength) {
        ui.error = {code:'referenceTooLong'}
        return ui.draw()
      }
      ui.closeDialog()
      insert(replacement,range)
    }
    const picker = Object.assign(state,{browse,select})
    ui.openDialog(type,byId('addMenu'),undefined,picker)
    if (source === 'artifacts' || project) browse('')
  }
  return {open, receive, slash, get commands() { return commands?.room === ui.data.room.id ? commands : null }}
}

export function pickerBody(ui) {
  const {dialog:{picker:p,type},data:{room}} = ui
  if (p.room !== room.id) return box('note',t('switched'))
  const files = p.source === 'paths'
  const folders = type === 'addFolder'
  const placeholder = t(files ? 'searchPaths' : 'searchArtifacts')
  const query = p.query.trim()
  const direct = files && query && !/[\0\r\n]/.test(query) && (!p.project || /[\\/]/.test(query))
  const entries = p.items.filter(item => (!folders || item.kind === 'folder') &&
    (files ? item.path : [item.title,item.project].join(' ')).toLowerCase().includes(query.toLowerCase()))
  const choose = item => {
    if (!files) return p.select(artifactReference(item))
    if (item.kind === 'folder') return p.browse(item.path)
    p.select(pathReference(item.path))
  }
  return [
    files && box('note',t('pathHint')),
    files && !p.project && box('note',t('pathOnly')),
    h('input',{class:'field',type:'search',id:'itemSearch',placeholder,'aria-label':placeholder,
      value:p.query,maxlength:1800,oninput:e => { p.query = e.target.value; ui.draw() },
      onkeydown:e => {
        if (e.isComposing || e.key !== 'Enter') return
        e.preventDefault()
        if (entries.length) choose(entries[0])
        else if (direct) p.select(pathReference(query,folders))
      }}),
    direct && button('addPath','plus',() => p.select(pathReference(query,folders)),'line sm'),
    files && p.project && box('rowline',
      p.path && button('parentFolder','up',() => p.browse(p.path.split('/').slice(0,-1).join('/')),'icon sm'),
      span('grow clip',p.project.name + (p.path ? ' / ' + p.path : '')),
      folders && button('chooseFolder','check',() => p.select(pathReference(p.path || '.',true)),'primary sm')),
    h('div',{key:p.path,class:'composer-items'},entries.map(item => {
      const folder = item.kind === 'folder'
      const label = files ? item.path.split('/').pop() : item.title
      return h('button',{type:'button',class:'ui-ccc__option',key:item.id || item.path,
        title:item.path || item.title,onclick:() => choose(item)},
        icon(files ? folder ? 'folder' : 'file' : 'artifact'), span('grow clip',label),
        folder && icon('chevron',14), !files && span('note clip',item.project))
    }),
    p.loading ? box('note',t('progress')) : p.error ? box('rowline',span('grow note',t(p.error)),
      button('retry','reload',() => p.browse(p.path,p.cursor),'sm line')) : [
      !entries.length && (!files || p.project) && box('note',t('noItems')),
      p.cursor && button('loadMore','down',() => p.browse(p.path,p.cursor),'sm')])
  ]
}
