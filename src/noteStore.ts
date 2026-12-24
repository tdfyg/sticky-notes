import type { Note, NoteFilters } from './types'

const STORAGE_KEY = 'sticky-notes'

/** 在 Electron 内运行时走主进程 SQLite，普通浏览器里回退到 localStorage */
export const isDesktop = Boolean(window.desktop)

function readLocal(): Note[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const data: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(data) ? (data as Note[]) : []
  } catch {
    return []
  }
}

function writeLocal(notes: Note[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notes))
}

export async function listNotes(filters: NoteFilters = {}): Promise<Note[]> {
  if (window.desktop) return window.desktop.notes.list(filters)
  const q = (filters.query ?? '').trim().toLowerCase()
  return readLocal()
    .filter((n) => {
      if (
        q &&
        !n.title.toLowerCase().includes(q) &&
        !n.content.toLowerCase().includes(q)
      ) {
        return false
      }
      if (filters.date) {
        const d = new Date(n.createdAt)
        const [y, m, day] = filters.date.split('-').map(Number)
        if (d.getFullYear() !== y || d.getMonth() + 1 !== m || d.getDate() !== day) {
          return false
        }
      }
      return true
    })
    .sort((a, b) => b.createdAt - a.createdAt)
}

export async function saveNote(note: Note): Promise<void> {
  if (window.desktop) {
    await window.desktop.notes.save(note)
    return
  }
  const notes = readLocal()
  const idx = notes.findIndex((n) => n.id === note.id)
  if (idx >= 0) notes[idx] = { ...notes[idx], ...note, pinned: notes[idx].pinned }
  else notes.push(note)
  writeLocal(notes)
}

export async function removeNote(id: string): Promise<void> {
  if (window.desktop) {
    await window.desktop.notes.remove(id)
    return
  }
  writeLocal(readLocal().filter((n) => n.id !== id))
}

export async function togglePin(id: string): Promise<boolean> {
  if (window.desktop) return window.desktop.pin.toggle(id)
  return false
}
