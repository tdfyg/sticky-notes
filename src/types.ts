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

interface DesktopApi {
  notes: {
    list: (filters?: NoteFilters) => Promise<Note[]>
    get: (id: string) => Promise<Note | null>
    save: (note: Note) => Promise<boolean>
    remove: (id: string) => Promise<void>
  }
  window: {
    minimize: () => void
    toggleMaximize: () => void
    close: () => void
    onMaximizeChange: (callback: (maximized: boolean) => void) => void
  }
}

declare global {
  interface Window {
    desktop?: DesktopApi
  }
}
