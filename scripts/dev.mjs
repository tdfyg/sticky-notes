import { spawn } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const electronPath = require('electron')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')

const PREFERRED_PORT = 5173

function canListen(port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', () => resolve(false))
    server.once('listening', () => server.close(() => resolve(true)))
    server.listen(port, '127.0.0.1')
  })
}

/** 优先用 5173，被占用则交给系统分配一个空闲端口 */
async function findFreePort() {
  if (await canListen(PREFERRED_PORT)) return PREFERRED_PORT
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

async function waitForServer(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url)
      if (res.ok) return true
    } catch {
      // 服务还没就绪，继续等
    }
    await new Promise((r) => setTimeout(r, 150))
  }
  return false
}

function killTree(child) {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
    })
  } else {
    child.kill()
  }
}

function pipeWithPrefix(child, prefix) {
  const forward = (target, chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line.trim()) target.write(`${prefix} ${line}\n`)
    }
  }
  child.stdout.on('data', (chunk) => forward(process.stdout, chunk))
  child.stderr.on('data', (chunk) => forward(process.stderr, chunk))
}

async function main() {
  const port = await findFreePort()
  const url = `http://127.0.0.1:${port}`
  console.log(`[dev] 使用端口 ${port}`)

  const vite = spawn(
    process.execPath,
    [viteBin, '--port', String(port), '--strictPort'],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  pipeWithPrefix(vite, '[vite]')

  let electron = null
  let exiting = false

  const shutdown = (code = 0) => {
    if (exiting) return
    exiting = true
    killTree(electron)
    killTree(vite)
    process.exit(code)
  }

  vite.on('exit', (code) => {
    if (exiting) return
    console.error('[dev] Vite 已退出，关闭 Electron')
    shutdown(code ?? 1)
  })

  process.on('SIGINT', () => shutdown(0))
  process.on('SIGTERM', () => shutdown(0))

  const ready = await waitForServer(url)
  if (!ready) {
    console.error(`[dev] 等待 ${url} 超时`)
    shutdown(1)
    return
  }

  electron = spawn(electronPath, ['.', '--dev'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, VITE_DEV_SERVER_URL: url },
  })
  pipeWithPrefix(electron, '[electron]')

  electron.on('exit', (code) => {
    if (exiting) return
    console.log('[dev] Electron 已关闭，停止 Vite')
    shutdown(code ?? 0)
  })
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
