// Keep the script's ASCII handle boundaries, including the email exclusions.
function* handleMatches(text) {
  let end = -1
  for (const match of text.matchAll(/[@＠]([a-z0-9][a-z0-9_-]*)/gi)) {
    // Allow @ada@ben only when the preceding token was itself a mention.
    if (match.index !== end && /[a-z0-9_.+%-]/i.test(text[match.index - 1] || '')) continue
    end = match.index + match[0].length
    yield match
  }
}

export function recipients(value, people) {
  const text = value.trim().slice(0, 1800)
  const tags = [...new Set(Array.from(handleMatches(text), m => m[1].toLowerCase()))]
  if (tags.includes('all') || /[@＠]所有人/.test(text)) {
    return {mode:'all', tags:people.map(b => b.tag)}
  }
  const unknown = tags.find(tag => !people.some(b => b.tag === tag))
  if (unknown) return {error:{code:'unknown_tag', a:{tag:unknown}}}
  if (!tags.length && /(?:^|\s)[@＠]/.test(text)) return {error:{code:'invalid_mention', a:{}}}
  return {mode:tags.length ? 'mention' : 'auto', tags}
}

export function atCursor(text, end) {
  const match = text.slice(0, end).match(/(?:^|[^a-z0-9_.+%-])([@＠])([\w-]*|所|所有|所有人)$/i)
  if (!match) return null
  return { start:end - match[2].length - 1, end, query:match[2].toLowerCase() }
}

export function rankMentions(items, query) {
  const handles = [], names = [], others = []
  const term = query.toLowerCase()
  for (const item of items) {
    const tag = item.tag.toLowerCase()
    const name = item.name.toLowerCase()
    if (tag.startsWith(term)) handles.push(item)
    else if (name.startsWith(term)) names.push(item)
    else if (tag.includes(term) || name.includes(term)) others.push(item)
  }
  return [...handles, ...names, ...others]
}

// Keep validation active for sending. Only defer the warning for the word being edited.
export function editingMention(error, menu) {
  if (!menu || menu.start === menu.end) return false
  if (error.code === 'invalid_mention') return true
  return error.code === 'unknown_tag' && error.a.tag === menu.query
}

const pad = n => String(n).padStart(2, '0')
export function elapsed(since, now = Date.now()) {
  const seconds = Math.max(0, Math.floor((now - since) / 1000))
  return Math.floor(seconds / 60) + ':' + pad(seconds % 60)
}
export function clock(at) {
  const date = new Date(at)
  return pad(date.getHours()) + ':' + pad(date.getMinutes())
}
export function day(at, now = Date.now()) {
  const date = new Date(at)
  const today = new Date(now)
  if (today.toDateString() === date.toDateString()) return ['today']
  today.setDate(today.getDate() - 1)
  if (today.toDateString() === date.toDateString()) return ['yesterday']
  return ['date', {month:date.getMonth() + 1, day:date.getDate()}]
}

// Output contains plain strings and an allowlist of element types, never HTML.
export function highlights(text, tags) {
  const parts = []
  let from = 0
  for (const match of handleMatches(text)) {
    const tag = match[1]
    if (!tags.has(tag.toLowerCase())) continue
    const end = match.index + match[0].length
    const start = end - tag.length - 1
    if (start > from) parts.push(text.slice(from, start))
    parts.push({type:'mark', children:[text.slice(start, end)]})
    from = end
  }
  if (from < text.length) parts.push(text.slice(from))
  return parts
}

function inline(text, tags, depth = 0) {
  if (depth > 4) return highlights(text, tags)
  const token = /`([^`\n]+)`|\[([^\]]+)\]\(([^)\n]+)\)|https?:\/\/[^\s]+|(\*\*|__|\*|_)(?=\S)([^\n]+?)\4/g
  let from = 0
  const parts = []
  for (const match of text.matchAll(token)) {
    const [whole, code, label, url, marker, body] = match
    if (marker?.startsWith('_') && /\w/.test(text[match.index - 1] || '')) continue
    parts.push(...highlights(text.slice(from, match.index), tags))
    if (code) parts.push({type:'code', children:[code]})
    else if (label) parts.push(label + ' (' + url + ')')
    else if (marker) parts.push({
      type:marker.length === 2 ? 'strong' : 'em',
      children:inline(body, tags, depth + 1)
    })
    else parts.push(whole)
    from = match.index + whole.length
  }
  return parts.concat(highlights(text.slice(from), tags))
}

const fence = /^\s*(```|~~~)/
const bullet = /^(\s*)([-+*]|\d+[.)])\s+(.+)$/
const quote = /^\s*>\s?/
const heading = /^#{1,6}\s+/

export function markdown(text, tags = new Set()) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0

  function codeBlock(code) {
    return {type:'pre', children:[{type:'code', children:[code.join('\n')]}]}
  }

  function fenced(marker) {
    const indent = lines[i].length - lines[i].trimStart().length
    const code = []
    i++
    while (i < lines.length && lines[i].trim() !== marker) {
      const line = lines[i++]
      code.push(line.slice(Math.min(indent, line.length - line.trimStart().length)))
    }
    if (i < lines.length) i++
    return codeBlock(code)
  }

  function indentedCode(indent) {
    const code = []
    while (i < lines.length) {
      const line = lines[i]
      if (line.trim() && line.length - line.trimStart().length < indent) break
      code.push(line.slice(indent))
      i++
    }
    while (code.at(-1) === '') code.pop()
    return codeBlock(code)
  }

  function list(first, nested) {
    const ordered = /^\d/.test(first[2])
    const indent = first[1].length
    const children = []
    const result = {type:ordered ? 'ol' : 'ul', children}
    if (ordered) result.start = parseInt(first[2],10)

    // Blank lines alone never terminate a list. A dedent returns control to
    // the parent, which may itself be a list with a pending continuation.
    while (i < lines.length) {
      const item = lines[i].match(bullet)
      if (!item || item[1].length !== indent || /^\d/.test(item[2]) !== ordered) break
      const content = inline(item[3], tags)
      children.push({type:'li', children:content})
      const codeIndent = lines[i].length - item[3].length + 4
      i++
      while (i < lines.length) {
        const line = lines[i]
        if (!line.trim()) {
          i++
          continue
        }
        const offset = line.length - line.trimStart().length
        if (offset <= indent) break
        const start = line.match(fence)
        const sub = line.match(bullet)
        if (start) content.push(fenced(start[1]))
        else if (offset >= codeIndent) content.push(indentedCode(codeIndent))
        else if (sub && !nested) content.push(list(sub, true))
        else {
          const paragraph = [line.trimStart()]
          i++
          while (i < lines.length && lines[i].trim() && !bullet.test(lines[i]) && !fence.test(lines[i])) {
            const depth = lines[i].length - lines[i].trimStart().length
            if (depth <= indent || depth >= codeIndent) break
            paragraph.push(lines[i++].trimStart())
          }
          content.push({type:'p', children:inline(paragraph.join('\n'), tags)})
        }
      }
    }
    return result
  }

  while (i < lines.length) {
    const line = lines[i]
    const start = line.match(fence)
    const item = line.match(bullet)
    if (start) {
      blocks.push(fenced(start[1]))
    } else if (item) {
      blocks.push(list(item, false))
    } else if (heading.test(line)) {
      blocks.push({type:'p', children:[{type:'strong', children:inline(line.replace(heading,''), tags)}]})
      i++
    } else if (!line.trim()) {
      i++
    } else {
      const quoted = quote.test(line)
      const body = [line.replace(quote,'')]
      i++
      while (i < lines.length && lines[i].trim() && quote.test(lines[i]) === quoted &&
             ![heading, bullet, fence].some(re => re.test(lines[i]))) {
        body.push(lines[i++].replace(quote,''))
      }
      blocks.push({type:quoted ? 'blockquote' : 'p', children:inline(body.join('\n'), tags)})
    }
  }
  return blocks
}

// The rail lists this computer's groups first, then those of every paired computer.
// Without a paired computer it has no headings at all.
export function machineSections(groups, machines = []) {
  if (!machines.length) return null
  return [{id:'local', groups:groups.filter(g => !g.host)},
    ...machines.map(m => ({...m, groups:groups.filter(g => g.host === m.id)}))]
}

// Group conversations by bound project name (named projects first, unassigned last).
export function projectSections(groups, machines = []) {
  const hostNames = new Map(machines.map(m => [m.id, m.name]))
  const named = new Map()
  const unassigned = []
  for (const g of groups) {
    const label = (g.projectName || '').trim()
    const item = g.host ? {...g, hostName: hostNames.get(g.host) || g.host} : g
    if (label) {
      if (!named.has(label)) named.set(label, [])
      named.get(label).push(item)
    } else {
      unassigned.push(item)
    }
  }
  const sections = [...named.entries()].map(([name, list]) => ({
    id: 'project-' + name,
    name,
    assigned: true,
    groups: list
  }))
  if (unassigned.length) {
    sections.push({
      id: 'project-unassigned',
      name: '',
      assigned: false,
      groups: unassigned
    })
  }
  return sections
}

export function turnStates(round) {
  const states = new Map()
  if (!round) return states
  for (const tag of round.route.tags) states.set(tag, 'inQueue')
  for (const tag of round.done) states.set(tag, 'answered')
  for (const tag of round.failed) states.set(tag, 'unfinishedState')
  for (const tag of round.queue) states.set(tag, 'inQueue')
  if (round.current) {
    const {tag, state} = round.current
    const labels = {working:'replying', host:'waitingHost', queued:'inQueue'}
    states.set(tag, labels[state] || state)
  }
  return states
}
