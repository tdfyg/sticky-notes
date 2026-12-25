export interface Note {
  id: string
  title: string
  content: string
  pinned: boolean
  createdAt: number
  updatedAt: number
}

export interface NoteFilters {
  query?: string
  date?: string
}

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface UpdateState {
  status: UpdateStatus
  currentVersion: string
  version: string | null
  releaseUrl: string
  portable: boolean
  percent: number
  transferred: number
  total: number
  stage: 'check' | 'download' | null
  dismissed: boolean
  checkedAt: number
}

export interface UpdateApi {
  getState: () => Promise<UpdateState>
  check: () => Promise<UpdateState>
  download: () => Promise<UpdateState>
  install: () => Promise<boolean>
  dismiss: () => void
  openRelease: () => void
  onState: (callback: (state: UpdateState) => void) => void
}

interface DesktopApi {
  notes: {
    list: (filters?: NoteFilters) => Promise<Note[]>
    get: (id: string) => Promise<Note | null>
    save: (note: Note) => Promise<boolean>
    remove: (id: string) => Promise<void>
    onSaved: (callback: (note: Note) => void) => void
    onCreated: (callback: (note: Note) => void) => void
  }
  pin: {
    toggle: (id: string) => Promise<boolean>
    onChanged: (callback: (change: { id: string; pinned: boolean }) => void) => void
    create: () => void
    showMain: () => void
  }
  window: {
    minimize: () => void
    toggleMaximize: () => void
    close: () => void
    onMaximizeChange: (callback: (maximized: boolean) => void) => void
  }
  update: UpdateApi
}

declare global {
  interface Window {
    desktop?: DesktopApi
  }
}
