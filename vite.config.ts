import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // 使用相对路径，便于 Electron 通过 file:// 加载打包产物
  base: './',
  server: {
    // 固定 IPv4，避免 localhost 解析到 ::1；实际端口由 scripts/dev.mjs 动态分配（首选 5173）
    host: '127.0.0.1',
    port: 5173,
  },
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [react()],
})
