import { pickerBody } from './composer-items.js'
import { avatarEditor } from './avatars.js'
import { botAvatar } from './bot-avatar.js'
import { t, reason, title, computer } from './i18n.js'
import { h, span, box, button, icon, toggle } from './dom.js'

function hostLabel(host, hosts) {
  const name = host.missing ? t('unpaired') : host.name
  const duplicate = hosts.some(h => h.id !== host.id && (h.missing ? t('unpaired') : h.name) === name)
  return duplicate ? name + ' · ' + host.id.slice(-6) : name
}

function invite(ui, run) {
  const {data, dialog, ops} = ui
  const search = dialog.query.trim().toLowerCase()
  const creating = dialog.type === 'create'
  function choose(bot) {
    const selected = dialog.selected
    if (selected.has(bot.key)) selected.delete(bot.key)
    else selected.set(bot.key,bot.name)
    if (!dialog.edited) {
      dialog.name = [...selected.values()].join(' · ').slice(0,32).replace(/[\uD800-\uDBFF]$/, '')
    }
    ui.draw()
  }
  const existing = new Set(data.room.people.map(b => b.key))
  const groups = []
  // A group of another computer invites from what that computer reaches, itself first.
  const far = !creating && data.far
  const bots = far ? far.bots : data.bots
  const hosts = far ? far.hosts : data.hosts
  const here = {id:'local',name:t('local')}
  const sections = !far ? [here,...hosts] :
    [{id:far.host,name:far.name,home:true},...(bots.some(b => b.host === 'local') ? [here] : []),...hosts]
  for (const host of sections) {
    const name = hostLabel(host,hosts)
    const local = host.id === 'local' || host.home
    const candidates = bots.filter(b => b.host === host.id &&
      [name,b.handle,b.name,b.role].join(' ').toLowerCase().includes(search))
    if (search && !candidates.length) continue
    const status = !host.online ? t('offline') : host.found == null ?
      t('noList') : t('online') + ' · ' + t('found',{n:host.found})
    groups.push(h('section',{key:host.id},
      box('hosthead',
        box('host-title',
          span('host-icon',icon('monitor',14)),
          span('host-name clip',name)),
        !local && span('host-status' + (host.online ? ' online' : ''),
          span(host.online ? 'dot ok' : 'dot'),
          span('note',status))),
      local && !candidates.length && box('note host-empty',t('noBots')),
      candidates.length > 0 && box('pick-grid',
        candidates.map(b => h('div',{key:b.key,class:'pick' + (creating && dialog.selected.has(b.key) ? ' picked' : '')},
          botAvatar(b,creating ? 28 : 36),
          box('grow pick-meta',
            box('pick-top',
              box('pick-head grow',
                h('b',{class:'clip',title:b.name},b.name),
                span('pick-handle clip','@' + b.handle)),
              creating ? h('button',{class:'pick-check',role:'checkbox','aria-label':b.name,
                'aria-checked':String(dialog.selected.has(b.key)),onclick:() => choose(b),
                disabled:ops.attrs('dialog').disabled || (!dialog.selected.has(b.key) && dialog.selected.size >= 32)
              },dialog.selected.has(b.key) && icon('check',15)) :
              existing.has(b.key) ? span('badge in-group',icon('check',12),t('inGroup')) :
                button('add','plus',() => run({type:'invite',key:b.key},'added'),'primary sm',
                  {...ops.attrs('dialog',b.key),'aria-label':t('add') + ' ' + b.name})),
            b.role && h('small',{class:'pick-role',title:b.role},b.role)))))))
  }
  return [
    box('invite-search',
      icon('search',15),
      h('input',{type:'search',key:'search',id:'search',class:'field',placeholder:t('search'),
        'aria-label':t('search'),value:dialog.query,
        oninput:e => { dialog.query = e.target.value; ui.draw() }})),
    h('div',{key:'hosts',class:'candidates'},groups.length ? groups : box('note invite-empty',t('noMatch'))),
    box('invite-hint',icon('monitor',14),span('',t('scanHint')))
  ]
}

function sharing(ui, run) {
  const {data, dialog, ops} = ui
  // Old grants remain revocable even when the directory no longer knows either side.
  const hosts = new Map(data.hosts.map(h => [h.id,h]))
  for (const grant of data.shared) {
    if (!hosts.has(grant.host)) hosts.set(grant.host,{id:grant.host,missing:true})
  }
  const all = [...hosts.values()]
  const host = hosts.get(dialog.host) || all[0]
  if (!host) return box('sharing-empty',
    span('host-icon', icon('monitor', 18)),
    h('p', {class:'note'}, t('noHosts')))
  dialog.host = host.id
  const label = hostLabel(host,all)
  const grants = new Set(data.shared.filter(g => g.host === host.id).map(g => g.id))
  const closed = (data.closed || []).includes(host.id)
  const bots = new Map(data.bots.filter(b => b.host === 'local' && (!host.missing || grants.has(b.id)))
    .map(b => [b.id,b]))
  for (const id of grants) {
    if (bots.has(id)) continue
    const old = data.room.people.find(b => b.host === 'local' && b.id === id)
    bots.set(id, {
      id, avatar:old?.avatar,
      name:old?.name || id, handle:old?.handle, missing:true
    })
  }
  return [
    box('sharing-intro',
      h('p',{class:'note'},t('shareHint')),
      box('callout',icon('alert',15),span('',t('risk')))),
    box('split',
      box('hosts-card',
        box('hosts',all.map(other => h('button',{
          key:other.id,'aria-pressed':String(other.id === host.id),
          onclick:() => { dialog.host = other.id; ops.clear('dialog'); ui.draw() }
        },span(other.online ? 'dot ok' : 'dot'),span('grow clip',hostLabel(other,all)),
        !other.online && span('note',t('offline')))))),
      h('div',{key:host.id,class:'grants'},
        box('grants-head',
          box('host-title',
            span('host-icon',icon('monitor',14)),
            span('host-name clip',label)),
          span('host-status' + (host.online ? ' online' : ''),
            span(host.online ? 'dot ok' : 'dot'),
            span('note',host.online ? t('online') : t('offline')))),
        // Groups are open to a paired computer until they are shut here. Bots are shared one by one.
        (!host.missing || closed) && h('div',{key:'guest',class:'pick guest'},
          span('guest-icon',icon('group',16)),
          box('grow pick-meta',h('b',{},t('guestTitle')),h('small',{},t('guestHint',{label}))),
          toggle(t('guestToggle',{label}),!closed,() => run({type:'guest',host:host.id,on:closed}),ops.attrs('dialog','guest'))),
        !bots.size && box('note host-empty',t('noBots')),
        bots.size > 0 && box('grants-list',
          [...bots.values()].map(b => {
            const shared = grants.has(b.id)
            const detail = [b.handle && '@' + b.handle, b.missing && t('gone'),
              shared ? t('shared',{label}) : t('notShared')].filter(Boolean).join(' · ')
            return h('div',{key:b.id,class:'pick'},
              botAvatar(b,36),
              box('grow pick-meta',h('b',{class:'clip'},b.name),h('small',{class:'clip',title:detail},detail)),
              toggle(t('shareToggle',{label,name:b.name}), shared, () =>
                run({type:'share',host:host.id,id:b.id,on:!shared}),ops.attrs('dialog',b.id)))
          }))))
  ]
}

// The member who alone takes the messages that mention nobody.
function leadMember(ui, run) {
  const {data:{room}, ops} = ui
  return [
    h('p',{class:'note'},t('leadHint')),
    h('div',{key:'members',class:'candidates'},room.people.map(b => {
      const detail = ['@' + b.tag, computer(b), b.role].filter(Boolean).join(' · ')
      return h('div',{key:b.key,class:'pick'},
        botAvatar(b,24),
        box('grow',h('b',{class:'clip'},b.name),h('small',{class:'clip',title:detail},detail)),
        ['offline','gone'].includes(b.state) && span('badge',t(b.state)),
        b.key === room.lead ? span('badge',t('leadCurrent')) :
          button('leadSet',null,() => run({type:'mode',mode:'lead',key:b.key},'',true),'primary sm',
            {...ops.attrs('dialog',b.key),'aria-label':t('leadSet') + ' @' + b.tag}))
    }))
  ]
}

export function dialogContent(ui) {
  const {dialog, ops, data, closeDialog} = ui
  const {type, member} = dialog
  function run(command, success = 'updated', close = false) {
    if (dialog.room !== data.room.id) {
      ui.error = {code:'switched'}
      ui.draw()
      return
    }
    ops.run('dialog',[command],success,() => {
      if (ui.dialog === dialog && close) {
        if (ui.rail) ui.rail = false
        closeDialog()
      }
    })
  }
  let body
  let footer = [button('done',null,closeDialog,'primary')]
  const cancel = button('cancel',null,closeDialog)
  if (dialog.picker) {
    body = pickerBody(ui)
    footer = [cancel]
  } else if (type === 'memberAvatar' || type === 'groupAvatar') {
    const editor = avatarEditor(ui,run)
    body = editor.body
    footer = editor.footer
  } else if (type === 'draft') {
    // Freeze the displayed conversation on open. A sync must not replace edits.
    dialog.text ??= data.room.log
      .filter(m => (m.kind === 'owner' || m.kind === 'bot') && m.text?.trim())
      .map(m => (m.kind === 'owner' ? t('me') : m.who || m.tag) + '\n' + m.text)
      .join('\n\n')
    const busy = ops.attrs('dialog').disabled
    const invalid = !dialog.text.trim() || dialog.text.length > 100000
    async function copyDraft() {
      try {
        await navigator.clipboard.writeText(dialog.text)
        dialog.feedback = 'copiedText'
      } catch {
        if (ui.dialog !== dialog) return
        const field = document.querySelector('textarea#draftText')
        if (field instanceof HTMLTextAreaElement) field.select()
        dialog.feedback = 'copyManually'
      }
      if (ui.dialog === dialog) ui.draw()
    }
    body = [
      h('label',{class:'field-label',for:'draftText'},t('draftPreview')),
      h('textarea',{class:'field',id:'draftText',rows:10,maxlength:100000,value:dialog.text,
        disabled:busy,oninput:e => {
          dialog.text = e.target.value
          dialog.feedback = null
          ui.draw()
        }}),
      h('p',{class:'note'},t('draftHint')),
      dialog.feedback && h('p',{role:'status',class:'note'},t(dialog.feedback))
    ]
    footer = [
      button('copyText','copy',copyDraft,'line',{disabled:busy || invalid}),span('grow'),cancel,
      button('draftOpen','open',() => run({type:'draft',text:dialog.text},'',true),
        'primary',{...ops.attrs('dialog'),disabled:busy || invalid})
    ]
  } else if (type === 'create') {
    dialog.selected ||= new Map()
    dialog.touched ||= {}
    dialog.projectKey ??= ''
    dialog.workspace ??= ''
    dialog.replyMode ??= 'auto'
    dialog.lead ??= ''
    dialog.executionMode ??= data.defaults?.executionMode || 'work'
    const baseLimits = data.defaults?.limits || { maxRounds: 3, maxMessages: 10, turnTimeoutMinutes: 10 }
    dialog.limits ??= {
      maxRounds: String(baseLimits.maxRounds),
      maxMessages: String(baseLimits.maxMessages),
      turnTimeoutMinutes: String(baseLimits.turnTimeoutMinutes)
    }
    dialog.memory ??= ''
    if (dialog.replyMode === 'lead' && dialog.lead && !dialog.selected.has(dialog.lead)) {
      dialog.lead = [...dialog.selected.keys()][0] || ''
    }
    const parseLimit = (raw, min, max) => {
      const s = String(raw ?? '').trim()
      if (!/^\d+$/.test(s)) return null
      const n = Number(s)
      return Number.isSafeInteger(n) && n >= min && n <= max ? n : null
    }
    const parsedLimits = {
      maxRounds: parseLimit(dialog.limits.maxRounds, 1, 50),
      maxMessages: parseLimit(dialog.limits.maxMessages, 1, 200),
      turnTimeoutMinutes: parseLimit(dialog.limits.turnTimeoutMinutes, 0, 1440)
    }
    const limitsValid = parsedLimits.maxRounds != null && parsedLimits.maxMessages != null && parsedLimits.turnTimeoutMinutes != null
    const leadMissing = dialog.replyMode === 'lead' && !dialog.selected.has(dialog.lead)
    const projects = data.projects || []
    const extraSettings = () => ({
      ...(dialog.touched.replyMode && {
        replyMode: dialog.replyMode,
        ...(dialog.replyMode === 'lead' && dialog.lead && { lead: dialog.lead })
      }),
      executionMode: dialog.executionMode,
      limits: parsedLimits,
      ...(dialog.memory.trim() && { memory: dialog.memory })
    })
    const create = () => {
      if (!dialog.name.trim() || !limitsValid || leadMissing) return
      run({
        type:'create', title:dialog.name,
        ...(dialog.selected.size && {keys:[...dialog.selected.keys()]}),
        ...(dialog.projectKey && {projectKey:dialog.projectKey}),
        ...(dialog.workspace.trim() && {workspace:dialog.workspace}),
        ...extraSettings()
      },'',true)
    }
    const addProjectAndCreate = () => {
      if (!limitsValid || leadMissing) return
      run({
        type:'add_project_and_create',
        path:dialog.workspace,
        ...(dialog.name.trim() && {title:dialog.name}),
        ...(dialog.selected.size && {keys:[...dialog.selected.keys()]}),
        ...extraSettings()
      },'',true)
    }
    const editLimit = (field, value) => {
      dialog.limits = { ...dialog.limits, [field]: value }
      ui.draw()
    }
    const selectedEntries = [...dialog.selected.entries()]
    body = box('create-grid',
      box('create-col',
        h('section',{class:'create-card',key:'createBasics'},
          box('config-block',
            h('label',{class:'field-label',for:'newName'},t('groupName')),
            h('input',{id:'newName',class:'field',maxlength:32,value:dialog.name,placeholder:t('groupName'),
              oninput:e => { dialog.name = e.target.value; dialog.edited = !!dialog.name.trim(); ui.draw() },
              onkeydown:e => { if (e.key === 'Enter' && !e.isComposing && dialog.name.trim()) create() }})),
          projects.length > 0 && box('config-block',
            h('label',{class:'field-label',for:'newProject'},t('bindProject')),
            h('select',{id:'newProject',class:'field',value:dialog.projectKey,
              onchange:e => {
                dialog.projectKey = e.target.value
                const proj = projects.find(p => p.key === dialog.projectKey)
                if (proj && !dialog.edited) dialog.name = proj.name.slice(0,32)
                ui.draw()
              }},
              h('option',{value:''},t('noProject')),
              projects.map(p => h('option',{key:p.key,value:p.key},p.name + (p.path ? ' · ' + p.path : ''))))),
          box('config-block',
            h('label',{class:'field-label',for:'newWorkspace'},t('workspacePath')),
            h('input',{id:'newWorkspace',class:'field',maxlength:1024,value:dialog.workspace,
              placeholder:t('workspacePlaceholder'),
              oninput:e => { dialog.workspace = e.target.value; ui.draw() }}))),
        h('section',{class:'create-card create-rules',key:'createRules'},
          h('fieldset',{class:'reply-mode'},
            h('legend',{},t('replyMode')),
            box('seg-track',
              ['auto','all','mention'].map(mode => h('button',{
                key:mode, type:'button', 'aria-pressed':String(dialog.replyMode === mode),
                onclick:() => { dialog.replyMode = mode; dialog.lead = ''; dialog.touched.replyMode = true; ui.draw() }
              },t(mode === 'mention' ? 'only' : mode))),
              h('button',{
                key:'lead', type:'button', class:'clip',
                'aria-pressed':String(dialog.replyMode === 'lead'),
                disabled:!selectedEntries.length,
                onclick:() => {
                  dialog.replyMode = 'lead'
                  dialog.lead = dialog.selected.has(dialog.lead) ? dialog.lead : (selectedEntries[0]?.[0] || '')
                  dialog.touched.replyMode = true
                  ui.draw()
                }
              },t('lead')))),
          dialog.replyMode === 'lead' && selectedEntries.length > 0 && box('config-block',
            h('label',{class:'field-label',for:'newLead'},t('leadMember')),
            h('select',{id:'newLead',class:'field',value:dialog.lead,
              onchange:e => { dialog.lead = e.target.value; dialog.touched.replyMode = true; ui.draw() }},
              selectedEntries.map(([key, name]) => h('option',{key,value:key},name)))),
          h('fieldset',{class:'reply-mode'},
            h('legend',{},t('executionMode')),
            box('seg-track',
              ['work','discuss'].map(mode => h('button',{
                key:mode, type:'button', 'aria-pressed':String(dialog.executionMode === mode),
                onclick:() => { dialog.executionMode = mode; ui.draw() }
              },t(mode === 'work' ? 'execution_work' : 'execution_discuss'))))),
          h('p',{class:'note'},t('executionHint')),
          h('fieldset',{class:'limits-box',key:'newLimits'},
            h('legend',{},t('limits')),
            h('div',{class:'limits-grid'},
              h('label',{class:'limit-field',for:'newLimitRounds'},
                span('',t('maxRounds')),
                h('input',{id:'newLimitRounds',class:'field',type:'number',min:1,max:50,step:1,
                  value:dialog.limits.maxRounds,oninput:e => editLimit('maxRounds',e.target.value)})),
              h('label',{class:'limit-field',for:'newLimitMessages'},
                span('',t('maxMessages')),
                h('input',{id:'newLimitMessages',class:'field',type:'number',min:1,max:200,step:1,
                  value:dialog.limits.maxMessages,oninput:e => editLimit('maxMessages',e.target.value)})),
              h('label',{class:'limit-field',for:'newLimitTimeout'},
                span('',t('turnTimeout')),
                h('input',{id:'newLimitTimeout',class:'field',type:'number',min:0,max:1440,step:1,
                  value:dialog.limits.turnTimeoutMinutes,oninput:e => editLimit('turnTimeoutMinutes',e.target.value)}))),
            h('p',{class:'note'},t('turnTimeoutHint'))))),
      box('create-col',
        h('section',{class:'create-card create-members',key:'createMembers'},
          box('rowline create-members-head',
            h('label',{class:'field-label grow',for:'search'},t('pickMembers')),
            dialog.selected.size > 0 && span('badge',String(dialog.selected.size))),
          ...invite(ui,run)),
        h('section',{class:'create-card create-memory',key:'createMemory'},
          box('rowline',
            h('label',{class:'field-label grow',for:'newMemory'},t('memory')),
            span('note',dialog.memory.length + '/1500')),
          h('textarea',{id:'newMemory',class:'field',rows:4,maxlength:1500,
            placeholder:t('memoryHint'),value:dialog.memory,
            oninput:e => { dialog.memory = e.target.value; ui.draw() }}))))
    footer = [
      button('scan','reload',() => run({type:'scan'}),'line',ops.attrs('dialog','scan')),
      span('grow'),
      dialog.workspace.trim() && !dialog.projectKey && data.capabilities?.canAddProject !== false &&
        button('addProjectAndCreate','folder',addProjectAndCreate,'line',{
          ...ops.attrs('dialog','add_project_and_create'),
          disabled:ops.attrs('dialog','add_project_and_create').disabled || !limitsValid || leadMissing
        }),
      cancel,
      button('createButton',null,create,'primary',{
        ...ops.attrs('dialog'),disabled:ops.attrs('dialog').disabled || !dialog.name.trim() || !limitsValid || leadMissing
      })
    ]
  } else if (type === 'clear' || type === 'delete') {
    body = h('p',{class:'note'},t(type+'Hint',{name:title(data.room)}) + ' ' + t('late'))
    footer = [cancel,button(type,'trash',() => run({type,confirmed:true},'',true),
      'danger line',ops.attrs('dialog'))]
  } else if (type === 'remove') {
    body = h('p',{class:'note'},t('removeHint',{tag:member.tag}))
    footer = [cancel,button('remove','trash',() => run({type:'remove',key:member.key},'',true),
      'danger line',ops.attrs('dialog'))]
  } else if (type === 'inviteMembers') {
    body = invite(ui,run)
    footer.unshift(button('scan','reload',() => run({type:'scan'}),'line',ops.attrs('dialog','scan')),span('grow'))
  } else if (type === 'leadMember') {
    body = leadMember(ui,run)
  } else body = sharing(ui,run)
  const subtitle = type === 'inviteMembers' && data.room?.id
    ? title(data.room) + ' · ' + t(data.room.people.length === 1 ? 'one_member' : 'members', {n:data.room.people.length})
    : null
  return [
    h('header',{key:'heading'},
      box('dialog-title-wrap grow',
        h('h3',{id:'dialogTitle'},t(type)),
        subtitle && h('small',{class:'clip'},subtitle)),
      button('dismiss','x',closeDialog,'icon')),
    h('div',{key:'body',class:'body'},body),
    h('div',{key:'result','aria-live':'polite'},ops.notice('dialog'),
      ui.error && box('notice bad',reason(ui.error)),
      data.warning && box('notice bad',reason(data.warning))),
    h('div',{key:'footer',class:'foot'},footer)
  ]
}
