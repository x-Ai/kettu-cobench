/**
 * Type definitions for CoBench (共作台, plugin id: bot-roundtable) v2 data model,
 * configuration, workspace/model resolution, execution engine, and UI protocol.
 */

export type ExecutionMode = 'work' | 'discuss'
export type ReplyMode = 'auto' | 'all' | 'mention' | 'lead'
export type ReasoningEffort = 'off' | 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | (string & {})
export type WorkspaceSource = 'member' | 'room' | 'project' | 'default'
export type ModelSource = 'member' | 'bot' | 'default'
export type TurnDriver = 'session' | 'handoff'

export interface ProjectBinding {
  key: string
  name: string
  path: string
}

export interface GroupLimits {
  /** Maximum forwarding/discussion rounds per turn (1..50, default 3). */
  maxRounds: number
  /** Maximum bot messages per round (1..200, default 10). */
  maxMessages: number
  /** Per-member per-turn timeout in minutes (0..1440, default 10; 0 = unlimited). */
  turnTimeoutMinutes: number
}

export interface PluginSettings {
  defaultExecutionMode: ExecutionMode
  defaultMaxRounds: number
  defaultMaxMessages: number
  defaultTurnTimeoutMinutes: number
  autoCreateForNewProject: boolean
}

export type AvatarPalette = 'fox' | 'slate' | 'sage' | 'plum' | 'rose' | 'cyan' | 'amber' | 'indigo'
export type Preset = 'whale' | 'fox' | 'elephant' | 'penguin' | 'rabbit' | 'bear' | 'owl' | 'lion' | 'turtle' | 'snail' | 'bat' | 'lamb'
export type Micah = 'maya' | 'leo' | 'chloe' | 'sam' | 'zoe' | 'kai' | 'nina' | 'max' | 'aria' | 'omar' | 'luna' | 'finn'

/** Normalized cards, after the host's packId/avatarId and old preset names are resolved. */
export type PortableAvatar =
  | { kind: 'preset'; preset: Preset; palette: AvatarPalette }
  | { kind: 'monogram'; text: string; palette: AvatarPalette }
  | { kind: 'pack'; pack: 'micah'; avatar: Micah }

/** The page may save thumbnails locally. They are never part of a shared card. */
export type RoomAvatar = PortableAvatar | { kind: 'photo'; src: string }

export interface MemberSessionBinding {
  sid: string
  cwd: string
  agent: string | null
  model: string | null
  effort: ReasoningEffort | null
  mode: string | null
  requested?: Pick<MemberSessionBinding, 'cwd' | 'agent' | 'model' | 'effort' | 'mode'>
  updatedAt: number
}

export interface ResolvedWorkspace {
  path: string | null
  source: WorkspaceSource
  projectKey: string | null
  followsRoom: boolean
}

export interface ResolvedModel {
  agent: string | null
  model: string | null
  effort: ReasoningEffort | null
  source: ModelSource
}

export interface MemberRecord {
  key: string
  id: string
  host: string
  label: string
  handle: string
  tag: string
  name: string
  role: string
  avatar: PortableAvatar | null
  customAvatar?: RoomAvatar
  canAsk?: boolean
  workspace?: string
  agent?: string | null
  model?: string | null
  effort?: ReasoningEffort | null
  /** Local-only session binding; never synced across paired computers. */
  sessionBinding?: MemberSessionBinding | null
}

export interface ToolCallSummary {
  name: string
  status: 'ok' | 'error'
  durationMs?: number
  detail?: string
}

export interface MessageFields {
  id: number
  at: number
  who: string
  text: string
  tag: string
}

export interface TokenReading {
  input: number | null
  output: number | null
  cacheRead: number | null
  cacheWrite: number | null
}

/** Local snapshots only. No session usage or live progress in paired-host messages. */
export interface BotUsage {
  context?: { used: number; size: number | null }
  tokens?: TokenReading & { total: number | null }
  lastRequest?: TokenReading
  turn?: TokenReading & { thought: number; requestCount: number | null }
  quota?: { label: string; used: number; resetsAt: number | null }
  speed?: {
    rate: number
    approx: boolean
    scope: 'turn' | 'last'
    requests: number
    tokens: number
    recent: { rate: number; tokens: number | null }[]
    last: { tokens: number; ms: number; firstTokenMs: number | null; generationRate: number | null }
    firstToken: { ms: number; requests: number } | null
  }
}

export interface LiveResource {
  kind: 'browser' | 'terminal' | 'computer' | 'device' | 'tool' | 'commands' | 'subagents' | 'monitors' | 'workflows' | 'scheduled' | 'background'
  label?: string
  count?: number
  category?: string
}

export interface BotMessage extends MessageFields {
  kind: 'bot'
  agent?: string
  effort?: string
  usage?: BotUsage
  sid?: string
  cut?: boolean
  replyTo?: number
  mode?: 'mention' | 'all' | 'lead' | 'keyword' | 'model'
  author?: string
  source?: string
  thread?: string
  ticket?: string
  re?: { kind: 'ask' | 'back'; tag: string }
  thinking?: string
  thinkingMs?: number
  model?: string
  workspace?: string
  tools?: ToolCallSummary[]
}

export interface OwnerMessage extends MessageFields {
  kind: 'owner'
  client?: string
  native?: string
}

export interface SystemMessage extends MessageFields {
  kind: 'system'
  e?: string
  a?: Record<string, unknown>
  author?: string
}

export type LogEntry = OwnerMessage | BotMessage | SystemMessage

export interface PendingMessage {
  seq: number
  text: string
  tags: string[]
  mode?: 'lead' | 'all' | 'silent'
  client?: string
  from?: string
  ticket?: string
}

export interface TurnJob {
  tag: string
  depth: number
  key?: string
  driver?: TurnDriver
  request?: string
  sid?: string
  workSid?: string | null
  retrySubmit?: boolean
  delivery?: 'started' | 'sent' | 'queued' | 'steered' | 'interrupted'
  turnBaseline?: number
  verifySince?: number
  queued?: boolean
  held?: boolean
  continuesAt?: number
  resolvedModel?: string | null
  resolvedCwd?: string | null
  replyTo?: number
  chain?: string[]
  from?: string
  ask?: string
  back?: boolean
  answerBy?: string
}

export interface ActiveRound {
  token: string
  seq: number
  ticket: string
  ownerTag: string
  question: string
  queue: TurnJob[]
  job?: TurnJob | null
  sent: number
  delivered: number
  limit: number
  maxRounds: number
  phase: 'routing' | 'next' | 'sending' | 'waiting'
  since: number
  route: {mode: NonNullable<BotMessage['mode']>; tags: string[]}
  done: string[]
  failed: string[]
  warnedWorkspaces?: string[]
  state?: 'sending' | 'working' | 'needs' | 'host' | 'queued' | 'quota' | 'paused'
}

export interface RoomRecord {
  id: string
  title: string
  schemaVersion: 2
  people: MemberRecord[]
  aliases: string[]
  log: LogEntry[]
  memory: string
  memoryAt?: number
  active: ActiveRound | null
  pending: PendingMessage[]
  seq: number
  seen?: number
  note: string
  avatar?: RoomAvatar
  replyMode?: Exclude<ReplyMode, 'lead'>
  lead?: string
  executionMode: ExecutionMode
  project: ProjectBinding | null
  workspace: string
  limits?: GroupLimits
  recentClients?: string[]
  helpWindow?: Array<{author: string; ticket: string; at: number; digest: string}>
}

export interface StoreIndex {
  schemaVersion: 2
  rooms: string[]
  selected: string | null
  remote?: { host: string; id: string; title: string }
  shared: Array<{ host: string; id: string }>
  closed?: string[]
  jobs: Array<Record<string, unknown>>
  knownProjectKeys?: string[]
}

export interface CatalogModel {
  id: string
  name: string
  efforts?: string[]
}

export interface ModelCatalog {
  fetchedAt: number
  agents: Array<{
    id: string
    name: string
    harness: string | null
    state: string
    default: boolean
    defaultModel: string | null
    models: CatalogModel[]
    efforts?: string[]
  }>
  providers: Array<{ id: string; name: string; models: CatalogModel[] }>
}

export interface McpServerSummary {
  id: string
  name: string
  enabled: boolean
}

export interface PluginCapabilities {
  canReadProjects: boolean
  canReadProjectPaths: boolean
  canAddProject: boolean
  canReadProviders: boolean
  canDriveSessions: boolean
}

export interface RoomOptions {
  keys?: string[]
  replyMode?: ReplyMode
  lead?: string
  memory?: string
  executionMode?: ExecutionMode
  limits?: Partial<GroupLimits>
}

export type UiCommand = { opId?: string; room?: string } & (
  | { type: 'composer_items'; room: string; request: number; source: 'paths' | 'commands' | 'artifacts'; path?: string; cursor?: string }
  | { type: 'resize'; width: number | null; height: number | null }
  | { type: 'open' | 'scan' | 'sync' | 'refresh_catalog'; room?: string }
  | { type: 'pick'; id: string }
  | { type: 'seen'; room: string; seq: number }
  | { type: 'send'; room: string; client: string; text: string }
  | { type: 'stop'; room: string; token?: string }
  | { type: 'focus'; room: string; id: number; token?: never }
  | { type: 'focus'; room: string; token: string; id?: never }
  | { type: 'draft'; room: string; text: string }
  | { type: 'avatar'; room: string; target: 'group'; key?: never; avatar: RoomAvatar | null }
  | { type: 'avatar'; room: string; target: 'member'; key: string; avatar: RoomAvatar | null }
  | (RoomOptions & { type: 'create'; title: string; projectKey?: string | null; workspace?: string })
  | (RoomOptions & { type: 'add_project_and_create'; path: string; title?: string })
  | { type: 'open_project_room'; projectKey: string; title?: string; keys?: string[];
      executionMode?: ExecutionMode; limits?: Partial<GroupLimits> }
  | { type: 'room_workspace'; room: string; projectKey?: string | null; workspace?: string }
  | { type: 'room_execution'; room: string; executionMode: ExecutionMode }
  | { type: 'room_limits'; room: string; limits: Partial<GroupLimits> }
  | {
      type: 'member_config'
      room: string
      key: string
      role?: string
      workspace?: string
      agent?: string | null
      model?: string | null
      effort?: ReasoningEffort | null
    }
  | { type: 'mode'; room: string; mode: Exclude<ReplyMode, 'lead'> }
  | { type: 'mode'; room: string; mode: 'lead'; key: string }
  | { type: 'rename'; room: string; title: string }
  | { type: 'role'; room: string; key: string; role: string }
  | { type: 'authorize'; room: string; key: string; on: boolean }
  | { type: 'invite'; room: string; key: string; role?: string }
  | { type: 'remove'; room: string; key: string }
  | { type: 'memory'; room: string; text: string }
  | { type: 'clear' | 'delete'; room: string; confirmed: true }
  | { type: 'share'; host: string; id: string; on: boolean }
  | { type: 'guest'; host: string; on: boolean }
)

export interface PageReceipt {
  layout?: { width: number | null; height: number | null }
  receipts?: true
  opId?: string
  done?: UiCommand['type']
  accepted?: string
  sync?: boolean
  refreshNeeded?: boolean
  error?: {code: string; a?: Record<string, unknown>; client?: string}
  warning?: {code: string; a?: Record<string, unknown>}
  notice?: string
}
