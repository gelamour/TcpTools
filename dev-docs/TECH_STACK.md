# 技术选型对比

本工具面向：**桌面应用（Windows 为主）、本地测试工程师、成熟主流技术栈**。

## 结论

**选型：Electron + Vue 3 + TypeScript + electron-vite + Element Plus + Pinia**

## 候选对比

| 方案 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| **Electron + Vue3** | 内置 Node `net` 处理 TCP 与二进制零依赖；UI 开发效率最高；生态成熟 | 体积 ~100MB+ | ✅ 采用 |
| Electron + React | 同左，生态成熟 | 同左，个人偏好 | 备选 |
| Tauri + Rust | 体积 ~10MB、性能好 | Rust 门槛高、迭代慢、包体积收益对本地工具不敏感 | 不采用 |
| Go + WebView(如 Wails/Fyne) | 单文件、性能好 | UI 生态弱、样式开发慢 | 不采用 |

## 理由要点
1. TCP 调试本质是“界面 + 二进制收发 + 日志”，**UI 迭代速度**是第一优先级 → Web 技术栈。
2. Node.js 内置 `net` 与 `Buffer`，处理 TCP/字节流/Hex 极顺手，无需额外网络库。
3. `contextBridge` 提供安全的 IPC 隔离，符合 Electron 安全最佳实践。
4. 本地单机工具对 100MB 体积不敏感，体积优势不构成选 Tauri 的理由。

## 环境说明（重要）

当前开发环境存在网络与权限限制，`npm install` 无法在普通 `workspace-write` 沙箱内完成：

- 用户 npm 缓存目录 `C:\Users\Lenovo\AppData\Local\npm-cache` 无写权限（EPERM）。
  → **使用工作区目录 `./npm-cache` 作为 npm 缓存**。
- 系统 Node 位于沙箱外（`D:\nvm\v24.18.0\node.exe`），`workspace-write` 模式被拦截。
  → 安装依赖需 `danger-full-access` 权限运行系统 Node 执行 npm。
- Registry 建议 `https://registry.npmjs.org/`；已缓存 electron v33.4.11 zip，用该版本可复用避免重复下载。
- npm 的 `npm.ps1` shim 在 `$LASTEXITCODE` 未设置时会报错，需用 Node 直接调用 `npm-cli.js`，如：
  ```bash
  node 'D:\nvm\v24.18.0\node_modules\npm\bin\npm-cli.js' --cache ./npm-cache install
  ```

## 关于 GBK 中文编码
Node 内建 `BufferEncoding` 不含 `gbk`。当前 Text 发送对 `gbk` 做 utf8 兜底；如需真实 GBK，二期引入 `iconv-lite`。