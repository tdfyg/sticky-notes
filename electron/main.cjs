const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('node:path')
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

function registerIpc() {
  ipcMain.handle('notes:list', (_event, filters) => notesDb.list(filters))
  ipcMain.handle('notes:get', (_event, id) => notesDb.get(id))
  ipcMain.handle('notes:save', (_event, note) => notesDb.save(note))
  ipcMain.handle('notes:delete', (_event, id) => notesDb.remove(id))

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
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
