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

export interface PortableAvatar {
  kind: 'animal' | 'mono'
  id?: string
  bg?: string
  fg?: string
  text?: string
}

export interface RoomAvatar extends PortableAvatar {
  kind: 'animal' | 'mono' | 'photo'
  data?: string
}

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

export interface LogEntry {
  id: number
  at: number
  who: string
  text: string
  tag: string
  kind: 'owner' | 'bot' | 'system'
  sid?: string
  cut?: boolean
  replyTo?: number
  mode?: string
  author?: string
  source?: string
  client?: string
  native?: string
  thread?: string
  ticket?: string
  re?: { kind: 'ask' | 'back'; tag: string }
  e?: string
  a?: Record<string, unknown>
  model?: string
  workspace?: string
  tools?: ToolCallSummary[]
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
  active: Record<string, unknown> | null
  pending: Array<Record<string, unknown>>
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
}

export interface ModelCatalog {
  fetchedAt: number
  agents: Array<{ id: string; name: string; defaultModel: string | null; models: CatalogModel[] }>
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

export type UiCommand =
  | { type: 'open' | 'scan' | 'sync' | 'refresh_catalog'; room?: string }
  | { type: 'pick'; id: string }
  | { type: 'seen'; room: string; seq: number }
  | { type: 'send'; room: string; client: string; text: string }
  | { type: 'stop'; room: string; token: string }
  | { type: 'focus'; room: string; id?: number; token?: string }
  | {
      type: 'create'
      title: string
      keys?: string[]
      projectKey?: string | null
      workspace?: string
      executionMode?: ExecutionMode
      limits?: Partial<GroupLimits>
    }
  | {
      type: 'add_project_and_create'
      path: string
      title?: string
      keys?: string[]
      executionMode?: ExecutionMode
      limits?: Partial<GroupLimits>
    }
  | { type: 'open_project_room'; projectKey: string; title?: string; keys?: string[] }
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
  | { type: 'mode'; room: string; mode: ReplyMode; key?: string }
  | { type: 'rename'; room: string; title: string }
  | { type: 'role'; room: string; key: string; role: string }
  | { type: 'authorize'; room: string; key: string; on: boolean }
  | { type: 'invite'; room: string; key: string; role?: string }
  | { type: 'remove'; room: string; key: string }
  | { type: 'memory'; room: string; text: string }
  | { type: 'clear' | 'delete'; room: string; confirmed: true }
  | { type: 'share'; host: string; id: string; on: boolean }
  | { type: 'guest'; host: string; on: boolean }
