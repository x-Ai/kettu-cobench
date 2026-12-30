import { botAvatar } from './bot-avatar.js'
import { h, box, button, byId } from './dom.js'
import { t, title } from './i18n.js'

const animals = ['whale','fox','elephant','penguin','rabbit','bear','owl','lion','turtle','snail','bat','lamb']
const colors = ['fox','slate','sage','indigo','amber','rose','cyan','plum']

export function groupAvatar(group) {
  if (group?.avatar) return group.avatar
  const seed = String(group?.rid || group?.id || group?.title || 'group')
  let hash = 0
  for (let i = 0; i < seed.length; i++) hash = ((hash * 31) + seed.charCodeAt(i)) >>> 0
  return {
    kind: 'preset',
    preset: animals[hash % animals.length],
    palette: colors[(hash >>> 4) % colors.length]
  }
}

export function avatarButton(ui, member, state, status) {
  const type = member ? 'memberAvatar' : 'groupAvatar'
  const label = t(type) + (member ? ' @' + member.tag : '')
  const room = ui.data.room
  const tile = botAvatar(member || {name:title(room),avatar:groupAvatar(room)},member ? 32 : 38,state)
  // Avatars are edited on the computer the group lives on, where the thumbnails stay.
  if (room.host) return tile
  return h('button',{...tile.attrs,'aria-hidden':null,type:'button',
    title:status ? label+' · '+status : label,'aria-label':label,
    onclick:e => ui.openDialog(type,e.currentTarget,member)},tile.children)
}

// Decode just the selected file. Re-encoding discards its file name and metadata.
// Bound the result even for high-entropy input and a full room of photo tiles.
export async function thumbnail(file) {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8*1024*1024) {
    throw Error('Unsupported image')
  }
  const image = await createImageBitmap(file)
  try {
    const edge = Math.min(image.width,image.height)
    if (!edge || image.width * image.height > 40000000) throw Error('Invalid dimensions')
    const canvas = document.createElement('canvas')
    for (const [size,quality] of [[128,.88],[96,.78],[80,.65],[64,.5]]) {
      canvas.width = canvas.height = size
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image,(image.width-edge)/2,(image.height-edge)/2,edge,edge,0,0,size,size)
      let src = canvas.toDataURL('image/webp',quality)
      if (!src.startsWith('data:image/webp;')) src = canvas.toDataURL('image/jpeg',quality)
      if (src.length <= 6000 && src.startsWith('data:image/')) return {kind:'photo',src}
    }
    throw Error('Image too large')
  } finally {
    image.close()
  }
}

function draftFor(avatar,automatic) {
  const mode = (automatic || !['preset','monogram','photo'].includes(avatar?.kind)) ? 'auto' : avatar.kind
  return {mode, preset:avatar?.preset || 'fox',
    palette:avatar?.palette || 'indigo', text:avatar?.text || '',
    photo:avatar?.kind === 'photo' ? avatar : null}
}

export function avatarEditor(ui, run) {
  const {dialog,data:{room},ops} = ui
  const isMember = dialog.type === 'memberAvatar'
  const bot = isMember && room.people.find(b => b.key === dialog.member.key)
  const name = isMember ? bot?.name || dialog.member.name : title(room)
  const avatar = isMember ? bot?.avatar : room.avatar
  const fallback = isMember ? null : groupAvatar(room)
  const original = isMember ? (bot?.customized ? bot.originalAvatar : bot?.avatar) : null
  const draft = dialog.avatar ||= draftFor(avatar || fallback, isMember ? !bot?.customized : false)
  const {mode,preset,palette} = draft
  const text = draft.text.trim()
  const validText = text && [...text].length <= 2 && !/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(text)
  const initialLetter = Array.from(name.trim() || 'G')[0].toUpperCase()
  const chosen = mode === 'preset' ? {kind:mode,preset,palette} :
    mode === 'monogram' && validText ? {kind:mode,text,palette} :
    mode === 'photo' ? draft.photo :
    (!isMember && mode === 'auto') ? {kind:'monogram',text:initialLetter,palette:'slate'} : null
  const preview = mode === 'auto' ? original : chosen
  const attrs = ops.attrs('dialog')
  const removed = isMember && !bot
  const disabled = removed || attrs.disabled || draft.loading || (mode !== 'auto' && !chosen)
  function save() {
    if (!disabled) run({type:'avatar',avatar:chosen,
      ...(isMember ? {target:'member',key:bot.key} : {target:'group'})},'',true)
  }
  function choose(next) {
    Object.assign(draft,next,{failed:false})
    ui.draw()
  }
  async function select(e) {
    const file = e.target.files[0]
    if (!file || draft.loading) return
    e.target.value = ''
    choose({loading:true,photo:null})
    try { draft.photo = await thumbnail(file) }
    catch { draft.failed = true }
    finally {
      draft.loading = false
      if (ui.dialog === dialog) ui.draw()
    }
  }
  const modes = {preset:'avatarPreset',auto:isMember ? 'avatarAuto' : 'avatarInitial',
    monogram:'avatarMonogram',photo:'avatarPhoto'}
  const animalNames = t('avatarAnimals').split(' ')
  const colorNames = t('avatarColors').split(' ')
  const body = [
    h('div',{class:'rowline avatar-preview',id:'avatarPreview'},
      botAvatar({name,avatar:preview},64),box('grow',h('b',{class:'clip'},name),
        h('p',{class:'note'},t(isMember ? 'avatarScope' : 'avatarGroupHint')))),
    h('div',{class:'avatar-modes'},Object.entries(modes).map(([value,key]) =>
      h('button',{id:'avatar-'+value,'aria-pressed':String(mode===value),
        onclick:() => choose({mode:value})},t(key)))),
    removed && box('notice bad',t('missing_member')),
    mode === 'auto' && isMember && !removed && !original && box('note',t('avatarUnavailable')),
    mode === 'preset' && h('div',{class:'animal-picker'},animals.map((animal,i) =>
      h('button',{id:'animal-'+animal,'aria-pressed':String(preset===animal),
        'aria-label':animalNames[i],title:animalNames[i],onclick:() => choose({preset:animal})},
        botAvatar({avatar:{kind:'preset',preset:animal,palette}},38)))),
    mode === 'monogram' && [
      h('label',{for:'avatarText',key:'label'},t('avatarLetters')),
      h('input',{class:'field',id:'avatarText',value:draft.text,maxlength:4,
        'aria-invalid':String(!validText && !!draft.text),oninput:e=>choose({text:e.target.value})})],
    mode === 'photo' && [
      h('input',{type:'file',hidden:true,id:'avatarFile',accept:'image/png,image/jpeg,image/webp',onchange:select}),
      button(draft.loading ? 'avatarReading' : draft.photo ? 'avatarReplace' : 'avatarUpload',
        'plus',() => byId('avatarFile').click(),'line',{id:'chooseImage',disabled:!!draft.loading}),
      box('note',t('avatarImages')),
      draft.failed && h('div',{class:'notice bad',role:'alert'},t('avatarFailed'))],
    (mode === 'monogram' || mode === 'preset') &&
      h('div',{class:'color-picker',role:'group','aria-label':t('avatarColor')},colors.map((color,i) =>
        h('button',{id:'palette-'+color,title:colorNames[i],'aria-label':colorNames[i],
          'aria-pressed':String(color===palette),onclick:()=>choose({palette:color})},
          h('span',{class:'bot-avatar swatch','data-palette':color}))))
  ]
  return {body,footer:[button('cancel',null,ui.closeDialog),
    button('save',null,save,'primary',{...attrs,disabled:!!disabled})]}
}
