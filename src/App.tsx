import { useCallback, useEffect, useRef, useState } from 'react'
import './App.css'
import { isDesktop, listNotes, removeNote, saveNote } from './noteStore'
import type { Note } from './types'

const SAVE_DELAY = 400

function createNote(): Note {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    title: '',
    content: '',
    pinned: false,
    createdAt: now,
    updatedAt: now,
  }
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  }
  const md = `${d.getMonth() + 1}月${d.getDate()}日`
  return d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}年${md}`
}

type SaveState = 'idle' | 'saving' | 'saved'

const SAVE_LABEL: Record<SaveState, string> = {
  idle: '',
  saving: '保存中…',
  saved: '已保存',
}

function App() {
  const [notes, setNotes] = useState<Note[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [maximized, setMaximized] = useState(false)
  const saveTimer = useRef<number | undefined>(undefined)
  const pendingNote = useRef<Note | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    listNotes().then((list) => {
      if (cancelled) return
      setNotes(list)
      setActiveId(list[0]?.id ?? null)
      setLoaded(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    window.desktop?.window.onMaximizeChange(setMaximized)
  }, [])

  const scheduleSave = useCallback((note: Note) => {
    pendingNote.current = note
    setSaveState('saving')
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      const toSave = pendingNote.current
      pendingNote.current = null
      if (!toSave) return
      saveNote(toSave).then(() => setSaveState('saved'))
    }, SAVE_DELAY)
  }, [])

  const handleCreate = async () => {
    const note = createNote()
    await saveNote(note)
    setNotes([note, ...notes])
    setActiveId(note.id)
    requestAnimationFrame(() => titleRef.current?.focus())
  }

  const handleDelete = async (id: string) => {
    const target = notes.find((n) => n.id === id)
    if (!target) return
    const label = target.title.trim() || '未命名便签'
    if (!window.confirm(`确定删除便签「${label}」？`)) return
    await removeNote(id)
    const next = notes.filter((n) => n.id !== id)
    setNotes(next)
    if (activeId === id) setActiveId(next[0]?.id ?? null)
  }

  const updateActive = (patch: Partial<Pick<Note, 'title' | 'content'>>) => {
    if (!activeId) return
    const current = notes.find((n) => n.id === activeId)
    if (!current) return
    const nextNote: Note = { ...current, ...patch, updatedAt: Date.now() }
    setNotes((prev) => prev.map((n) => (n.id === activeId ? nextNote : n)))
    scheduleSave(nextNote)
  }

  const activeNote = notes.find((n) => n.id === activeId) ?? null

  return (
    <div className="app">
      <header className="titlebar">
        <div className="titlebar-title">
          <span className="app-badge" aria-hidden="true" />
          便签
        </div>
        {isDesktop && (
          <div className="window-controls">
            <button
              type="button"
              aria-label="最小化"
              onClick={() => window.desktop?.window.minimize()}
            >
              <svg viewBox="0 0 24 24">
                <path d="M6 12h12" />
              </svg>
            </button>
            <button
              type="button"
              aria-label={maximized ? '还原' : '最大化'}
              onClick={() => window.desktop?.window.toggleMaximize()}
            >
              {maximized ? (
                <svg viewBox="0 0 24 24">
                  <path d="M9 8V6a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-2" />
                  <rect x="5" y="9" width="10" height="10" rx="1" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24">
                  <rect x="6" y="6" width="12" height="12" rx="1" />
                </svg>
              )}
            </button>
            <button
              type="button"
              className="close"
              aria-label="关闭"
              onClick={() => window.desktop?.window.close()}
            >
              <svg viewBox="0 0 24 24">
                <path d="M7 7l10 10M17 7L7 17" />
              </svg>
            </button>
          </div>
        )}
      </header>

      <div className="workspace">
        <aside className="sidebar">
          <div className="sidebar-head">
            <button type="button" className="new-btn" onClick={handleCreate}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              新建便签
            </button>
          </div>
          <ul className="note-list">
            {notes.map((note) => (
              <li key={note.id}>
                <button
                  type="button"
                  className={`note-item${note.id === activeId ? ' active' : ''}`}
                  onClick={() => setActiveId(note.id)}
                >
                  <div className="note-item-title">
                    {note.title.trim() || '未命名便签'}
                  </div>
                  <div className="note-item-preview">
                    {note.content.replace(/\s+/g, ' ').trim() || '无内容'}
                  </div>
                  <div className="note-item-time">
                    {formatTime(note.updatedAt)}
                  </div>
                </button>
                <button
                  type="button"
                  className="note-item-del"
                  aria-label="删除便签"
                  onClick={() => handleDelete(note.id)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M7 7l10 10M17 7L7 17" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
          {loaded && notes.length === 0 && (
            <div className="sidebar-empty">还没有便签</div>
          )}
        </aside>

        <main className="editor">
          {activeNote ? (
            <div className="paper">
              <div className="paper-top">
                <input
                  ref={titleRef}
                  className="note-title"
                  placeholder="标题"
                  value={activeNote.title}
                  onChange={(e) => updateActive({ title: e.target.value })}
                />
                <button
                  type="button"
                  className="delete-btn"
                  aria-label="删除便签"
                  onClick={() => handleDelete(activeNote.id)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 7h16" />
                    <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                    <path d="M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12" />
                    <path d="M10 11v5M14 11v5" />
                  </svg>
                </button>
              </div>
              <textarea
                className="note-content"
                placeholder="写点什么…"
                value={activeNote.content}
                onChange={(e) => updateActive({ content: e.target.value })}
              />
              <footer className="editor-footer">
                <span>{SAVE_LABEL[saveState]}</span>
                <span>更新于 {formatTime(activeNote.updatedAt)}</span>
              </footer>
            </div>
          ) : (
            loaded && (
              <div className="empty">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 4h14a1 1 0 0 1 1 1v9.5L14.5 20H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" />
                  <path d="M14.5 20v-4.5a1 1 0 0 1 1-1H20" />
                  <path d="M8 9h8M8 12.5h5" />
                </svg>
                <p>还没有便签，新建一张开始记录吧</p>
                <button type="button" className="empty-btn" onClick={handleCreate}>
                  新建便签
                </button>
              </div>
            )
          )}
        </main>
      </div>
    </div>
  )
}

export default App
