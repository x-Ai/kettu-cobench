// Adapted from Kettu's composer/speed.tsx and usage-popover.tsx (AGPL-3.0-only).
import { box, h, icon, render, span } from './dom.js'
import { t } from './i18n.js'
import { formatEffortLabel, harnessMark, modelVendorMark, parseModelDisplay } from './model-picker.js'

const fields = ['model','effort','source']
const defaultIndicators = ['context','quota','reset']
const valid = n => Number.isFinite(n) && n >= 0
const measure = n => String(Math.round(n * 10) / 10)
const percent = share => Math.min(100,Math.round(share * 100)) + '%'
function quotaText(quota, prefs) {
  const used = Math.round(quota.used)
  return t(prefs?.limits === 'left' ? 'quotaLeft' : 'quotaUsed',{n:prefs?.limits === 'left' ? 100 - used : used})
}
const seconds = ms => t('speedSeconds',{n:measure(ms / 1000)})
const speedGlyph = () => h('svg',{width:13,height:13,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.8,'stroke-linecap':'round','aria-hidden':true},
  h('path',{d:'M2 13a10 10 0 0 1 20 0M12 3v2M2 13h2m16 0h2M12 10v5m3 3a3 3 0 1 1-6 0 3 3 0 0 1 6 0'}))
const cacheGlyph = () => h('svg',{width:13,height:13,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.8,'stroke-linecap':'round','aria-hidden':true},
  h('path',{d:'M2 12q0-9 4-9h12q4 0 4 9T18 21H6q-4 0-4-9ZM2 12h20M7 7.5h.2M7 16.5h.2M12 7.5h5M12 16.5h5'}))

export function modelParts(catalog, row, person, prefs) {
  const resolved = person?.resolvedModel
  const agentId = row.agent || resolved?.agent || person?.agent
  const agent = catalog?.agents?.find(a => a.id === agentId) || {id:agentId}
  const id = row.model || resolved?.model || person?.model || ''
  const entry = agent.models?.find(m => m.id === id) || catalog?.providers?.flatMap(p => p.models || []).find(m => m.id === id)
  const model = parseModelDisplay(entry || id)
  const effort = row.effort || (!row.agent && (resolved?.effort || person?.effort))
  const config = prefs?.modelLine
  const label = entry?.name || id
  const namedSource = label.split(' · ')
  const upstream = namedSource.length > 1 && namedSource[0].includes('/') ? namedSource.slice(1).join(' · ') : ''
  const gateway = id.includes('/') ? id.split('/')[0] : ''
  const source = upstream && config?.source === 'full' ? [gateway,upstream].filter(Boolean).join(' · ')
    : upstream || (config?.source === 'full' ? model.subtitle : model.subtitle.split(' · ').at(-1))
  const values = {model:model.title, effort:effort && formatEffortLabel(effort),source}
  const order = [...new Set([...(config?.order || []), ...fields])]
  const parts = order.filter(key => fields.includes(key) && values[key] && (key === 'model' || !config?.hidden?.includes(key)))
  return {id, agent, parts, values, full:entry?.name || id}
}

export function cacheHit(counts) {
  if (!valid(counts?.input) || !valid(counts.cacheRead)) return null
  const total = counts.input + counts.cacheRead + (counts.cacheWrite || 0)
  return total > 0 ? counts.cacheRead / total : null
}
function compact(n, prefs) {
  if (!valid(n)) return '—'
  const zh = /^zh/i.test(kettu.locale) && prefs?.tokenUnit !== 'kmb'
  /** @type {[number,string][]} */
  const units = zh ? [[1e8,'亿'],[1e4,'万']] : [[1e9,'B'],[1e6,'M'],[1e3,'K']]
  for (const [scale, suffix] of units) if (n >= scale) return measure(n / scale) + suffix
  return n.toLocaleString('en-US')
}
function contextInfo(context) {
  if (!valid(context?.used) || !valid(context.size) || !context.size) return null
  const share = context.used / context.size
  const level = Math.round(share * 100)
  return {share, level:level >= 95 ? 'full' : level >= 80 ? 'high' : level >= 50 ? 'mid' : 'ok'}
}
function usageBlock(key, counts, prefs) {
  if (!counts) return null
  const input = valid(counts.input) ? counts.input + (counts.cacheRead || 0) + (counts.cacheWrite || 0) : null
  const output = valid(counts.output) ? counts.output + (counts.thought || 0) : null
  const total = counts.total ?? (input != null && output != null ? input + output : null)
  const hit = cacheHit(counts)
  const figure = (name, value) => h('div',{},h('dt',{},t(name)),h('dd',{},value))
  return box('kettu-ctx__block',
    box('kettu-ctx__block-head',span('',t(key)),span('',valid(total) ? compact(total,prefs) + ' tokens' : '—')),
    h('dl',{class:'kettu-ctx__figures'},figure('ctxInput',compact(input,prefs)),figure('ctxOutput',compact(output,prefs)),
      figure('ctxCache',hit == null ? '—' : percent(hit))))
}

export function contextPanel(usage, model, prefs, focus) {
  const {context, quota, tokens, lastRequest, turn} = usage
  const info = contextInfo(context)
  const short = n => compact(n,prefs)
  return box('kettu-ctx',
    h('div',{class:'kettu-ctx__main','data-level':info?.level},
      box('kettu-ctx__head',span('kettu-ctx__title',t(context ? 'ctxTitle' : 'ctxUsage')),
        model.id && h('span',{class:'kettu-ctx__model',title:model.full},modelVendorMark(model.id,model.full,model.agent.id,13),span('',model.full))),
      info && box('kettu-ctx__bar',h('i',{class:'kettu-ctx__seg','data-kind':'used',style:`width:${Math.min(100,info.share * 100)}%`})),
      context && box('kettu-ctx__metrics',span('kettu-ctx__stat',info && span('kettu-ctx__percent',percent(info.share)),
        info && ' · ', short(context.used), info ? ' / ' + short(context.size) : ' tokens'),
        info && span('ctx-left',t(info.share >= .8 ? 'ctxLow' : 'ctxLeft',{n:short(Math.max(0,context.size - context.used))})))),
    (tokens || turn || lastRequest) && box('kettu-ctx__usage',usageBlock('ctxSession',tokens,prefs),usageBlock('ctxTurn',turn,prefs),usageBlock('ctxLast',lastRequest,prefs)),
    quota && box('ctx-row',span('',quota.label || t('ctxQuota')),span('',quotaText(quota,prefs))),
    quota?.resetsAt && box('ctx-row',span('',t('ctxReset')),span('',new Date(quota.resetsAt).toLocaleString(kettu.locale))),
    focus && h('button',{class:'ctx-row ctx-open',type:'button',onclick:focus},icon('open',14),t('ctxOpen'),icon('chevron',14)))
}

export function speedPanel(speed) {
  const {last, firstToken, rate} = speed
  const recent = speed.recent.slice(-12)
  const turn = speed.scope === 'turn'
  const peak = Math.max(1,turn ? rate : 0,...recent.map(s => s.rate)) * (recent.length < 4 ? 1.8 : 1.12)
  const average = turn && recent.length > 1
  const wait = last.firstTokenMs
  const generate = Math.max(0,last.ms - (wait || 0))
  const detail = (part, label, ms) => span('',h('i',{class:'kettu-speed__swatch','data-part':part}),t(label),h('b',{},seconds(ms)))
  const row = (key, value) => [h('dt',{},t(key)),h('dd',{},value)]
  return box('kettu-speed',
    box('kettu-speed__head',h('b',{},t('outputSpeed')),h('span',{class:'kettu-speed__info',title:t('speedExplain'),tabindex:0,'aria-label':t('speedExplain')},'ⓘ')),
    span('kettu-speed__big',h('strong',{},speed.approx && '~',measure(rate)),'tok/s'),
    span('kettu-speed__basis',t(turn ? 'turnSpeed' : 'latestSpeed',{n:speed.requests,tokens:speed.tokens.toLocaleString('en-US')})),
    box('kettu-speed__plot',box('kettu-speed__bars',Array.from({length:12},(_,i) => {
      const s = recent[i]
      return s ? h('i',{style:`--h:${s.rate * 100 / peak}%`,'data-on':i === recent.length - 1,
        title:measure(s.rate)+' tok/s'+(valid(s.tokens) ? ' · '+s.tokens+' tokens' : '')}) : h('i',{'data-empty':true})
    })),average && h('span',{class:'kettu-speed__avg',style:`--y:${rate * 100 / peak}%`})),
    span('kettu-speed__caption',span('',t('recentSpeed',{n:recent.length})),average && span('kettu-speed__legend',t('averageSpeed'))),
    box('kettu-speed__section',box('kettu-speed__section-head',span('',t('lastSpeed')),span('',last.tokens+' tokens · '+seconds(last.ms))),
      box('kettu-speed__split',valid(wait) && h('i',{'data-part':'wait',style:`flex-grow:${wait}`}),h('i',{'data-part':'generate',style:`flex-grow:${generate}`})),
      valid(wait) && box('kettu-speed__parts',detail('wait','speedWait',wait),detail('generate','speedGenerate',generate)),
      valid(last.generationRate) && h('dl',{class:'kettu-speed__rows'},row('speedOnly',measure(last.generationRate)+' tok/s'))),
    firstToken?.requests > 0 && h('dl',{class:'kettu-speed__rows','data-foot':true},
      row('meanWait',t('speedTimes',{time:seconds(firstToken.ms / firstToken.requests),n:firstToken.requests}))))
}

// Use the top layer so the transcript's scrollport never clips a reading.
let popup
// Leave time to cross the gap between the trigger and the top-layer panel.
function keepOpen() {
  if (popup) clearTimeout(popup.closeTimer)
}
function leave(e) {
  const current = popup
  if (!current || e.pointerType === 'touch' || (e.currentTarget !== current.anchor && e.currentTarget !== current.node)) return
  keepOpen()
  current.closeTimer = setTimeout(() => {
    if (popup === current) dismiss()
  }, 150)
}
function dismiss() {
  if (!popup) return
  keepOpen()
  const {node, anchor, place} = popup
  popup = null
  anchor.setAttribute('aria-expanded','false')
  window.removeEventListener('resize',place)
  document.removeEventListener('scroll',place,true)
  node.remove()
}
function show(anchor, kind, label, ui, row, person, token, activation) {
  if (popup?.anchor === anchor && popup.node.matches(':popover-open')) {
    keepOpen()
    if (activation === 'keyboard') popup.node.focus({preventScroll:true})
    return
  }
  dismiss()
  const node = document.createElement('div')
  node.className = 'kettu-pop reading-pop ' + kind
  node.setAttribute('popover','auto')
  node.setAttribute('role','dialog')
  node.setAttribute('aria-label',label)
  node.tabIndex = -1
  const place = () => {
    const rect = anchor.getBoundingClientRect()
    const rail = anchor.closest('#log')?.getBoundingClientRect()
    if (!anchor.isConnected || rect.bottom < (rail?.top || 0) || rect.top > (rail?.bottom || innerHeight)) return dismiss()
    const above = rect.top - 8, below = innerHeight - rect.bottom - 8
    const up = above >= node.offsetHeight || above > below
    node.style.left = Math.max(6,Math.min(rect.right - node.offsetWidth,innerWidth - node.offsetWidth - 6))+'px'
    node.style.top = Math.max(6,Math.min(up ? above - node.offsetHeight : rect.bottom + 8,innerHeight - node.offsetHeight - 6))+'px'
  }
  popup = {anchor,node,place,kind,person,token,id:row.id,tag:row.tag,room:ui.data.room.id}
  document.body.append(node)
  node.addEventListener('pointerenter',keepOpen)
  node.addEventListener('pointerleave',leave)
  node.addEventListener('toggle',() => { if (popup?.node === node && !node.matches(':popover-open')) dismiss() })
  node.addEventListener('keydown',e => {
    if (e.key === 'Escape') { e.preventDefault(); dismiss(); anchor.focus({preventScroll:true}) }
  })
  anchor.setAttribute('aria-expanded','true')
  node.showPopover()
  syncReadingPopup(ui)
  if (popup?.node !== node) return
  if (activation === 'keyboard') node.focus({preventScroll:true})
  window.addEventListener('resize',place)
  document.addEventListener('scroll',place,true)
}
export function syncReadingPopup(ui) {
  if (!popup) return
  const {room, round, models} = ui.data
  const {anchor,node,place,kind,person,token,id,tag} = popup
  const row = token ? round?.token === token && round.current : room.log.find(m => m.id === id)
  if (room.id !== popup.room || ui.dialog || ui.info || ui.rail || !anchor.isConnected || row?.tag !== tag || !row?.usage ||
      (kind === 'speed' && !row.usage.speed)) return dismiss()
  const focus = row.sid && !room.away ? () => {
    dismiss()
    kettu.postMessage(token ? {type:'focus',room:room.id,token} : {type:'focus',room:room.id,id})
  } : null
  render(node,[kind === 'speed' ? speedPanel(row.usage.speed) : contextPanel(row.usage,modelParts(models,row,person,ui.composerPrefs),ui.composerPrefs,focus)])
  place()
}

export function botReadings(ui, row, person, token = '') {
  const prefs = ui.composerPrefs
  const model = modelParts(ui.data.models,row,person,prefs)
  const {id,agent,parts,values,full} = model
  const usage = row.usage || {}
  const {speed,context,lastRequest,quota,turn} = usage
  const total = context?.used ?? usage.tokens?.total ?? (turn && valid(turn.input) && valid(turn.output)
    ? turn.input + turn.output + (turn.thought || 0) + (turn.cacheRead || 0) + (turn.cacheWrite || 0) : null)
  const visible = prefs?.indicators ?? defaultIndicators
  const info = contextInfo(context)
  const hit = cacheHit(lastRequest)
  const speedText = speed && (speed.approx ? '~' : '') + measure(speed.rate)
  const hasContext = context || lastRequest || usage.tokens || usage.turn || quota
  const trigger = (kind, cls, label, content) => h('button',{
    key:cls,type:'button',class:cls,'aria-label':label,'aria-expanded':'false','aria-haspopup':'dialog',
    onpointerenter:e => {
      if (e.pointerType === 'mouse' && !e.buttons) show(e.currentTarget,kind,label,ui,row,person,token,'hover')
    },
    onpointerleave:leave,
    onclick:e => show(e.currentTarget,kind,label,ui,row,person,token,e.detail === 0 ? 'keyboard' : 'pointer')
  },content)
  const line = [agent.id && harnessMark(agent,14),parts.map((key,i) => span('model-'+key,
    i && key === 'source' ? '· ' : '',values[key]))]
  const modelLabel = [full,values.effort].filter(Boolean).join(' · ')
  const meter = [
    visible.includes('cacheHit') && hit != null && span('tray-reading',cacheGlyph(),percent(hit)),
    visible.includes('context') && info && h('span',{class:'tray-reading ctx-ring','data-level':info.level},
      h('i',{style:`--share:${Math.min(1,info.share)*100}%`}),percent(info.share)),
    visible.includes('context') && !info && valid(total) && span('tray-reading',icon('note',13),compact(total,prefs)+' tokens')
  ].filter(Boolean)
  const plan = quota && [visible.includes('quota') && quotaText(quota,prefs),
    visible.includes('reset') && quota.resetsAt && new Date(quota.resetsAt).toLocaleTimeString(kettu.locale,{hour:'2-digit',minute:'2-digit'})].filter(Boolean)
  const meterLabel = [visible.includes('cacheHit') && hit != null && t('ctxCache')+' '+percent(hit),
    visible.includes('context') && (info ? t('ctxTitle')+' '+percent(info.share) : valid(total) && t('ctxUsage')+' '+compact(total,prefs)+' tokens')].filter(Boolean).join(' · ')
  return [id && (hasContext ? trigger('context','model-line',modelLabel,line) : h('span',{class:'model-line',title:modelLabel},line)),
    speed && trigger('speed','tray-link tray-speed',t('outputSpeed')+' · '+speedText+' tok/s',[speedGlyph(),speedText,span('tray-unit','tok/s')]),
    plan?.length > 0 && trigger('context','tray-link tray-quota',t('ctxQuota')+' · '+plan.join(' · '),[icon('clock',12),plan.join(' · ')]),
    meter.length > 0 && trigger('context','tray-link tray-context',meterLabel,meter)]
}
