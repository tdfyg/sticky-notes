const fs = require('node:fs')
const { DatabaseSync } = require('node:sqlite')

let db = null

const NOTE_COLUMNS =
  'id, title, content, pinned, created_at AS createdAt, updated_at AS updatedAt'

function toNote(row) {
  return row ? { ...row, pinned: Boolean(row.pinned) } : null
}

/** 打开数据库并建表；首次建库时若存在旧版 notes.json 则自动导入 */
function init(dbFile, legacyJsonFile) {
  const existed = fs.existsSync(dbFile)
  db = new DatabaseSync(dbFile)
  db.exec(`
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `)
  if (!existed && legacyJsonFile) migrateFromJson(legacyJsonFile)
  return db
}

function migrateFromJson(jsonFile) {
  if (!fs.existsSync(jsonFile)) return
  try {
    const data = JSON.parse(fs.readFileSync(jsonFile, 'utf-8'))
    if (Array.isArray(data) && data.length > 0) {
      const insert = db.prepare(
        'INSERT OR REPLACE INTO notes (id, title, content, pinned, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)',
      )
      for (const n of data) {
        insert.run(
          n.id,
          n.title ?? '',
          n.content ?? '',
          n.createdAt ?? Date.now(),
          n.updatedAt ?? Date.now(),
        )
      }
    }
    fs.renameSync(jsonFile, `${jsonFile}.migrated`)
    console.log(`[db] 已从 notes.json 迁移 ${data.length ?? 0} 条便签`)
  } catch (err) {
    console.error('[db] 迁移 notes.json 失败:', err)
  }
}

/** 查询便签：query 为标题/内容模糊匹配，date（YYYY-MM-DD）按创建日期筛选 */
function list({ query, date } = {}) {
  const where = []
  const params = []
  const q = (query ?? '').trim()
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`
    where.push("(title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\')")
    params.push(like, like)
  }
  if (date) {
    const [y, m, d] = date.split('-').map(Number)
    if (y && m && d) {
      const start = new Date(y, m - 1, d).getTime()
      const end = new Date(y, m - 1, d + 1).getTime()
      where.push('created_at >= ? AND created_at < ?')
      params.push(start, end)
    }
  }
  const sql = `SELECT ${NOTE_COLUMNS} FROM notes${
    where.length ? ` WHERE ${where.join(' AND ')}` : ''
  } ORDER BY created_at DESC`
  return db.prepare(sql).all(...params).map(toNote)
}

function get(id) {
  return toNote(
    db.prepare(`SELECT ${NOTE_COLUMNS} FROM notes WHERE id = ?`).get(id),
  )
}

function save(note) {
  db.prepare(
    `INSERT INTO notes (id, title, content, pinned, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       content = excluded.content,
       updated_at = excluded.updated_at`,
  ).run(
    note.id,
    note.title ?? '',
    note.content ?? '',
    note.pinned ? 1 : 0,
    note.createdAt ?? Date.now(),
    note.updatedAt ?? Date.now(),
  )
  return true
}

function remove(id) {
  db.prepare('DELETE FROM notes WHERE id = ?').run(id)
}

function setPinned(id, pinned) {
  db.prepare('UPDATE notes SET pinned = ? WHERE id = ?').run(
    pinned ? 1 : 0,
    id,
  )
}

module.exports = { init, list, get, save, remove, setPinned }
