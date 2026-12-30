export const byId = id => document.getElementById(id)

export function h(tag, attrs, ...content) {
  const children = content.flat(Infinity).filter(x => x != null && x !== false)
  return {tag, attrs, children}
}

export const box = (cls, ...children) => h('div', {class:cls}, children)
export const span = (cls, ...children) => h('span', {class:cls}, children)

export function toggle(label, on, click, attrs = {}) {
  return h('button', {
    type:'button', class:'switch', role:'switch', 'aria-label':label,
    'aria-checked':String(on), onclick:click, ...attrs
  })
}
