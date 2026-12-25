const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  ipcMain,
  nativeImage,
  screen,
  shell,
} = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const notesDb = require('./db.cjs')
const updater = require('./updater.cjs')

// 固定应用名，让 userData 目录统一为 %APPDATA%\便签（开发版与打包版一致）
app.setName('便签')
// 与安装器创建快捷方式时的 AppUserModelID 保持一致，保证任务栏归组与图标显示正常
app.setAppUserModelId('com.local.sticky-notes')

// 运行时图标（窗口任务栏图标 + 托盘），打进 asar 的 electron/assets 下
const APP_ICON = path.join(__dirname, 'assets', 'tray.ico')

const isDev = process.argv.includes('--dev')
// 开发模式下由 scripts/dev.mjs 通过环境变量传入实际地址（端口动态分配）
const DEV_URL = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173'

let mainWindow = null

/**
 * 数据目录：打包版存到安装目录（便携版为 exe 所在目录）下的 data 文件夹，
 * 整个目录拷走即可迁移；开发模式沿用系统用户数据目录。
 */
function resolveDataDir() {
  if (!app.isPackaged) return app.getPath('userData')
  const exeDir =
    process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(app.getPath('exe'))
  const dir = path.join(exeDir, 'data')
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.accessSync(dir, fs.constants.W_OK)
    return dir
  } catch {
    // 安装目录不可写（如装在 Program Files 且非管理员运行）时回退到用户数据目录
    return app.getPath('userData')
  }
}

function initDb() {
  const dir = resolveDataDir()
  const dbFile = path.join(dir, 'notes.db')
  // 旧版本数据存在 %APPDATA%\便签，首次启动时自动拷贝迁移一次
  if (app.isPackaged && dir !== app.getPath('userData')) {
    const legacyDb = path.join(app.getPath('userData'), 'notes.db')
    if (!fs.existsSync(dbFile) && fs.existsSync(legacyDb)) {
      try {
        fs.copyFileSync(legacyDb, dbFile)
      } catch (err) {
        console.error('[db] 迁移旧数据失败:', err)
      }
    }
  }
  notesDb.init(dbFile, path.join(dir, 'notes.json'))
}

/** 外部链接交给系统浏览器打开，阻止窗口内跳转 */
function setupLinks(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url)
    }
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault()
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url)
    }
  })
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 760,
    minHeight: 500,
    frame: false,
    icon: APP_ICON,
    backgroundColor: '#f1ece2',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  setupLinks(mainWindow)
  mainWindow.on('maximize', () =>
    mainWindow?.webContents.send('window:maximized', true),
  )
  mainWindow.on('unmaximize', () =>
    mainWindow?.webContents.send('window:maximized', false),
  )
  mainWindow.on('closed', () => {
    mainWindow = null
    updater.onMainWindowClosed()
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
  const icon = nativeImage.createFromPath(APP_ICON)
  tray = new Tray(icon)
  tray.setToolTip('便签')
  const template = [
    { label: '显示便签列表', click: () => showMainWindow() },
    { label: '新建便签', click: () => createPinnedNote() },
    { type: 'separator' },
  ]
  if (app.isPackaged) {
    template.push(
      {
        label: '检查更新',
        click: () => {
          showMainWindow()
          updater.checkForUpdates({ manual: true }).catch(() => {})
        },
      },
      { type: 'separator' },
    )
  }
  template.push({ label: '退出', click: () => app.quit() })
  tray.setContextMenu(Menu.buildFromTemplate(template))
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
    icon: APP_ICON,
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
  setupLinks(win)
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

  ipcMain.handle('update:get-state', () => updater.getState())
  ipcMain.handle('update:check', () => updater.checkForUpdates({ manual: true }))
  ipcMain.handle('update:download', () => updater.downloadUpdate())
  ipcMain.handle('update:install', () => updater.installNow())
  ipcMain.on('update:dismiss', () => updater.dismiss())
  ipcMain.on('update:open-release', () => updater.openReleasePage())
}

// 单实例：已有实例在运行时，新实例直接退出，并唤起已有实例的主窗口
if (!app.requestSingleInstanceLock()) {
  console.error('[app] 已存在运行中的实例，本次启动退出')
  app.quit()
} else {
  app.on('second-instance', () => showMainWindow())

  app.whenReady().then(() => {
    console.log('[app] ready')
    initDb()
    registerIpc()
    updater.init({ broadcast })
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
}
