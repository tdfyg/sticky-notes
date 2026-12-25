const { app, net, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

// 启动后延迟检测，避免拖慢启动
const STARTUP_CHECK_DELAY = 3000
// 点击「立即安装」后稍等片刻，让渲染进程把防抖保存（400ms）中的编辑落库
const INSTALL_DELAY = 600
// 下载进度广播节流
const PROGRESS_THROTTLE = 150
const GITHUB_RELEASES_PAGE = 'https://github.com/tdfyg/sticky-notes/releases'
const GITHUB_LATEST_API =
  'https://api.github.com/repos/tdfyg/sticky-notes/releases/latest'

let broadcast = () => {}
let state = null
let initialized = false
let portable = false
let autoUpdater = null
let logFile = null
let checkInFlight = null
let manualCheck = false
let downloading = false
let installing = false
let startupTimer = null
let lastProgressAt = 0
let lastHandledError = null

function log(...parts) {
  const text = parts
    .map((part) => {
      if (part instanceof Error) return part.stack || part.message
      if (typeof part === 'string') return part
      try {
        return JSON.stringify(part)
      } catch {
        return String(part)
      }
    })
    .join(' ')
  const line = `[updater] ${new Date().toISOString()} ${text}`
  console.log(line)
  try {
    if (!logFile) logFile = path.join(app.getPath('userData'), 'updater.log')
    const stat = fs.statSync(logFile, { throwIfNoEntry: false })
    if (stat && stat.size > 1024 * 1024) fs.writeFileSync(logFile, '')
    fs.appendFileSync(logFile, `${line}\n`)
  } catch {
    // 日志写入失败不影响更新流程
  }
}

function createInitialState() {
  return {
    status: 'idle',
    currentVersion: app.getVersion(),
    version: null,
    releaseUrl: GITHUB_RELEASES_PAGE,
    portable: false,
    percent: 0,
    transferred: 0,
    total: 0,
    stage: null,
    dismissed: false,
    checkedAt: 0,
  }
}

function getState() {
  if (!state) state = createInitialState()
  return state
}

function setState(patch) {
  state = { ...getState(), ...patch }
  broadcast('update:state', state)
  return state
}

function parseVersion(input) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/i.exec(String(input ?? '').trim())
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function compareVersions(a, b) {
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  if (!pa || !pb) return 0
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1
  }
  return 0
}

function handleUpdaterError(err) {
  // electron-updater 可能对同一个错误同时触发 error 事件并 reject，只处理一次
  if (err === lastHandledError) return
  lastHandledError = err
  log('更新出错:', err)
  const wasDownloading = downloading
  const manual = manualCheck
  downloading = false
  manualCheck = false
  if (wasDownloading) {
    setState({
      status: 'error',
      stage: 'download',
      dismissed: false,
      checkedAt: Date.now(),
    })
  } else if (manual) {
    setState({
      status: 'error',
      stage: 'check',
      dismissed: false,
      checkedAt: Date.now(),
    })
  } else if (state?.status === 'checking') {
    setState({ status: 'idle', stage: null })
  }
}

function setupAutoUpdater() {
  const { autoUpdater: updater } = require('electron-updater')
  autoUpdater = updater

  // 由用户确认后再下载；退出应用时自动安装已下载的更新
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  // 只接受正式版，忽略预发布版本与降级
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = false
  autoUpdater.logger = {
    info: (...args) => log('info', ...args),
    warn: (...args) => log('warn', ...args),
    error: (err) =>
      log('error', err instanceof Error ? err.message : String(err)),
    debug: () => {},
  }

  autoUpdater.on('update-available', (info) => {
    manualCheck = false
    log(`发现新版本 v${info?.version ?? '未知'}`)
    setState({
      status: 'available',
      version: info?.version ?? null,
      releaseUrl: GITHUB_RELEASES_PAGE,
      portable: false,
      dismissed: false,
      stage: null,
      percent: 0,
      transferred: 0,
      total: 0,
      checkedAt: Date.now(),
    })
  })

  autoUpdater.on('update-not-available', () => {
    const manual = manualCheck
    manualCheck = false
    if (manual) {
      setState({
        status: 'not-available',
        dismissed: false,
        stage: null,
        checkedAt: Date.now(),
      })
    } else {
      log('启动检查：当前已是最新版本')
    }
  })

  autoUpdater.on('download-progress', (progress) => {
    const now = Date.now()
    if (now - lastProgressAt < PROGRESS_THROTTLE) return
    lastProgressAt = now
    setState({
      status: 'downloading',
      percent: Math.max(0, Math.min(100, Math.round(progress?.percent ?? 0))),
      transferred: progress?.transferred ?? 0,
      total: progress?.total ?? 0,
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    downloading = false
    log(`新版本 v${info?.version ?? state?.version ?? ''} 下载完成`)
    setState({
      status: 'downloaded',
      version: info?.version ?? state?.version ?? null,
      dismissed: false,
      stage: null,
      percent: 100,
      checkedAt: Date.now(),
    })
  })

  autoUpdater.on('error', (err) => {
    handleUpdaterError(err)
  })
}

/** 便携版无法原地替换运行中的 exe，只通过 GitHub API 检测正式版并引导手动下载 */
async function checkPortable() {
  try {
    const res = await net.fetch(GITHUB_LATEST_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'sticky-notes',
      },
    })
    if (!res.ok) throw new Error(`GitHub API 响应 ${res.status}`)
    const release = await res.json()
    const tag =
      typeof release?.tag_name === 'string' ? release.tag_name.trim() : ''
    const latest = tag.replace(/^v/i, '')
    const stable = !release?.draft && !release?.prerelease
    if (
      !stable ||
      !parseVersion(latest) ||
      compareVersions(latest, state.currentVersion) <= 0
    ) {
      log(`便携版检查：当前已是最新版本（远端 tag=${tag || '未知'}）`)
      if (manualCheck) {
        setState({
          status: 'not-available',
          dismissed: false,
          stage: null,
          checkedAt: Date.now(),
        })
      } else if (state.status === 'checking') {
        setState({ status: 'idle', stage: null })
      }
      return state
    }
    log(`便携版检查：发现新版本 v${latest}`)
    setState({
      status: 'available',
      version: latest,
      releaseUrl:
        typeof release?.html_url === 'string' && release.html_url
          ? release.html_url
          : GITHUB_RELEASES_PAGE,
      portable: true,
      dismissed: false,
      stage: null,
      checkedAt: Date.now(),
    })
  } catch (err) {
    log('便携版检查失败:', err)
    if (manualCheck) {
      setState({
        status: 'error',
        stage: 'check',
        dismissed: false,
        checkedAt: Date.now(),
      })
    } else if (state.status === 'checking') {
      setState({ status: 'idle', stage: null })
    }
  }
  return state
}

function init(options = {}) {
  if (initialized) return
  initialized = true
  broadcast = options.broadcast ?? (() => {})
  state = createInitialState()
  portable = Boolean(app.isPackaged && process.env.PORTABLE_EXECUTABLE_DIR)
  state.portable = portable

  if (!app.isPackaged) {
    log('开发模式，跳过自动更新检测')
    return
  }

  log(
    `初始化自动更新（${portable ? '便携版' : '安装版'}，当前版本 v${state.currentVersion}）`,
  )
  if (!portable) setupAutoUpdater()

  // 软件启动后自动检测一次
  startupTimer = setTimeout(() => {
    startupTimer = null
    checkForUpdates({ manual: false }).catch((err) =>
      log('启动检测异常:', err),
    )
  }, STARTUP_CHECK_DELAY)
}

function checkForUpdates({ manual = false } = {}) {
  getState()
  if (!app.isPackaged) return Promise.resolve(state)

  if (manual) {
    if (startupTimer) {
      clearTimeout(startupTimer)
      startupTimer = null
    }
    if (
      state.status === 'available' ||
      state.status === 'downloading' ||
      state.status === 'downloaded'
    ) {
      if (state.dismissed) {
        setState({ dismissed: false, checkedAt: Date.now() })
      }
      return Promise.resolve(state)
    }
    setState({
      status: 'checking',
      stage: 'check',
      dismissed: false,
      checkedAt: Date.now(),
    })
    manualCheck = true
  }

  if (checkInFlight) return checkInFlight

  if (portable) {
    checkInFlight = checkPortable().finally(() => {
      checkInFlight = null
      manualCheck = false
    })
    return checkInFlight
  }

  if (!autoUpdater) return Promise.resolve(state)
  log(manual ? '手动检查更新' : '启动检查更新')
  checkInFlight = autoUpdater
    .checkForUpdates()
    .catch((err) => {
      handleUpdaterError(err)
    })
    .then(() => state)
    .finally(() => {
      checkInFlight = null
      manualCheck = false
    })
  return checkInFlight
}

async function downloadUpdate() {
  getState()
  if (!app.isPackaged || portable || !autoUpdater) return state
  if (downloading || state.status === 'downloaded') return state
  if (
    state.status !== 'available' &&
    !(state.status === 'error' && state.stage === 'download')
  ) {
    return state
  }

  downloading = true
  lastProgressAt = 0
  log('开始下载更新')
  setState({
    status: 'downloading',
    dismissed: false,
    stage: null,
    percent: 0,
    transferred: 0,
    total: 0,
    checkedAt: Date.now(),
  })
  try {
    await autoUpdater.downloadUpdate()
  } catch (err) {
    handleUpdaterError(err)
  }
  return state
}

function installNow() {
  if (!app.isPackaged || portable || !autoUpdater) return false
  if (installing || state?.status !== 'downloaded') return false
  installing = true
  log('用户选择立即安装更新')
  setTimeout(() => {
    try {
      autoUpdater.quitAndInstall(true, true)
    } catch (err) {
      log('立即安装失败:', err)
      installing = false
      setState({ status: 'downloaded', dismissed: false, checkedAt: Date.now() })
    }
  }, INSTALL_DELAY)
  return true
}

function dismiss() {
  getState()
  if (
    state.status === 'idle' ||
    state.status === 'checking' ||
    state.status === 'downloading'
  ) {
    return
  }
  setState({ dismissed: true })
}

/**
 * 主窗口销毁（关闭到托盘）时清理一次性提示，避免从托盘重新打开主窗口时
 * 重复展示上一次的检测结果（看起来像又重新检测了一次）。
 */
function onMainWindowClosed() {
  getState()
  if (state.status === 'checking' || state.status === 'not-available') {
    // 手动检查的瞬时状态不跨窗口保留，并忽略本次检查后续的提示更新
    manualCheck = false
    state = { ...state, status: 'idle', stage: null, dismissed: false }
    return
  }
  if (
    (state.status === 'available' ||
      state.status === 'downloaded' ||
      state.status === 'error') &&
    !state.dismissed
  ) {
    // 提示随主窗口关闭而消失，记为已处理；托盘「检查更新」可重新唤出
    setState({ dismissed: true })
  }
}

function openReleasePage() {
  const url = state?.releaseUrl || GITHUB_RELEASES_PAGE
  shell.openExternal(url).catch((err) => log('打开发布页失败:', err))
}

module.exports = {
  init,
  getState,
  checkForUpdates,
  downloadUpdate,
  installNow,
  dismiss,
  onMainWindowClosed,
  openReleasePage,
  // 供单元测试使用
  parseVersion,
  compareVersions,
}
