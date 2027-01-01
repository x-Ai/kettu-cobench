import { t } from './i18n.js'
import { byId, h, box, span, toggle } from './vdom.js'

export { byId, h, box, span, toggle }

const ICONS = {
    cursor: 'M4 5q-.5-2 1.6-1.3L20 9q2 1 0 2l-5.3 2-1.6 6q-.7 2.5-2 0L4 5Z',
    layers: 'M3 7l9-5 9 5-9 5-9-5ZM3 12l9 5 9-5M3 17l9 5 9-5',
    plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5', menu: 'M4 7h16M4 12h16M4 17h16',
    search: 'M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M20 20l-3.6-3.6', more: 'M5 12h.01M12 12h.01M19 12h.01',
    users: 'M5.5 8a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M2.5 20c0-3.4 2.9-5.6 6.5-5.6s6.5 2.2 6.5 5.6M15.5 4.8a3.2 3.2 0 0 1 0 6.4M17.5 14.6c2.4.6 4 2.6 4 5.4',
    note: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7', up: 'M12 19V5M5.5 11.5L12 5l6.5 6.5', stop: 'M8 8h8v8H8z',
    alert: 'M12 4l9 16H3zM12 10v4.5M12 17.5h.01', monitor: 'M4 5h16v11H4zM8 20h8M12 16v4', panel: 'M4 5h16v14H4zM15 5v14',
    trash: 'M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13', at: 'M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M16 8v5a2.5 2.5 0 0 0 5 0v-1a9 9 0 1 0-3.5 7.1',
    share: 'M3.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M15.5 6a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M15.5 18a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M8.2 10.9l7.6-3.8M8.2 13.1l7.6 3.8',
    open: 'M14 5h5v5M19 5l-8 8M12 7H6v11h11v-6', route: 'M4 7h4l8 10h4M16 7h4M4 17h4', reply: 'M6 5v6a4 4 0 0 0 4 4h8M14 11l4 4-4 4',
    clock: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 7v5l3 2', group: 'M4 5h12v9H9l-4 3.5V14H4zM18 9h2v9h-1v3l-3.5-3H12',
    reload: 'M19 12a7 7 0 1 1-2.1-5M19 4v4h-4', down: 'M6 9l6 6 6-6', chevron: 'M9 6l6 6-6 6',
    folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    brain: 'M9.5 4.5a3 3 0 0 0-3 3v.4A2.8 2.8 0 0 0 4.5 10.5a2.8 2.8 0 0 0 .8 2A3 3 0 0 0 7 17.8a2.5 2.5 0 0 0 5-.3V6.5a2 2 0 0 0-2.5-2zM14.5 4.5a3 3 0 0 1 3 3v.4a2.8 2.8 0 0 1 2 2.6a2.8 2.8 0 0 1-.8 2A3 3 0 0 1 17 17.8a2.5 2.5 0 0 1-5-.3V6.5a2 2 0 0 1 2.5-2z',
    terminal: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM8 10l2.5 2L8 14M12.5 14H16',
    file: 'M6 4.5A1.5 1.5 0 0 1 7.5 3h6.9L19 7.6v11.9a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 19.5zM14 3v5h5M9 12h6M9 16h4',
    attachment: 'M7 12 5 10a4 4 0 0 1 5.7-5.7l9 9a4.5 4.5 0 0 1-6.4 6.4L9 15.4a2.5 2.5 0 0 1 3.5-3.5l3 3',
    folderAdd: 'M12 21H8c-4.5 0-6-1.5-6-6V8c0-4 1.5-5 5-5h2l4 4h4c4 0 5 1 5 5M8 7h5M18 14v8m-4-4h8',
    artifact: 'M6 6C6 3 7 2 11 2h5q6 0 6 6v5q0 5-4 5M2 14q0-8 5-8h6q5 0 5 6v4q0 6-5 6H7q-5 0-5-6zM10 10l1.3 2.5 2.7.5-2 2 .5 2.8-2.5-1.4-2.5 1.4L8 15l-2-2 2.7-.5z',
    camera: 'M2 13q0-6 4-6l2-3h8l2 3q4 0 4 6v2q0 5-5 5H7q-5 0-5-5zM8.5 13.5a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M18 10h.1',
    commands: 'M2 9q0-7 6-7h8q6 0 6 7v6q0 7-6 7H8q-6 0-6-7zM2 8h20M7 5h.1M11 5h.1M8 13l-2 2 2 2m8-4 2 2-2 2m-3-5-2 6',
    edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z',
    wrench: 'M14.7 6.3a4 4 0 0 0-5.4 5.4l-5.3 5.3a1.8 1.8 0 0 0 2.5 2.5l5.3-5.3a4 4 0 0 0 5.4-5.4l-2.3 2.3-2.5-2.5z',
    copy: 'M9 9.5A1.5 1.5 0 0 1 10.5 8h8A1.5 1.5 0 0 1 20 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 9 17.5zM6 15H5.5A1.5 1.5 0 0 1 4 13.5v-8A1.5 1.5 0 0 1 5.5 4h8A1.5 1.5 0 0 1 15 5.5V6',
    settings: 'M12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33a1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'
}

export function icon(name, size = 16) {
  return h('svg', {
    viewBox:'0 0 24 24', width:size, height:size, fill:'none', stroke:'currentColor',
    'stroke-width':name === 'more' ? 3 : 1.8, 'stroke-linecap':'round',
    'stroke-linejoin':'round', 'aria-hidden':'true'
  }, h('path', {d:ICONS[name]}))
}

export function button(label, glyph, onclick, cls = '', attrs = {}) {
  const text = t(label)
  const iconOnly = cls.split(' ').includes('icon')
  return h('button', {
    type:'button', class:'btn ' + cls, onclick, 'aria-label':text,
    title:iconOnly ? text : null, ...attrs
  }, glyph && icon(glyph), !iconOnly && span('label', text))
}

export function avatar(name) {
  return span('avatar', Array.from(name || '?')[0].toUpperCase())
}

// Reconcile siblings by stable IDs. Never reset an unchanged input, text node or selection.
function setProps(node, previous, next) {
  for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    if (key === 'key' || previous[key] === next[key]) continue
    const value = next[key]
    if (key.startsWith('on')) {
      const type = key.slice(2)
      if (previous[key]) node.removeEventListener(type, previous[key])
      if (value) node.addEventListener(type, value)
    } else if (key === 'value') {
      if (node.value !== value && !node.composing) node.value = value ?? ''
    } else if (value == null || value === false) node.removeAttribute(key)
    else node.setAttribute(key, value === true ? '' : String(value))
  }
}

export function render(parent, children) {
  const old = new Map(Array.from(parent.childNodes, node => [node.renderKey, node]))
  const wanted = children.filter(child => child != null && child !== false)
  const keys = wanted.map((item, i) => item.attrs?.key ?? item.attrs?.id ?? i)
  const keep = new Set(keys)
  for (const [key, node] of old) if (!keep.has(key)) node.remove()

  let cursor = parent.firstChild
  wanted.forEach((item, i) => {
    const key = keys[i]
    let node = old.get(key)
    if (node && (node.localName || undefined) !== item.tag) {
      if (cursor === node) cursor = node.nextSibling
      node.remove()
      node = null
    }
    if (!node) {
      if (!item.tag) node = document.createTextNode(String(item))
      else if (item.tag === 'svg' || parent.namespaceURI === 'http://www.w3.org/2000/svg') {
        node = document.createElementNS('http://www.w3.org/2000/svg', item.tag)
      } else node = document.createElement(item.tag)
      node.renderKey = key
    }
    if (item.tag && node.renderTree !== item) {
      node.renderTree = item
      setProps(node, node.renderProps || {}, item.attrs)
      node.renderProps = item.attrs
      render(node, item.children)
      if (item.tag === 'select' && item.attrs && 'value' in item.attrs) {
        const wantedValue = item.attrs.value ?? ''
        if (node.value !== wantedValue) node.value = wantedValue
      }
    } else if (!item.tag && node.data !== String(item)) node.data = String(item)
    if (node !== cursor) parent.insertBefore(node, cursor)
    cursor = node.nextSibling
  })
}
