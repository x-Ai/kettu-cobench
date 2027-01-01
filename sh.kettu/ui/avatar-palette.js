// Compare the RGB channels of the public tokens, ignoring primary button opacity.
// The actual default papers live in bot-avatar.css, not in this lookup.
const defaults = {
  'attention-dot': [0xfa5615, 0xfa6e28],
  'text-tertiary': [0x686868, 0x98989b],
  'agent-teal': [0x2f8f83, 0x45a99a],
  success: [0x2e7550, 0x6fbf8f],
  warning: [0x936600, 0xd9b463],
  danger: [0xac3b2d, 0xea8a7d],
  merged: [0x6f4c8e, 0xb798d4],
  focus: [0x0060e2, 0x5b9aff],
  link: [0x10161e, 0xe8ecf1],
  attention: [0xc2410c, 0xfb8a55],
  'primary-from': [0x0060e2, 0x5b9aff]
}

const sources = {
  fox:'attention-dot', slate:'text-tertiary', cyan:'agent-teal',
  sage:'success', amber:'warning', rose:'danger', plum:'merged'
}

const clamp = x => Math.min(1, Math.max(0, x))
const byte = value => Math.round(255 * clamp(value))
const scalar = /^[+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?$/

function number(text, percentScale = 1) {
  const percent = text.endsWith('%')
  const raw = percent ? text.slice(0,-1) : text
  if (!scalar.test(raw) || !Number.isFinite(Number(raw))) return NaN
  return percent ? Number(raw) / 100 * percentScale : Number(raw)
}

function degrees(text) {
  const unit = text.match(/(deg|grad|rad|turn)$/)?.[0] || ''
  const scale = {deg:1, grad:0.9, rad:180 / Math.PI, turn:360}
  const value = text.slice(0, text.length - unit.length)
  return value.endsWith('%') ? NaN : number(value) * (scale[unit] || 1)
}

function hsl(h, s, l) {
  if (!s.endsWith('%') || !l.endsWith('%')) return null
  const hue = ((degrees(h) % 360) + 360) % 360
  const light = clamp(number(l))
  const amplitude = clamp(number(s)) * Math.min(light, 1 - light)
  return [0,8,4].map(offset => {
    const k = (offset + hue / 30) % 12
    return byte(light - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  })
}

// OKLab uses the cube roots of LMS cone responses and linear-light sRGB.
function fromLab(light, a, b) {
  const l = (light + 0.3963377774*a + 0.2158037573*b) ** 3
  const m = (light - 0.1055613458*a - 0.0638541728*b) ** 3
  const s = (light - 0.0894841775*a - 1.2914855480*b) ** 3
  const linear = [
    4.0767416621*l - 3.3077115913*m + 0.2309699292*s,
    -1.2684380046*l + 2.6097574011*m - 0.3413193965*s,
    -0.0041960863*l - 0.7034186147*m + 1.7076147010*s
  ]
  if (!linear.every(Number.isFinite)) return null
  return linear.map(x => byte(x <= 0.0031308 ? 12.92*x : 1.055*x**(1/2.4) - 0.055))
}

function hueChroma(rgb) {
  const [r,g,b] = rgb.map(channel => {
    const x = channel / 255
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  })
  const l = Math.cbrt(0.4122214708*r + 0.5363325363*g + 0.0514459929*b)
  const m = Math.cbrt(0.2119034982*r + 0.6806995451*g + 0.1073969566*b)
  const s = Math.cbrt(0.0883024619*r + 0.2817188376*g + 0.6299787005*b)
  const x = 1.9779984951*l - 2.428592205*m + 0.4505937099*s
  const y = 0.0259040371*l + 0.7827717662*m - 0.808675766*s
  return {hue:(Math.atan2(y,x)*180/Math.PI + 360) % 360, chroma:Math.hypot(x,y)}
}

// Return unpremultiplied 8-bit channels. Unrecognized CSS never enters a style.
export function parseRGB(value) {
  if (typeof value !== 'string' || value.length > 256) return null
  const text = value.trim().toLowerCase()
  if (text === 'transparent') return [0,0,0]
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(text)) {
    const hex = text.length <= 5 ? text.slice(1).replace(/./g,'$&$&') : text.slice(1)
    return [0,2,4].map(i => parseInt(hex.slice(i,i+2),16))
  }
  const match = text.match(/^(rgba?|hsla?|oklab|oklch)\(([^()]+)\)$/)
  if (!match) return null
  const [,name,body] = match
  let channels, alpha
  if (body.includes(',')) {
    if (name.startsWith('ok')) return null
    channels = body.split(',').map(part => part.trim())
    if (channels.length === 4) alpha = channels.pop()
  } else {
    const parts = body.split('/')
    if (parts.length > 2) return null
    alpha = parts[1]?.trim()
    channels = parts[0].trim().split(/\s+/)
  }
  if (channels.length !== 3 || (alpha !== undefined && !Number.isFinite(number(alpha)))) return null
  const [x,y,z] = channels
  let rgb
  if (name.startsWith('rgb')) {
    rgb = channels.map(c => byte(number(c,255) / 255))
  } else if (name.startsWith('hsl')) {
    rgb = hsl(x,y,z)
  } else if (name === 'oklab') {
    rgb = fromLab(clamp(number(x)),number(y,0.4),number(z,0.4))
  } else {
    const angle = degrees(z) * Math.PI / 180
    const chroma = Math.max(0, number(y,0.4))
    rgb = fromLab(clamp(number(x)),chroma*Math.cos(angle),chroma*Math.sin(angle))
  }
  return rgb?.every(Number.isFinite) ? rgb : null
}

/** @param {number[]} rgb */
const packed = ([r,g,b]) => (r << 16) | (g << 8) | b
const hex = rgb => rgb && '#' + packed(rgb).toString(16).padStart(6,'0')

/** @param {Partial<PageTheme>} [theme] */
export function avatarPalette({mode, tokens = {}} = {}) {
  const dark = mode === 'dark'
  function changed(name) {
    const value = tokens?.['--' + name]
    const rgb = parseRGB(value)
    if (!rgb || value.trim().toLowerCase() === 'transparent') return null
    return packed(rgb) === defaults[name][dark ? 1 : 0] ? null : rgb
  }
  function direct(name) {
    const value = tokens?.['--' + name]
    return parseRGB(value) ? value.trim() : null
  }
  const palette = {}
  for (const [paper,source] of Object.entries(sources)) {
    palette[paper] = direct('bot-avatar-' + paper + '-paper') ?? hex(changed(source))
  }
  const blues = ['focus','link'].map(changed).filter(rgb => {
    if (!rgb) return false
    const {hue,chroma} = hueChroma(rgb)
    return hue >= 195 && hue <= 315 && chroma > 0.03
  })
  const blue = blues.length === 2
    ? blues[0].map((v,i) => Math.round((v + blues[1][i]) / 2))
    : blues[0] || null
  palette.indigo = direct('bot-avatar-indigo-paper') ?? hex(blue)
  const primary = changed('primary-from')
  const accent = primary && hueChroma(primary).chroma > 0.09 ? primary : changed(dark ? 'focus' : 'attention')
  palette.dots = direct('thread-fox') ?? direct('send') ?? hex(accent)
  return palette
}

export function applyAvatarPalette(theme, style = document.documentElement.style) {
  for (const [name,value] of Object.entries(avatarPalette(theme))) {
    const property = '--room-avatar-' + name
    if (style.getPropertyValue(property) === (value ?? '')) continue
    if (value == null) style.removeProperty(property)
    else style.setProperty(property,value)
  }
}
