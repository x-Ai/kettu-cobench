// Strict examples of the normalized data saved or posted by the plugin.
// These are compiled only, so there is no TypeScript dependency at runtime.
import type { LogEntry, PageReceipt, PortableAvatar, RoomAvatar, UiCommand } from '../types/groups'

const portable = [
  { kind: 'preset', preset: 'penguin', palette: 'cyan' },
  { kind: 'pack', pack: 'micah', avatar: 'sam' },
  { kind: 'monogram', text: '共', palette: 'plum' }
] satisfies PortableAvatar[]

const photo = { kind: 'photo', src: 'data:image/jpeg;base64,/9j/' + 'A'.repeat(32) } satisfies RoomAvatar

const log = [
  { kind: 'owner', who: '我', tag: '', text: '@ada review', at: 1, id: 1, client: 'msg-1' },
  { kind: 'system', who: '群通知', tag: '', text: '已点名', at: 2, id: 2,
    e: 'picked', a: {mode: 'mention', tags: ['ada']} },
  { kind: 'bot', who: 'Ada', tag: 'ada', text: 'Done', at: 3, id: 3,
    mode: 'mention', replyTo: 1, source: 'local', author: '["local","ada"]',
    tools: [{name: 'check', status: 'ok'}], model: 'example' }
] satisfies LogEntry[]

const room = 'home'
const commands = [
  {type: 'open'},
  {type: 'create', title: 'Demo', executionMode: 'discuss', limits: {turnTimeoutMinutes: 0}},
  {type: 'avatar', room, target: 'member', key: '["local","ada"]', avatar: portable[0]},
  {type: 'avatar', room, target: 'group', avatar: photo},
  {type: 'send', room, client: 'msg-1', text: log[0].text},
  {type: 'focus', room, id: 3},
  {type: 'draft', room, opId: 'p-1', text: log[2].text}
] satisfies UiCommand[]

const receipt = {done: 'draft', opId: 'p-1'} satisfies PageReceipt

// @ts-expect-error A local photo must never go on a shared Bot card.
const shared: PortableAvatar = photo
// @ts-expect-error A retryable send requires a deduplication id.
const missingClient: UiCommand = {type: 'send', room, text: 'review'}
// @ts-expect-error A tool summary belongs to a Bot reply only.
const invalid: LogEntry = {kind: 'owner', who: '我', tag: '', text: 'review', id: 1, at: 1, tools: []}
