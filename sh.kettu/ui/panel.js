import { avatarButton, groupAvatar } from './avatars.js'
import { botAvatar } from './bot-avatar.js'
import { turnDots } from './turn-dots.js'
import { h, span, box, button, icon, toggle } from './dom.js'
import { t, computer, title } from './i18n.js'
import { day, clock, turnStates } from './text.js'
import { modelDisplayName, memberModelPicker } from './model-picker.js'

export { toggle }

function workspaceSourceKey(source) {
  if (source === 'member') return 'workspaceSourceMember'
  if (source === 'room') return 'workspaceSourceRoom'
  if (source === 'project') return 'workspaceSourceProject'
  return 'workspaceSourceDefault'
}

function member(ui, drafts, b, current) {
  const { ops } = ui
  const place = 'member-' + b.key
  // The switch takes effect at once, like every other switch of the page, and answers in a
  // place of its own. Only the role, which is typed, waits for Save.
  const askPlace = 'ask-' + b.key
  const edit = drafts.members.get(b.key)
  function expand() {
    ops.clear(place)
    ops.clear(askPlace)
    if (edit) drafts.members.delete(b.key)
    else drafts.members.set(b.key, {
      role:b.role,
      workspace:b.workspace || '',
      agent:b.agent || '',
      model:b.model || '',
      effort:b.effort || ''
    })
    ui.draw()
  }
  function save() {
    const role = edit.role
    const roleChanged = role.trim() !== b.role
    const wsChanged = !ui.data.room.host && edit.workspace.trim() !== (b.workspace || '')
    const modelChanged = edit.model.trim() !== (b.model || '') ||
      edit.agent.trim() !== (b.agent || '') ||
      (edit.effort || '') !== (b.effort || '')
    if (!roleChanged && !wsChanged && !modelChanged) return expand()
    // One "Saved" under the member is enough.
    ops.clear(askPlace)
    const cmd = (!wsChanged && !modelChanged)
      ? {type:'role', key:b.key, role}
      : {
          type:'member_config', key:b.key,
          ...(roleChanged && {role}),
          ...(wsChanged && {workspace:edit.workspace}),
          ...(modelChanged && {agent:edit.agent.trim() || null, model:edit.model.trim() || null, effort:edit.effort || null})
        }
    const submitted = { ...edit }
    ops.run(place, [cmd], 'saved', () => {
      if (drafts.members.get(b.key) !== edit) return
      const unchanged = ['role','workspace','agent','model','effort'].every(key => edit[key] === submitted[key])
      if (unchanged) drafts.members.delete(b.key)
    })
  }
  function authorize() {
    ops.run(askPlace, [{type:'authorize', key:b.key, on:!b.canAsk}], 'saved')
  }
  const unavailable = b.state === 'offline' || b.state === 'gone'
  const active = !unavailable && current?.tag === b.tag
  const status = active ? t(turnStates(ui.data.round).get(b.tag)) : t(b.state)
  const state = ui.states.get(b.tag)
  const actionName = label => t(label) + ' @' + b.tag
  const resolvedWs = b.resolvedWorkspace
  const effectiveAgent = b.agent || b.resolvedModel?.agent || ''
  const effectiveModel = b.model || b.resolvedModel?.model || ''
  const effectiveModelLabel = modelDisplayName(ui.data.models, effectiveModel, effectiveAgent)
  return h('section',{key:b.key,class:'member' + (edit ? ' open' : '')},
    avatarButton(ui,b,state,status),
    box('grow',
      box('rowline',h('b',{class:'clip',title:b.name},b.name),state === 'working' && turnDots,
        // An icon keeps its width in every language, so the name beside a status badge stays readable.
        b.key === ui.data.room.lead &&
          h('span',{class:'badge lead',role:'img',title:t('lead'),'aria-label':t('lead')},icon('route',12)),
        effectiveModel && span('badge clip',effectiveModelLabel),
        unavailable ? span('badge clip',status) : active && span('badge attn clip',status)),
      h('small',{class:'clip',title:'@' + b.tag + ' · ' + computer(b)},'@' + b.tag + ' · ' + computer(b))),
    box('rowline member-tools',
      button('reply','at',() => ui.mention(b.tag),'sm icon',{'aria-label':actionName('reply')}),
      button('more','more',expand,'sm icon',{'aria-label':actionName('more'),'aria-expanded':String(!!edit)})),
    !edit && b.role && box('role',b.role),
    edit && h('div',{class:'edit',key:'edit'},
      box('member-subcard',
        box('config-block',
          h('label',{class:'field-label'},t('memberRole')),
          h('input',{class:'field', maxlength:140, placeholder:t('role'), 'aria-label':t('role'), value:edit.role,
            oninput:e => { edit.role = e.target.value }})),
        !ui.data.room.host && box('config-block',
          h('label',{class:'field-label'},t('memberWorkspace')),
          h('input',{class:'field', maxlength:1024, placeholder:t('memberWorkspacePlaceholder'),
            'aria-label':t('memberWorkspace'), value:edit.workspace,
            oninput:e => { edit.workspace = e.target.value }}),
          resolvedWs && h('p',{class:'note ws-pill',title:resolvedWs.path || ''},
            icon('folder',12),
            span('ws-pill-label', t(workspaceSourceKey(resolvedWs.source)) + (resolvedWs.path ? ' ·' : '')),
            resolvedWs.path && span('ws-path-viewport',
              span('ws-path-track', resolvedWs.path))),
          b.host !== 'local' && h('p',{class:'note'},t('remoteWorkspaceHint')))),
      box('member-picker-wrap',
        memberModelPicker(ui, edit, b),
        h('p',{class:'note kmp-scope-note'},t(b.host !== 'local' || !ui.data.capabilities?.canDriveSessions ? 'modelRemoteHint' : 'modelScopeHint'))),
      box('member-toggle-card',
        box('grow',
          h('div',{class:'toggle-title'},t('askToggle')),
          h('p',{class:'note'},t('askHint'))),
        toggle(t('askToggle'),b.canAsk,authorize,ops.attrs(askPlace))),
      box('rowline wrap member-edit-foot',
        button('remove','trash',e => ui.openDialog('remove',e.currentTarget,b),'danger sm line'),
        span('grow'),button('cancel',null,expand,'sm line'),
        button('save',null,save,'primary sm',ops.attrs(place)))),
    ops.notice(place), ops.notice(askPlace))
}

function members(ui, draft) {
  const { ops, data:{room, round, projects = [], capabilities = {}} } = ui
  const lead = room.people.find(b => b.key === room.lead)
  const currentLimits = room.limits || { maxRounds: 3, maxMessages: 10, turnTimeoutMinutes: 10 }
  const limitDraft = draft.limits || {
    maxRounds: String(currentLimits.maxRounds),
    maxMessages: String(currentLimits.maxMessages),
    turnTimeoutMinutes: String(currentLimits.turnTimeoutMinutes)
  }
  const parseLimit = (raw, min, max) => {
    const s = String(raw ?? '').trim()
    if (!/^\d+$/.test(s)) return null
    const n = Number(s)
    return Number.isSafeInteger(n) && n >= min && n <= max ? n : null
  }
  const parsedLimits = {
    maxRounds: parseLimit(limitDraft.maxRounds, 1, 50),
    maxMessages: parseLimit(limitDraft.maxMessages, 1, 200),
    turnTimeoutMinutes: parseLimit(limitDraft.turnTimeoutMinutes, 0, 1440)
  }
  const limitsValid = parsedLimits.maxRounds != null && parsedLimits.maxMessages != null && parsedLimits.turnTimeoutMinutes != null
  const limitsChanged = limitsValid && (
    parsedLimits.maxRounds !== currentLimits.maxRounds ||
    parsedLimits.maxMessages !== currentLimits.maxMessages ||
    parsedLimits.turnTimeoutMinutes !== currentLimits.turnTimeoutMinutes
  )
  function editLimit(field, value) {
    draft.limits = { ...limitDraft, [field]: value }
    ui.draw()
  }
  function saveLimits() {
    if (!limitsChanged) return
    const payload = { ...parsedLimits }
    ops.run('limits', [{ type: 'room_limits', limits: payload }], 'saved', () => {
      delete draft.limits
    })
  }
  function rename() {
    const name = draft.title
    if (name == null || title(room) === name.trim()) return
    ops.run('rename',[{type:'rename', title:name}],'saved',() => {
      if (draft.title === name) delete draft.title
    })
  }
  const projectKey = draft.projectKey !== undefined ? draft.projectKey : (room.project?.key || '')
  const workspace = draft.workspace !== undefined ? draft.workspace : (room.workspace || '')
  const wsDirty = projectKey !== (room.project?.key || '') || workspace.trim() !== (room.workspace || '')
  function saveWorkspace() {
    if (!wsDirty) return
    const nextProjectKey = projectKey || null
    const nextWorkspace = workspace
    ops.run('workspace',[{type:'room_workspace', projectKey:nextProjectKey, workspace:nextWorkspace}],'saved',() => {
      if (draft.projectKey === projectKey) delete draft.projectKey
      if (draft.workspace === workspace) delete draft.workspace
    })
  }
  const projectList = [...projects]
  if (room.project && !projectList.some(p => p.key === room.project.key)) projectList.unshift(room.project)
  return h('section',{class:'pane',id:'membersPane',hidden:ui.tab !== 'people'},
    box('settings-stack',
      h('section',{class:'settings-section members-card',key:'membersSection'},
        h('h4',{},span('grow',t('people') + ' · ' + room.people.length),
          button('invite','plus',e => ui.openDialog('inviteMembers',e.currentTarget),'primary sm',{id:'invite'})),
        h('div',{key:'members',class:'member-list'},room.people.map(b => member(ui,draft,b,round?.current)))),
      box('settings-col',
        h('section',{class:'settings-section',key:'groupSettingsSection'},
          h('h4',{},span('grow',t('settings')),
            !room.host && button('groupAvatar',null,e => ui.openDialog('groupAvatar',e.currentTarget),'line sm',{id:'editGroupAvatar'})),
          h('div',{class:'config-block',key:'renameBlock'},
            h('label',{class:'field-label',for:'groupName'},t('groupName')),
            h('div',{class:'rowline',key:'rename'},
              h('input',{class:'field grow',id:'groupName',maxlength:32,'aria-label':t('groupName'),
                placeholder:t('groupName'),value:draft.title ?? title(room),
                oninput:e => { draft.title = e.target.value; ui.draw() },
                onkeydown:e => { if (!e.isComposing && e.key === 'Enter') rename() }}),
              button('rename',null,rename,'line',{id:'rename', ...ops.attrs('rename'),
                disabled:ops.attrs('rename').disabled || (draft.title ?? title(room)).trim() === title(room)}))),
          ops.notice('rename'),
          !room.host && h('div',{class:'config-block',key:'roomWorkspace'},
            h('label',{class:'field-label',for:'roomProject'},t('bindProject')),
            h('select',{id:'roomProject',class:'field',value:projectKey,
              onchange:e => { draft.projectKey = e.target.value; ui.draw() }},
              h('option',{value:''},t('noProject')),
              projectList.map(p => h('option',{key:p.key,value:p.key},p.name + (p.path ? ' · ' + p.path : '')))),
            h('label',{class:'field-label',for:'roomWorkspace'},t('groupWorkspace')),
            h('div',{class:'rowline'},
              h('input',{id:'roomWorkspace',class:'field grow',maxlength:1024,
                placeholder:room.project?.path || t('workspacePlaceholder'),
                'aria-label':t('groupWorkspace'),value:workspace,
                oninput:e => { draft.workspace = e.target.value; ui.draw() },
                onkeydown:e => { if (!e.isComposing && e.key === 'Enter') saveWorkspace() }}),
              button('save',null,saveWorkspace,'line',{id:'saveWorkspace', ...ops.attrs('workspace'),
                disabled:ops.attrs('workspace').disabled || !wsDirty})),
            capabilities.canReadProjectPaths === false && h('p',{class:'note'},t('projectsPermissionHint'))),
          !room.host && ops.notice('workspace')),
        h('section',{class:'settings-section rules-card',key:'rulesSection'},
          h('fieldset',{class:'reply-mode'},
            h('legend',{},t('replyMode')),
            box('seg-track',
              ['auto','all','mention'].map(mode => h('button',{
                key:mode,'aria-pressed':String(!lead && mode === (room.replyMode || 'auto')),
                ...ops.attrs('mode',mode),onclick:() => ops.run('mode',[{type:'mode',mode}],'')
              },t(mode === 'mention' ? 'only' : mode))),
              // One member answers instead. Choosing any mode above ends it.
              h('button',{
                key:'lead',id:'leadMode',class:'clip','aria-pressed':String(!!lead),'aria-haspopup':'dialog',
                disabled:ops.attrs('mode').disabled || !room.people.length,
                onclick:e => ui.openDialog('leadMember',e.currentTarget)
              },lead ? t('leadTag',{tag:lead.tag}) : t('lead')))),
          ops.notice('mode'),
          !room.host && h('fieldset',{class:'reply-mode'},
            h('legend',{},t('executionMode')),
            box('seg-track',
              ['work','discuss'].map(mode => h('button',{
                key:mode,'aria-pressed':String((room.executionMode || 'discuss') === mode),
                ...ops.attrs('room_execution',mode),
                onclick:() => ops.run('room_execution',[{type:'room_execution',executionMode:mode}],'saved')
              },t(mode === 'work' ? 'execution_work' : 'execution_discuss'))))),
          !room.host && h('p',{class:'note'},t('executionHint')),
          !room.host && Array.isArray(ui.data.mcpServers) && ui.data.mcpServers.some(s => s.enabled) &&
            h('p',{class:'note mcp-note'},t('mcpOverview',{list:ui.data.mcpServers.filter(s => s.enabled).map(s => s.name).slice(0,8).join(', ')})),
          ops.notice('room_execution'),
          h('fieldset',{class:'limits-box',key:'limits'},
            h('legend',{},t('limits')),
            h('div',{class:'limits-grid'},
              h('label',{class:'limit-field',for:'limitRounds'},
                span('',t('maxRounds')),
                h('input',{id:'limitRounds',class:'field',type:'number',min:1,max:50,step:1,
                  value:limitDraft.maxRounds,oninput:e => editLimit('maxRounds',e.target.value)})),
              h('label',{class:'limit-field',for:'limitMessages'},
                span('',t('maxMessages')),
                h('input',{id:'limitMessages',class:'field',type:'number',min:1,max:200,step:1,
                  value:limitDraft.maxMessages,oninput:e => editLimit('maxMessages',e.target.value)})),
              h('label',{class:'limit-field',for:'limitTimeout'},
                span('',t('turnTimeout')),
                h('input',{id:'limitTimeout',class:'field',type:'number',min:0,max:1440,step:1,
                  value:limitDraft.turnTimeoutMinutes,oninput:e => editLimit('turnTimeoutMinutes',e.target.value)}))),
            box('rowline limits-foot',
              h('p',{class:'note grow'},t('turnTimeoutHint')),
              button('save',null,saveLimits,'primary sm',{id:'saveLimits',...ops.attrs('limits'),
                disabled:ops.attrs('limits').disabled || !limitsChanged}))),
          ops.notice('limits')),
        h('section',{class:'settings-section danger-zone',key:'dangerSection'},
          box('rowline wrap', ...['clear','delete'].map(type =>
            button(type,'trash',e => ui.openDialog(type,e.currentTarget),'danger sm line',{
              id:type,disabled:type === 'clear' && !room.log.length
            })))))))
}

function memory(ui, draft) {
  const {ops, data:{room}} = ui
  const text = draft.memory ?? room.memory
  const at = room.memoryAt
  function save() {
    ops.run('memory',[{type:'memory', text}],'saved',() => {
      if (draft.memory === text) delete draft.memory
    })
  }
  return h('section',{class:'pane',id:'memoryPane',hidden:ui.tab !== 'memory'},
    h('section',{class:'settings-section memory-card'},
      h('p',{class:'note'},t('memoryHint')),
      h('textarea',{id:'memo',class:'field',rows:14,maxlength:1500,'aria-label':t('memory'),value:text,
        oninput:e => { draft.memory = e.target.value; ui.draw() }}),
      box('rowline wrap',
        span('note grow',at && t('savedAt',{time:t(...day(at)) + ' ' + clock(at)})),
        span('note',text.length + '/1500'),
        button('save',null,save,'primary sm',{id:'saveMemory', ...ops.attrs('memory'),
          disabled:ops.attrs('memory').disabled || text.trim() === room.memory})),
      ops.notice('memory'),
      box('sep'), h('p',{class:'note'},t('memoryCaution'))))
}

export function infoPanel(ui) {
  const drafts = new Map()
  return function panel() {
    if (!ui.info || ui.data.room.away) return null
    const {room} = ui.data
    const id = room.id
    if (!drafts.has(id)) drafts.set(id,{members:new Map()})
    const draft = drafts.get(id)
    function tab(key) {
      return h('button',{role:'tab','aria-selected':String(ui.tab === key),
        onclick:() => { ui.tab = key; ui.draw() }},t(key))
    }
    return h('div',{id:'info',class:'info settings-modal',role:'dialog','aria-modal':'true','aria-labelledby':'settingsTitle'},
      box('top settings-top',
        box('settings-head-lead',
          botAvatar({name:title(room),avatar:groupAvatar(room)},28),
          box('grow',
            h('h3',{id:'settingsTitle',class:'settings-title'},t('settings')),
            h('small',{class:'clip'},title(room)))),
        h('div',{class:'tabs',role:'tablist'},tab('people'),tab('memory')),
        box('settings-head-end',
          button('dismiss','x',() => ui.closeSide(),'icon line',{id:'closeInfo'}))),
      members(ui,draft), memory(ui,draft))
  }
}
