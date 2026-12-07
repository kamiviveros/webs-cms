export type BlockType =
  | 'text'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'numbered'
  | 'todo'
  | 'toggle'
  | 'quote'
  | 'callout'
  | 'divider'
  | 'code'
  | 'page'
  | 'meeting'

export interface Block {
  id: string
  type: BlockType
  /** Inline HTML (bold, italic, links…) for text-like blocks. */
  html: string
  /** Nesting level. Blocks with a deeper indent after a toggle belong to it. */
  indent: number
  checked?: boolean
  open?: boolean
  /** For `page` blocks: the linked child page. */
  pageId?: string
  /** For `callout` blocks. */
  icon?: string
  color?: BlockColor
  /** For `meeting` blocks: recording, transcript and summary. */
  meeting?: MeetingData
}

export interface TranscriptLine {
  id: string
  /** Milliseconds since the start of the recording. */
  at: number
  speaker: string
  text: string
}

export interface ActionItem {
  task: string
  owner?: string
  /** ISO date (YYYY-MM-DD) when one was mentioned. */
  due?: string
  done?: boolean
}

export interface MeetingSummary {
  overview: string
  keyPoints: string[]
  decisions: string[]
  actionItems: ActionItem[]
  /** Who wrote the summary: Claude, the offline fallback, or seed data. */
  source: 'claude' | 'local' | 'example'
  createdAt: number
}

export interface MeetingData {
  title: string
  date: number
  durationMs: number
  lang: string
  transcript: TranscriptLine[]
  summary?: MeetingSummary
  /** Database the action items were sent to, once sent. */
  sentTo?: string
}

export type BlockColor =
  | 'default'
  | 'gray'
  | 'brown'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'red'

export type PropertyType = 'text' | 'number' | 'select' | 'person' | 'checkbox' | 'date'

export interface SelectOption {
  id: string
  name: string
  color: BlockColor
}

export interface Property {
  id: string
  name: string
  type: PropertyType
  options?: SelectOption[]
}

export type PropValue = string | number | boolean | null

export type DatabaseView = 'table' | 'board' | 'calendar'

export interface DbFilter {
  propId: string
  value: PropValue
}

export interface DbSort {
  /** A property id, or 'title'. */
  propId: string
  dir: 'asc' | 'desc'
}

export interface Page {
  id: string
  title: string
  icon: string | null
  cover: string | null
  parentId: string | null
  children: string[]
  blocks: Block[]
  kind: 'page' | 'database'
  favorite: boolean
  trashed: boolean
  fullWidth: boolean
  smallText: boolean
  createdAt: number
  updatedAt: number
  /** Present when kind === 'database'. Rows are the child pages. */
  schema?: Property[]
  view?: DatabaseView
  filter?: DbFilter | null
  sort?: DbSort | null
  /** Values for the parent database's properties, when this page is a row. */
  props?: Record<string, PropValue>
}

export interface WorkspaceState {
  version: 1
  name: string
  pages: Record<string, Page>
  rootIds: string[]
  theme: 'light' | 'dark'
  sidebarWidth: number
  sidebarOpen: boolean
  expanded: Record<string, boolean>
  currentId: string | null
}
