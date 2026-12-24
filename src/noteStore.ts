import type { Note } from './types'

const STORAGE_KEY = 'sticky-notes'

/** 在 Electron 内运行时走主进程文件存储，普通浏览器里回退到 localStorage */
export const isDesktop = Boolean(window.desktop)

export async function loadNotes(): Promise<Note[]> {
  if (window.desktop) return window.desktop.notes.load()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const data: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(data) ? (data as Note[]) : []
  } catch {
    return []
  }
}

export async function saveNotes(notes: Note[]): Promise<void> {
  if (window.desktop) {
    await window.desktop.notes.save(notes)
    return
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notes))
}
