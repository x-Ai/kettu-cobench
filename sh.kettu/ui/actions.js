import { reason, t } from './i18n.js'
import { h } from './vdom.js'

// A frame can be waiting behind both a catalog lookup and a roster sync.
export const ACK_MS = 30000

// Only one settings operation can be acknowledged at a time. Sends have client IDs
// and are tracked independently. Several operations given together go one after the other.
export function operations(ui) {
  let job
  let sequence = 0
  const page = Math.random().toString(36).slice(2)
  const feedback = new Map()
  const address = place => [ui.data?.room.id, place].join('/')

  function finish(error, notice) {
    const current = job
    clearTimeout(current.timer)
    job = null
    const textKey = notice || current.success
    if (error || textKey) {
      const entry = {error, success:textKey, warn:!!notice && !error}
      feedback.set(current.address, entry)
      if (!error && !notice) setTimeout(() => {
        if (feedback.get(current.address) !== entry) return
        feedback.delete(current.address)
        ui.draw()
      }, 3000)
    }
    if (error && current.place !== 'dialog' && ui.dialog) ui.error = error
    if (!error) current.complete?.()
  }

  function advance() {
    const command = job.commands.shift()
    job.command = command
    job.opId = ui.data.receipts ? page + '-' + (++sequence) : null
    job.timer = setTimeout(() => {
      finish({code:'noAck'})
      ui.draw()
    }, ACK_MS)
    try {
      kettu.postMessage({...command, room:job.room, ...(job.opId && {opId:job.opId})})
    } catch {
      finish({code:'unexpected'})
    }
  }

  function run(place, commands, success = 'updated', complete) {
    if (job) return
    if (place === 'dialog') ui.error = null
    job = {place, address:address(place), commands, success, complete, room:ui.data.room.id}
    feedback.delete(job.address)
    advance()
    ui.draw()
  }

  /** @param {import('../../types/groups').PageReceipt & {room?: {id:string}}} msg */
  function receive(msg) {
    // A late reply or another window's save can update the room, but cannot
    // close the editor or start the next command in this window.
    if (msg.opId && msg.opId !== job?.opId) return true
    if (job?.opId && !msg.opId && !msg.sync) return false
    if (msg.sync && msg.warning?.code !== 'bots_unavailable') {
      for (const place of ['refresh','dialog']) {
        const key = address(place)
        if (feedback.get(key)?.error?.code === 'bots_unavailable') feedback.delete(key)
      }
    }
    if (!job || msg.sync || msg.accepted || msg.error?.client != null) return false
    const {type, id} = job.command
    const refresh = type === 'open' || type === 'scan'
    const matches = msg.refreshNeeded || (type === 'pick' ? msg.room?.id === id :
      refresh ? msg.room && !msg.done : msg.done === type)
    if (!msg.error && !matches) return false
    const error = msg.error || (refresh && msg.warning?.code !== 'page_compact' && msg.warning)
    clearTimeout(job.timer)
    if (!error && job.commands.length) advance()
    else finish(error, msg.notice)
    return true
  }

  function notice(place) {
    const entry = feedback.get(address(place))
    if (job?.address === address(place) && place === 'refresh') {
      return h('p', {key:'refreshing', class:'notice', role:'status'}, t('progress'))
    }
    if (!entry || (entry.error && entry.error.code === ui.data.warning?.code)) return null
    return h('p', {key:'notice-' + place, class:'notice ' + (entry.error ? 'bad' : entry.warn ? 'warn' : ''), role:'status'},
      entry.error ? reason(entry.error) : t(entry.success))
  }
  function attrs(place, target) {
    const cmd = job?.command
    const waiting = job?.address === address(place) &&
      (!target || target === (cmd.key || cmd.id || cmd.type))
    return {disabled:!!job, 'aria-busy':String(waiting)}
  }
  return {run, receive, notice, attrs, clear:place => feedback.delete(address(place))}
}
