import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import './App.css'
import UpdateNotice from './UpdateNotice'
import {
  isDesktop,
  listNotes,
  removeNote,
  saveNote,
  togglePin,
} from './noteStore'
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

const INDENT = '  '

interface TextChange {
  at: number
  insert: number
  remove: number
}

function mapPosition(pos: number, changes: TextChange[]): number {
  let next = pos
  for (const change of changes) {
    if (change.insert > 0) {
      if (change.at <= pos) next += change.insert
    } else if (change.at < pos) {
      next -= Math.min(change.remove, pos - change.at)
    }
  }
  return next
}

function indentBlock(
  value: string,
  start: number,
  end: number,
  outdent: boolean,
): { next: string; start: number; end: number } | null {
  const lineStart = value.lastIndexOf('\n', start - 1) + 1
  // 选区正好结束在行首时，不把下一行计入缩进范围
  const blockEnd = end > start && value[end - 1] === '\n' ? end - 1 : end
  const nl = value.indexOf('\n', blockEnd)
  const lineEnd = nl === -1 ? value.length : nl

  const changes: TextChange[] = []
  let lineOffset = lineStart
  for (const line of value.slice(lineStart, lineEnd).split('\n')) {
    if (outdent) {
      const remove = line.startsWith('\t')
        ? 1
        : Math.min(/^ +/.exec(line)?.[0].length ?? 0, INDENT.length)
      if (remove > 0) changes.push({ at: lineOffset, insert: 0, remove })
    } else {
      changes.push({ at: lineOffset, insert: INDENT.length, remove: 0 })
    }
    lineOffset += line.length + 1
  }
  if (changes.length === 0) return null

  let next = ''
  let prev = 0
  for (const change of changes) {
    next += value.slice(prev, change.at)
    if (change.insert > 0) next += INDENT
    prev = change.at + change.remove
  }
  next += value.slice(prev)

  return {
    next,
    start: mapPosition(start, changes),
    end: mapPosition(end, changes),
  }
}

function handleTabKey(
  e: KeyboardEvent<HTMLTextAreaElement>,
  onValueChange: (value: string) => void,
) {
  if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return
  e.preventDefault()
  const el = e.currentTarget
  const { value } = el
  const start = el.selectionStart
  const end = el.selectionEnd

  let next: string
  let nextStart: number
  let nextEnd: number

  if (!e.shiftKey && start === end) {
    next = value.slice(0, start) + INDENT + value.slice(end)
    nextStart = nextEnd = start + INDENT.length
  } else {
    const result = indentBlock(value, start, end, e.shiftKey)
    if (!result) return
    next = result.next
    nextStart = result.start
    nextEnd = result.end
  }

  onValueChange(next)
  requestAnimationFrame(() => {
    el.setSelectionRange(nextStart, nextEnd)
  })
}

function MainApp() {
  const [notes, setNotes] = useState<Note[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [maximized, setMaximized] = useState(false)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [date, setDate] = useState('')
  const [listTick, setListTick] = useState(0)
  const [previewing, setPreviewing] = useState(false)
  const saveTimer = useRef<number | undefined>(undefined)
  const pendingNote = useRef<Note | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 200)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let cancelled = false
    listNotes({ query: debouncedSearch, date }).then((list) => {
      if (cancelled) return
      setNotes(list)
      setActiveId((cur) =>
        cur && list.some((n) => n.id === cur) ? cur : (list[0]?.id ?? null),
      )
      setLoaded(true)
    })
    return () => {
      cancelled = true
    }
  }, [debouncedSearch, date, listTick])

  useEffect(() => {
    window.desktop?.window.onMaximizeChange(setMaximized)
  }, [])

  useEffect(() => {
    // 其他窗口（钉在桌面小窗）保存或钉住状态变化时同步
    window.desktop?.notes.onSaved((note) => {
      setNotes((prev) => prev.map((n) => (n.id === note.id ? note : n)))
    })
    window.desktop?.pin.onChanged(({ id, pinned }) => {
      setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, pinned } : n)))
    })
    window.desktop?.notes.onCreated(() => {
      // 托盘 / 钉窗快速新建的便签，重新拉取列表
      setListTick((t) => t + 1)
    })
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
    // 新建时清空筛选，保证新便签可见
    setSearch('')
    setDebouncedSearch('')
    setDate('')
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

  const handlePin = async (id: string) => {
    const pinned = await togglePin(id)
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, pinned } : n)))
  }

  const activeNote = notes.find((n) => n.id === activeId) ?? null
  const hasFilter = Boolean(debouncedSearch.trim() || date)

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

      {isDesktop && <UpdateNotice />}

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
          <div className="filters">
            <div className="search-box">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="6" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <input
                placeholder="搜索便签…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="清空搜索"
                  onClick={() => setSearch('')}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M7 7l10 10M17 7L7 17" />
                  </svg>
                </button>
              )}
            </div>
            <div className="date-row">
              <input
                type="date"
                value={date}
                title="按创建日期筛选"
                aria-label="按创建日期筛选"
                onChange={(e) => setDate(e.target.value)}
              />
              {date && (
                <button
                  type="button"
                  className="date-clear"
                  onClick={() => setDate('')}
                >
                  清除
                </button>
              )}
            </div>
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
            <div className="sidebar-empty">
              {hasFilter ? '没有匹配的便签' : '还没有便签'}
            </div>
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
                  className={`icon-btn preview-toggle${previewing ? ' active' : ''}`}
                  aria-label={previewing ? '返回编辑' : '预览'}
                  title={previewing ? '返回编辑' : '预览'}
                  onClick={() => setPreviewing((v) => !v)}
                >
                  {previewing ? (
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M4 20l4.5-1 10.3-10.3a2.15 2.15 0 0 0-3.05-3.05L5.5 15.9 4 20z" />
                      <path d="M13.5 7.5l3 3" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
                      <circle cx="12" cy="12" r="2.8" />
                    </svg>
                  )}
                </button>
                {isDesktop && (
                  <button
                    type="button"
                    className={`icon-btn${activeNote.pinned ? ' active' : ''}`}
                    aria-label={activeNote.pinned ? '取消钉在桌面' : '钉在桌面'}
                    title={activeNote.pinned ? '取消钉在桌面' : '钉在桌面'}
                    onClick={() => handlePin(activeNote.id)}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M9 4h6l-1 6 3 3v1H7v-1l3-3-1-6z" />
                      <path d="M12 14v6" />
                    </svg>
                  </button>
                )}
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
              {previewing ? (
                <div className="note-preview markdown-body">
                  {activeNote.content.trim() ? (
                    <Markdown remarkPlugins={[remarkGfm]}>
                      {activeNote.content}
                    </Markdown>
                  ) : (
                    <p className="preview-empty">没有内容</p>
                  )}
                </div>
              ) : (
                <textarea
                  className="note-content"
                  placeholder="写点什么…"
                  value={activeNote.content}
                  onChange={(e) => updateActive({ content: e.target.value })}
                  onKeyDown={(e) =>
                    handleTabKey(e, (content) => updateActive({ content }))
                  }
                />
              )}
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
                <p>
                  {hasFilter
                    ? '没有符合条件的便签'
                    : '还没有便签，新建一张开始记录吧'}
                </p>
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

function PinNote({ noteId }: { noteId: string }) {
  const [note, setNote] = useState<Note | null>(null)
  const [missing, setMissing] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const saveTimer = useRef<number | undefined>(undefined)
  const pendingNote = useRef<Note | null>(null)

  useEffect(() => {
    let cancelled = false
    window.desktop?.notes.get(noteId).then((n) => {
      if (cancelled) return
      if (n) setNote(n)
      else setMissing(true)
    })
    window.desktop?.notes.onSaved((incoming) => {
      if (incoming.id !== noteId) return
      setNote((cur) =>
        cur && incoming.updatedAt > cur.updatedAt ? incoming : cur,
      )
    })
    return () => {
      cancelled = true
    }
  }, [noteId])

  const update = (patch: Partial<Pick<Note, 'title' | 'content'>>) => {
    if (!note) return
    const next: Note = { ...note, ...patch, updatedAt: Date.now() }
    setNote(next)
    pendingNote.current = next
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      const toSave = pendingNote.current
      pendingNote.current = null
      if (toSave) saveNote(toSave)
    }, SAVE_DELAY)
  }

  if (missing) {
    return (
      <div className="pin-window">
        <div className="pin-bar">
          <span className="pin-bar-title">便签</span>
        </div>
        <div className="pin-missing">便签不存在或已被删除</div>
      </div>
    )
  }
  if (!note) return null

  return (
    <div className="pin-window">
      <div className="pin-bar">
        <span className="pin-bar-title">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 4h6l-1 6 3 3v1H7v-1l3-3-1-6z" />
            <path d="M12 14v6" />
          </svg>
          钉在桌面
        </span>
        <div className="pin-actions">
          <button
            type="button"
            className="pin-action"
            aria-label={previewing ? '返回编辑' : '预览'}
            title={previewing ? '返回编辑' : '预览'}
            onClick={() => setPreviewing((v) => !v)}
          >
            {previewing ? (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 20l4.5-1 10.3-10.3a2.15 2.15 0 0 0-3.05-3.05L5.5 15.9 4 20z" />
                <path d="M13.5 7.5l3 3" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
                <circle cx="12" cy="12" r="2.8" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="pin-action"
            aria-label="便签列表"
            title="便签列表"
            onClick={() => window.desktop?.pin.showMain()}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 7h14M5 12h14M5 17h14" />
            </svg>
          </button>
          <button
            type="button"
            className="pin-action"
            aria-label="新建便签"
            title="新建便签"
            onClick={() => window.desktop?.pin.create()}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
          <button
            type="button"
            className="pin-close"
            aria-label="取消钉住"
            title="取消钉住"
            onClick={() => window.desktop?.pin.toggle(noteId)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 7l10 10M17 7L7 17" />
            </svg>
          </button>
        </div>
      </div>
      <input
        className="pin-title"
        placeholder="标题"
        value={note.title}
        onChange={(e) => update({ title: e.target.value })}
      />
      {previewing ? (
        <div className="pin-preview markdown-body">
          {note.content.trim() ? (
            <Markdown remarkPlugins={[remarkGfm]}>{note.content}</Markdown>
          ) : (
            <p className="preview-empty">没有内容</p>
          )}
        </div>
      ) : (
        <textarea
          className="pin-content"
          placeholder="写点什么…"
          value={note.content}
          onChange={(e) => update({ content: e.target.value })}
          onKeyDown={(e) =>
            handleTabKey(e, (content) => update({ content }))
          }
        />
      )}
    </div>
  )
}

const pinNoteId = new URLSearchParams(window.location.search).get('pin')

function App() {
  return pinNoteId ? <PinNote noteId={pinNoteId} /> : <MainApp />
}

export default App
