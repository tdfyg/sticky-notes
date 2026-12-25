import { useEffect, useState } from 'react'
import type { UpdateState } from './types'

const INITIAL_STATE: UpdateState = {
  status: 'idle',
  currentVersion: '',
  version: null,
  releaseUrl: '',
  portable: false,
  percent: 0,
  transferred: 0,
  total: 0,
  stage: null,
  dismissed: false,
  checkedAt: 0,
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const text = unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)
  return `${text} ${units[unit]}`
}

function UpdateToast({ text, autoHide }: { text: string; autoHide: boolean }) {
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    if (!autoHide) return
    const timer = window.setTimeout(() => setVisible(false), 3000)
    return () => window.clearTimeout(timer)
  }, [autoHide])

  if (!visible) return null
  return <div className="update-toast">{text}</div>
}

interface ToastMessage {
  key: string
  text: string
  autoHide: boolean
}

function UpdateNotice() {
  const [state, setState] = useState<UpdateState>(INITIAL_STATE)
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [installing, setInstalling] = useState(false)

  useEffect(() => {
    const api = window.desktop?.update
    if (!api) return
    let active = true
    // 初始状态只恢复常驻提示，不重放「检查中/已是最新」等一次性事件
    api.getState().then((next) => {
      if (active && next) setState(next)
    })
    api.onState((next) => {
      if (!active) return
      setState(next)
      if (next.status === 'checking') {
        setToast({
          key: `${next.status}-${next.checkedAt}`,
          text: '正在检查更新…',
          autoHide: false,
        })
      } else if (next.status === 'not-available') {
        setToast({
          key: `${next.status}-${next.checkedAt}`,
          text: next.currentVersion
            ? `当前已是最新版本 v${next.currentVersion}`
            : '当前已是最新版本',
          autoHide: true,
        })
      } else {
        setToast((cur) => (cur ? null : cur))
      }
    })
    return () => {
      active = false
    }
  }, [])

  const api = window.desktop?.update
  if (!api) return null

  const handleInstall = async () => {
    if (installing) return
    setInstalling(true)
    const ok = await api.install()
    if (!ok) {
      setInstalling(false)
      return
    }
    // 正常情况下应用随即退出安装；若超时仍未退出则恢复按钮以便重试
    window.setTimeout(() => setInstalling(false), 5000)
  }

  const showBanner = state.status === 'available' && !state.dismissed
  const showDownloading = state.status === 'downloading' && !state.dismissed
  const showError = state.status === 'error' && !state.dismissed
  const showDownloaded = state.status === 'downloaded' && !state.dismissed

  return (
    <>
      {(showBanner || showDownloading || showError) && (
        <div
          className={`update-banner${showError ? ' error' : ''}`}
          role="status"
        >
          <div className="update-banner-main">
            <span className="update-badge">
              {showBanner ? '更新' : showDownloading ? '下载中' : '失败'}
            </span>
            {showBanner && (
              <span className="update-text">
                {state.portable
                  ? `发现新版本 v${state.version}，便携版需前往 Releases 下载替换`
                  : `发现新版本 v${state.version}`}
              </span>
            )}
            {showDownloading && (
              <span className="update-text">
                正在下载 v{state.version}… {state.percent}%
                {state.total > 0 &&
                  `（${formatBytes(state.transferred)} / ${formatBytes(state.total)}）`}
              </span>
            )}
            {showError && (
              <span className="update-text">
                {state.stage === 'download'
                  ? '下载更新失败，请稍后重试'
                  : '检查更新失败，请稍后重试'}
              </span>
            )}
          </div>
          {showDownloading && (
            <div className="update-progress">
              <div
                className="update-progress-bar"
                style={{ width: `${state.percent}%` }}
              />
            </div>
          )}
          <div className="update-actions">
            {showBanner && state.portable && (
              <button
                type="button"
                className="update-btn primary"
                onClick={() => api.openRelease()}
              >
                前往下载
              </button>
            )}
            {showBanner && !state.portable && (
              <button
                type="button"
                className="update-btn primary"
                onClick={() => api.download()}
              >
                下载更新
              </button>
            )}
            {showBanner && !state.portable && (
              <button
                type="button"
                className="update-btn"
                onClick={() => api.openRelease()}
              >
                发布页
              </button>
            )}
            {showBanner && (
              <button
                type="button"
                className="update-btn"
                onClick={() => api.dismiss()}
              >
                稍后
              </button>
            )}
            {showError && (
              <>
                <button
                  type="button"
                  className="update-btn primary"
                  onClick={() =>
                    state.stage === 'download' ? api.download() : api.check()
                  }
                >
                  重试
                </button>
                <button
                  type="button"
                  className="update-btn"
                  onClick={() => api.dismiss()}
                >
                  关闭
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {showDownloaded && (
        <div
          className="update-modal-mask"
          role="dialog"
          aria-modal="true"
          aria-labelledby="update-modal-title"
        >
          <div className="update-modal">
            <div className="update-modal-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M12 4v10" />
                <path d="M8 10l4 4 4-4" />
                <path d="M5 19h14" />
              </svg>
            </div>
            <h2 id="update-modal-title">新版本 v{state.version} 已就绪</h2>
            <p>更新已下载完成，安装过程不会影响已有的便签数据。</p>
            <p className="update-modal-note">
              选择「下次启动时安装」将在退出应用时自动完成安装，下次启动生效。
            </p>
            <div className="update-modal-actions">
              <button
                type="button"
                className="update-btn primary"
                disabled={installing}
                onClick={handleInstall}
              >
                {installing ? '正在重启安装…' : '立即安装并重启'}
              </button>
              <button
                type="button"
                className="update-btn"
                disabled={installing}
                onClick={() => api.dismiss()}
              >
                下次启动时安装
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <UpdateToast
          key={toast.key}
          text={toast.text}
          autoHide={toast.autoHide}
        />
      )}
    </>
  )
}

export default UpdateNotice
