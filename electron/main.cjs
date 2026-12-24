const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  ipcMain,
  nativeImage,
  screen,
} = require('electron')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const notesDb = require('./db.cjs')

// 固定应用名，让 userData 目录统一为 %APPDATA%\便签（开发版与打包版一致）
app.setName('便签')

const isDev = process.argv.includes('--dev')
// 开发模式下由 scripts/dev.mjs 通过环境变量传入实际地址（端口动态分配）
const DEV_URL = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173'

let mainWindow = null

function initDb() {
  const dir = app.getPath('userData')
  notesDb.init(path.join(dir, 'notes.db'), path.join(dir, 'notes.json'))
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 760,
    minHeight: 500,
    frame: false,
    backgroundColor: '#f1ece2',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('maximize', () =>
    mainWindow?.webContents.send('window:maximized', true),
  )
  mainWindow.on('unmaximize', () =>
    mainWindow?.webContents.send('window:maximized', false),
  )
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (isDev) {
    mainWindow.loadURL(DEV_URL)
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }
}

const pinWindows = new Map()

let tray = null

function showMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  } else {
    createWindow()
  }
}

function createTray() {
  const icon = nativeImage.createFromPath(
    path.join(__dirname, 'assets', 'tray.ico'),
  )
  tray = new Tray(icon)
  tray.setToolTip('便签')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示便笺列表', click: () => showMainWindow() },
      { label: '新建便签', click: () => createPinnedNote() },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() },
    ]),
  )
  tray.on('click', () => showMainWindow())
}

function broadcast(channel, payload, excludeWebContentsId) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.webContents.id !== excludeWebContentsId) {
      win.webContents.send(channel, payload)
    }
  }
}

function openPinWindow(noteId) {
  const existing = pinWindows.get(noteId)
  if (existing && !existing.isDestroyed()) {
    existing.show()
    existing.focus()
    return
  }
  const { workArea } = screen.getPrimaryDisplay()
  const offset = pinWindows.size * 28
  const win = new BrowserWindow({
    width: 300,
    height: 320,
    minWidth: 220,
    minHeight: 180,
    x: Math.max(workArea.x, workArea.x + workArea.width - 324 - offset),
    y: workArea.y + 48 + offset,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: '#fff3c4',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  pinWindows.set(noteId, win)
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => {
    pinWindows.delete(noteId)
    // 直接关闭窗口也视为取消钉住
    if (notesDb.get(noteId)?.pinned) {
      notesDb.setPinned(noteId, false)
      broadcast('pin:changed', { id: noteId, pinned: false })
    }
  })
  if (isDev) {
    win.loadURL(`${DEV_URL}?pin=${encodeURIComponent(noteId)}`)
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
      query: { pin: noteId },
    })
  }
}

function closePinWindow(noteId) {
  const win = pinWindows.get(noteId)
  if (win && !win.isDestroyed()) win.close()
}

/** 快速新建一条便签并钉在桌面 */
function createPinnedNote() {
  const now = Date.now()
  const note = {
    id: randomUUID(),
    title: '',
    content: '',
    pinned: true,
    createdAt: now,
    updatedAt: now,
  }
  notesDb.save(note)
  openPinWindow(note.id)
  broadcast('notes:created', note)
}

function registerIpc() {
  ipcMain.handle('notes:list', (_event, filters) => notesDb.list(filters))
  ipcMain.handle('notes:get', (_event, id) => notesDb.get(id))
  ipcMain.handle('notes:save', (event, note) => {
    const result = notesDb.save(note)
    broadcast('notes:saved', note, event.sender.id)
    return result
  })
  ipcMain.handle('notes:delete', (_event, id) => {
    notesDb.remove(id)
    closePinWindow(id)
  })

  ipcMain.handle('pin:toggle', (_event, id) => {
    const note = notesDb.get(id)
    if (!note) return false
    const pinned = !note.pinned
    notesDb.setPinned(id, pinned)
    if (pinned) openPinWindow(id)
    else closePinWindow(id)
    broadcast('pin:changed', { id, pinned })
    return pinned
  })

  ipcMain.on('main:show', () => showMainWindow())
  ipcMain.on('pin:create', () => createPinnedNote())

  ipcMain.on('window:minimize', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })
  ipcMain.on('window:toggle-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on('window:close', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })
}

app.whenReady().then(() => {
  initDb()
  registerIpc()
  createTray()
  createWindow()

  // 恢复上次钉在桌面的便签
  for (const note of notesDb.list()) {
    if (note.pinned) openPinWindow(note.id)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  // 应用常驻托盘，关闭全部窗口不退出；通过托盘菜单「退出」结束进程
})
