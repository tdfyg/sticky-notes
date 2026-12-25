# 便签

一个基于 Electron 的本地便签桌面应用：数据保存在本地 SQLite，支持 Markdown 预览、关键词搜索与日期筛选，并可将便签钉在桌面随时查看。

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows-lightgrey.svg)](#下载安装)
[![Electron](https://img.shields.io/badge/Electron-45-47848f.svg)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-61dafb.svg)](https://react.dev/)

![界面截图](docs/screenshot.png)

## 功能特性

- **便签管理**：新建、编辑、删除便签，输入后自动保存
- **快速筛选**：按标题/内容关键词搜索，按创建日期筛选
- **Markdown 预览**：支持 GFM 语法（任务列表、表格、代码块等）
- **钉在桌面**：将便签变为置顶小窗，随时查看和编辑；托盘菜单支持快速新建
- **本地存储**：数据保存在本地，无需联网、无需账号
- **自动更新**：启动时自动检测 GitHub 最新正式版并提示，支持后台下载后立即安装或下次启动自动安装（便携版引导前往 Releases 下载替换）
- **数据可迁移**：安装版将数据保存在安装目录 `data/` 下，整个目录拷走即可迁移；卸载时询问是否清除数据
- **双形态安装包**：提供 Windows 安装版（NSIS）与便携版

## 下载安装

前往 [Releases](https://github.com/tdfyg/sticky-notes/releases) 页面下载：

- **安装版**：`sticky-notes-x.y.z-setup.exe`
- **便携版**：`sticky-notes-x.y.z-portable.exe`（免安装，双击即用，数据保存在 exe 同目录 `data/` 下）

系统要求：Windows 10/11 (x64)

## 快速开始

环境要求：[Node.js](https://nodejs.org/) 22 及以上版本

```bash
# 安装依赖
npm install

# 启动 Electron 开发模式（Vite + Electron，自动分配端口）
npm run dev

# 仅启动浏览器 Web 模式（数据存 localStorage，便于快速调试界面）
npm run dev:web
```

常用脚本：

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动 Electron 开发模式（同时拉起 Vite 与 Electron） |
| `npm run dev:web` | 仅启动 Vite Web 模式（浏览器调试，数据存 localStorage） |
| `npm run build` | 类型检查并构建前端产物到 `dist/` |
| `npm run start` | 构建后以 Electron 运行 |
| `npm run pack` | 构建并生成未打包目录（`release/win-unpacked`） |
| `npm run dist` | 构建并生成 Windows 安装版 + 便携版（使用国内镜像下载 Electron） |
| `npm run lint` | ESLint 检查 |
| `npm run preview` | 本地预览构建产物 |

## 技术栈

- [Electron](https://www.electronjs.org/) — 桌面壳与系统能力（托盘、置顶小窗、单实例锁）
- [React 19](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/) — 界面
- [Vite](https://vite.dev/) — 构建与开发服务器
- [react-markdown](https://github.com/remarkjs/react-markdown) + [remark-gfm](https://github.com/remarkjs/remark-gfm) — Markdown 渲染
- `node:sqlite` — 本地数据库（Electron 内置 Node 提供）

## 项目结构

```
sticky-notes/
├── electron/            # Electron 主进程
│   ├── main.cjs         # 入口：窗口、托盘、IPC、钉窗
│   ├── preload.cjs      # 通过 contextBridge 暴露 window.desktop API
│   ├── db.cjs           # SQLite 数据层（node:sqlite）
│   ├── updater.cjs      # 自动更新服务（electron-updater + GitHub API）
│   └── assets/          # 运行时图标
├── src/                 # React 渲染进程
│   ├── App.tsx          # 主窗口与钉窗界面
│   ├── UpdateNotice.tsx # 更新提示横幅与安装弹窗
│   ├── noteStore.ts     # 数据访问（Electron 走 IPC，Web 回退 localStorage）
│   └── types.ts
├── scripts/dev.mjs      # 开发启动脚本（动态端口 + 同时拉起 Vite 与 Electron）
├── build/               # 打包资源（图标、NSIS 自定义脚本）
└── public/              # 静态资源
```

## 数据存储

| 运行方式 | 数据位置 |
| --- | --- |
| 安装版 | 安装目录下的 `data/notes.db`（不可写时回退 `%APPDATA%\便签`） |
| 便携版 | exe 同目录 `data/notes.db` |
| 开发模式 | 系统用户数据目录 `%APPDATA%\便签` |
| Web 模式 | 浏览器 `localStorage` |

旧版本的数据（`notes.json`）会在首次启动时自动迁移导入到 SQLite。

## 发布与自动更新

应用启动后会通过 GitHub Releases 检测最新正式版（忽略 draft 与 pre-release），发现新版本时提示用户下载；下载完成后可立即安装并重启，或选择在退出应用时自动安装、下次启动生效。托盘菜单中的「检查更新」可手动触发检测。

发布新版本时需按以下流程操作，客户端才能检测到更新：

1. 更新 `package.json` 的 `version`，提交并打 tag `vX.Y.Z`（tag 与版本号保持一致）。
2. 执行 `npm run dist`，确认 `release/latest.yml` 中的 `version` 为新版本。
3. 在 GitHub 创建正式 Release（不要勾选 pre-release 或 draft），并上传以下附件：
   - `sticky-notes-X.Y.Z-setup.exe`（安装版，自动更新使用）
   - `latest.yml`（必需，electron-updater 依据它发现新版本并校验 sha512）
   - `sticky-notes-X.Y.Z-setup.exe.blockmap`（差分下载，可减少下载量）
   - `sticky-notes-X.Y.Z-portable.exe`（便携版手动下载）

说明：便携版是单文件自解压运行，无法原地自动更新，检测到新版本时仅提示前往 Release 页面手动下载替换。自动更新日志位于 `%APPDATA%\便签\updater.log`。

## 参与贡献

欢迎提交 Issue 和 Pull Request！

- 反馈问题或建议请使用 [Issue 模板](https://github.com/tdfyg/sticky-notes/issues/new/choose)
- 提交 PR 前请确认 `npm run lint` 与 `npm run build` 通过

## 许可证

[MIT](LICENSE) © shiminghui
