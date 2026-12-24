export interface Note {
  id: string
  title: string
  content: string
  createdAt: number
  updatedAt: number
}

interface DesktopApi {
  notes: {
    load: () => Promise<Note[]>
    save: (notes: Note[]) => Promise<boolean>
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
