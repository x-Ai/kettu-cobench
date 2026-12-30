import { dotClock } from './turn-dots.js'

export function expression(bot, current) {
  if (bot.state === 'gone') return 'paused'
  if (bot.state === 'offline' || current?.tag !== bot.tag) return 'idle'
  if (current.state === 'needs') return 'needs'
  if (current.state === 'sending' || current.state === 'working') return 'working'
  return 'idle'
}

// Remember the transition, not just round.done: a Bot can be asked again in the same round.
export function avatarStates(draw) {
  const states = new Map()
  const timers = new Map()
  let group, seq

  function cancel(tag) {
    clearTimeout(timers.get(tag))
    timers.delete(tag)
  }
  function update({room, round, done}) {
    if (room.id !== group) {
      for (const tag of timers.keys()) cancel(tag)
      states.clear()
      group = room.id
      seq = room.seq
    }
    const events = room.log.filter(m => m.id > seq && m.kind === 'system')
    const stopped = done === 'stop' ||
      events.some(m => ['stopped','members_changed','help_disabled'].includes(m.e))
    const failed = new Set(events.filter(m => m.e === 'unfinished').map(m => m.a?.tag))
    const tags = new Set(room.people.map(b => b.tag))
    for (const tag of states.keys()) {
      if (!tags.has(tag)) {
        cancel(tag)
        states.delete(tag)
      }
    }
    for (const bot of room.people) {
      const {tag} = bot
      const next = expression(bot, round?.current)
      const interrupted = stopped || failed.has(tag) || round?.failed?.includes(tag)
      if (next !== 'idle' || bot.state === 'offline' || round?.current?.tag === tag || interrupted) {
        cancel(tag)
      } else if (states.get(tag) === 'working') {
        timers.set(tag, setTimeout(() => {
          timers.delete(tag)
          states.set(tag,'idle')
          draw()
        }, 1800))
      }
      states.set(tag, timers.has(tag) ? 'done' : next)
    }
    seq = room.seq
  }
  return {states, update}
}

// Observe new elements once. Existing figures retain their phase across script pushes.
export function observeMotion() {
  const dots = dotClock()
  const watched = new Set()
  const observer = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (!watched.has(target)) continue
      if (target.hasAttribute('data-turn-dots')) dots(target, isIntersecting)
      else target.toggleAttribute('data-rest', !isIntersecting)
    }
  })
  function visibility() {
    document.documentElement.toggleAttribute('data-page-hidden', document.hidden)
  }
  visibility()
  document.addEventListener('visibilitychange', visibility)
  return () => {
    for (const node of watched) {
      if (node.isConnected) continue
      observer.unobserve(node)
      watched.delete(node)
      if (node.hasAttribute('data-turn-dots')) dots(node,false)
    }
    for (const node of document.querySelectorAll('.kbf:not([data-quiet]), [data-turn-dots]')) {
      if (watched.has(node)) continue
      watched.add(node)
      if (node.classList.contains('kbf')) node.setAttribute('data-rest','')
      observer.observe(node)
    }
  }
}
