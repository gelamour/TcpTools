# UDP 收发功能 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 TCP 调试工具增加多会话 UDP 收发能力（单播 + 广播），UDP 会话与 TCP 连接同列展示、共用数据视图与日志。

**Architecture:** 主进程新增独立 `UdpManager`（Node `dgram`，udp4），与 `NetworkManager` 并列；抽出 `payload.ts`（Hex/Text 编码校验）和 `bridge.ts`（事件推送/日志）供两者共用；两个管理器通过注入的 broadcaster 推送**合并后**的 `connections` 状态。渲染层把 UDP 会话当作 `kind: 'udp'` 放进现有连接列表、`sessionStore` 与 `DataView`，新增 `UdpPanel.vue` 创建会话。

**Tech Stack:** Electron 33、Vue 3 + Pinia + Element Plus、TypeScript、Node `dgram`/`net`、electron-vite；新增 devDependency `vitest@2.1.9`（兼容已安装的 vite 5.4.21）作为测试运行器。

**Spec:** `dev-docs/UDP_DESIGN.md`（执行前先读；本计划实现该文档全部内容）

## Global Constraints

- 仅 IPv4：`dgram.createSocket('udp4')`；不支持组播、不支持定时发送、不持久化 UDP 表单。
- UDP 会话 `id` 形如 `udp-<base36 时间戳>-<自增序号>`；`kind: 'udp'`、`role: 'bound'`。
- 错误文案固定：`本地端口无效`、`默认目标地址不能为空`、`默认目标端口无效`、`会话不存在`、`会话不存在或已关闭`、`未指定目标地址`、`目标端口无效`、`十六进制含非法字符`、`十六进制字节数必须为偶数`、`UDP 已绑定 <addr>:<port>`、`UDP 会话已关闭`、`UDP 错误: <msg>`。
- 主进程是唯一写错误日志的地方：绑定失败（未进入 listening）不推 `event:udpError`，只走 `udpOpen` 返回值；运行期错误记日志 + 推 `event:udpError`，渲染层只弹 `ElMessage` 不再 `pushLog`。
- TCP 已有行为与事件语义不变（`NetworkManager` 对外的返回值、事件、日志文案保持原样）。
- `src/main/core/payload.ts`、`bridge.ts`、`UdpManager.ts`、`state.ts` 不得 import `electron` 或 `../index`（保证 vitest 可直接单测）。
- 本项目当前**不是 git 仓库**：省略 commit 步骤；每个任务的最后一步是运行 `npm test` / `npm run typecheck` 验证。
- 沙箱内命令在 `/sessions/nice-happy-carson/mnt/TcpTools`（Windows 路径 `D:\JET\测试代码\TcpTools`）执行；`npm install` 使用项目自带 `./npm-cache`。

## Review Focus

1. **绑定失败（端口占用/EADDRINUSE）**：`udpOpen` 返回 `{ok:false,error}`、不残留僵尸会话条目、不推 `connectionOpened`，且同一端口之后能重新绑定成功。→ Task 4 测试。
2. **来源地址正确性**：入站 `DataEvent.peerAddr/peerPort` 必须来自 `rinfo`，不是会话默认目标；出站来自实际发送目标。→ Task 4、Task 5 测试。
3. **发送目标解析优先级**：显式 `target` > 会话默认目标 > `未指定目标地址`；端口 0/越界/非整数在管理器内拦截，不交给系统报错。→ Task 5 测试。
4. **关闭后操作**：关闭会话后再 `send`/再次 `close` 返回明确错误且不抛异常；关闭事件后连接从 `getConnections()` 移除。→ Task 4、Task 5 测试。
5. **状态合并**：UDP 会话变化推送的 `stateUpdated` 与 TCP 连接互不覆盖（`getAppState` 合并双方）。→ Task 6 测试。

---

### Task 1: 共享类型与 preload API

**Files:**
- Modify: `src/main/core/types.ts`
- Modify: `src/preload/index.ts`

**Interfaces:**
- Produces:
  - `ConnectionKind = 'server' | 'client' | 'udp'`；`ConnectionInfo.role` 联合加入 `'bound'`；`ConnectionInfo` 新增 `broadcast?: boolean`
  - `DataEvent` 新增 `peerAddr?: string; peerPort?: number`
  - `UdpOpenOptions { localPort: number; localHost?: string; targetHost?: string; targetPort?: number; broadcast?: boolean }`
  - `UdpSendTarget { host: string; port: number }`
  - `IpcChannel.udpOpen='udp:open'`、`udpClose='udp:close'`、`udpError='event:udpError'`
  - `TcpApi`：`send(connId, payload, target?: UdpSendTarget)`、`udpOpen(options: UdpOpenOptions): Promise<{ ok: boolean; id?: string; error?: string }>`、`udpClose(id: string): Promise<{ ok: boolean; error?: string }>`、`onUdpError(cb: (e: { connId: string; error: string }) => void): () => void`

- [ ] **Step 1: 修改 `src/main/core/types.ts`**

按上面 Interfaces 修改：`ConnectionKind`、`ConnectionInfo.role`（`'listener' | 'accepted' | 'outgoing' | 'bound'`）与新增 `broadcast?: boolean`；`DataEvent` 新增 `peerAddr?: string`、`peerPort?: number`；新增 `UdpOpenOptions`、`UdpSendTarget` 两个接口；`IpcChannel` 增加 `udpOpen`/`udpClose` 到 invoke 区、`udpError` 到 event 区；`TcpApi` 的 `send` 加可选第三参并新增三个成员。

- [ ] **Step 2: 修改 `src/preload/index.ts`**

在 `api` 对象中：`send: (connId, payload, target) => ipcRenderer.invoke(IpcChannel.send, connId, payload, target)`；新增 `udpOpen: (options) => ipcRenderer.invoke(IpcChannel.udpOpen, options)`、`udpClose: (id) => ipcRenderer.invoke(IpcChannel.udpClose, id)`、`onUdpError: subscribe(IpcChannel.udpError)`。

- [ ] **Step 3: 类型检查**

Run: `npm run typecheck`
Expected: 通过（渲染层尚未调用新 API；`ipc.ts` 少 handler 是运行时问题，不影响类型）。

---

### Task 2: 测试环境 + payload 模块抽取

**Files:**
- Modify: `package.json`（devDependencies + `"test": "vitest run"`）
- Create: `vitest.config.ts`
- Create: `tests/payload.test.ts`
- Create: `src/main/core/payload.ts`
- Modify: `src/main/core/NetworkManager.ts`（`send` 中 Buffer 构造改为调用 `encodePayload`）

**Interfaces:**
- Produces: `payload.ts` 导出 `PayloadInput = { mode: 'hex' | 'text'; hex?: string; text?: string; encoding?: string }`、`EncodeResult = { ok: true; buf: Buffer } | { ok: false; error: string }`、`encodePayload(payload: PayloadInput): EncodeResult`。

- [ ] **Step 1: 安装 vitest 并建配置**

Run: `cd /sessions/nice-happy-carson/mnt/TcpTools && npm install -D vitest@2.1.9`（用项目 `.npmrc` 的 `./npm-cache`）。
`package.json` 的 `scripts` 增加 `"test": "vitest run"`。
创建 `vitest.config.ts`：

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts']
  }
})
```

- [ ] **Step 2: 写失败测试 `tests/payload.test.ts`**

```ts
import { describe, it, expect } from 'vitest'
import { encodePayload } from '../src/main/core/payload'

describe('encodePayload', () => {
  it('hex: 解析带空格的十六进制', () => {
    const r = encodePayload({ mode: 'hex', hex: '01 03 00 00 00 01' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(Array.from(r.buf)).toEqual([1, 3, 0, 0, 0, 1])
  })

  it('hex: 容忍换行/制表符/大写', () => {
    const r = encodePayload({ mode: 'hex', hex: '0A\nff\t10' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(Array.from(r.buf)).toEqual([10, 255, 16])
  })

  it('hex: 空串得到空 Buffer', () => {
    const r = encodePayload({ mode: 'hex', hex: '' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.buf.length).toBe(0)
  })

  it('hex: 非法字符被拦截', () => {
    expect(encodePayload({ mode: 'hex', hex: 'zz 01' })).toEqual({ ok: false, error: '十六进制含非法字符' })
  })

  it('hex: 奇数长度被拦截', () => {
    expect(encodePayload({ mode: 'hex', hex: 'ABC' })).toEqual({ ok: false, error: '十六进制字节数必须为偶数' })
  })

  it('text: utf8 编码', () => {
    const r = encodePayload({ mode: 'text', text: '你好', encoding: 'utf8' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(Array.from(r.buf)).toEqual(Array.from(Buffer.from('你好', 'utf8')))
  })

  it('text: 未指定编码默认 utf8；gbk 暂按 utf8 兜底', () => {
    const a = encodePayload({ mode: 'text', text: 'AB' })
    const b = encodePayload({ mode: 'text', text: '你', encoding: 'gbk' })
    expect(a.ok && Array.from(a.buf)).toEqual([65, 66])
    expect(b.ok && Array.from(b.buf)).toEqual(Array.from(Buffer.from('你', 'utf8')))
  })

  it('text: ascii 编码', () => {
    const r = encodePayload({ mode: 'text', text: 'AB', encoding: 'ascii' })
    expect(r.ok && Array.from(r.buf)).toEqual([65, 66])
  })
})
```

- [ ] **Step 3: 运行确认失败**

Run: `npm test -- tests/payload.test.ts`
Expected: FAIL（无法解析 `../src/main/core/payload`）。

- [ ] **Step 4: 实现 `src/main/core/payload.ts`**

把 `NetworkManager.send` 中现有逻辑原样迁移：

```ts
export type PayloadInput = { mode: 'hex' | 'text'; hex?: string; text?: string; encoding?: string }
export type EncodeResult = { ok: true; buf: Buffer } | { ok: false; error: string }

export function encodePayload(payload: PayloadInput): EncodeResult {
  if (payload.mode === 'hex') {
    const hex = (payload.hex ?? '').replace(/\s+/g, '')
    if (!/^[0-9a-fA-F]*$/.test(hex)) return { ok: false, error: '十六进制含非法字符' }
    if (hex.length % 2 !== 0) return { ok: false, error: '十六进制字节数必须为偶数' }
    return { ok: true, buf: Buffer.from(hex, 'hex') }
  }
  const enc = payload.encoding ?? 'utf8'
  // 文本发送：gbk 需经系统 iconv 支持，Node 原生不支持，暂按 utf8 处理
  const encoding: BufferEncoding = enc === 'gbk' ? 'utf8' : (enc as BufferEncoding)
  return { ok: true, buf: Buffer.from(payload.text ?? '', encoding) }
}
```

- [ ] **Step 5: 重构 `NetworkManager.send` 使用 `encodePayload`**

`send(connId, payload: PayloadInput)` 开头改为：

```ts
const encoded = encodePayload(payload)
if (!encoded.ok) return { ok: false, error: encoded.error }
const buf = encoded.buf
```

其余（`sock.write`、事件、日志、返回值）不动。

- [ ] **Step 6: 验证**

Run: `npm test -- tests/payload.test.ts && npm run typecheck`
Expected: 8 个用例 PASS，typecheck 通过。

---

### Task 3: bridge 事件/日志桥 + 注入式接线

**Files:**
- Create: `src/main/core/bridge.ts`
- Create: `tests/bridge.test.ts`
- Modify: `src/main/core/NetworkManager.ts`（删除 `getMainWindow` 引用、私有 `push`/`log`/`logSeq`；改用 bridge 的 `push`/`log`；新增 `setStateBroadcaster`）
- Modify: `src/main/index.ts`（`setWindowProvider(getMainWindow)`）

**Interfaces:**
- Produces: `bridge.ts` 导出 `BridgeWindow { isDestroyed(): boolean; webContents: { send(channel: string, payload: unknown): void } }`、`setWindowProvider(provider: () => BridgeWindow | null): void`、`push(channel: string, payload: unknown): void`、`log(connId: string, level: LogEntry['level'], message: string): void`。
- `NetworkManager` 新增 `setStateBroadcaster(fn: () => void): void`，`pushState()` 改调 broadcaster（默认空函数）。

- [ ] **Step 1: 写失败测试 `tests/bridge.test.ts`**

```ts
import { describe, it, expect, afterEach, vi } from 'vitest'
import { push, log, setWindowProvider } from '../src/main/core/bridge'
import { IpcChannel } from '../src/main/core/types'

afterEach(() => setWindowProvider(() => null))

function fakeWindow(destroyed = false) {
  return { isDestroyed: () => destroyed, webContents: { send: vi.fn() } }
}

describe('bridge', () => {
  it('push 把事件发给窗口', () => {
    const win = fakeWindow()
    setWindowProvider(() => win)
    push('chan', { a: 1 })
    expect(win.webContents.send).toHaveBeenCalledWith('chan', { a: 1 })
  })

  it('窗口为空或已销毁时静默忽略', () => {
    const win = fakeWindow(true)
    setWindowProvider(() => win)
    push('chan', { a: 1 })
    expect(win.webContents.send).not.toHaveBeenCalled()
    setWindowProvider(() => null)
    expect(() => push('chan', {})).not.toThrow()
  })

  it('log 生成递增 id 的日志条目并走 event:log', () => {
    const win = fakeWindow()
    setWindowProvider(() => win)
    log('c1', 'info', 'hello')
    log('', 'error', 'boom')
    const calls = win.webContents.send.mock.calls
    expect(calls[0][0]).toBe(IpcChannel.log)
    expect(calls[0][1]).toMatchObject({ connId: 'c1', level: 'info', message: 'hello' })
    expect(calls[1][1].id).toBeGreaterThan(calls[0][1].id)
    expect(typeof calls[0][1].ts).toBe('number')
  })
})
```

- [ ] **Step 2: 运行确认失败**

Run: `npm test -- tests/bridge.test.ts`
Expected: FAIL（找不到 `bridge` 模块）。

- [ ] **Step 3: 实现 `src/main/core/bridge.ts`**

```ts
import { IpcChannel, LogEntry } from './types'

export interface BridgeWindow {
  isDestroyed(): boolean
  webContents: { send(channel: string, payload: unknown): void }
}

let windowProvider: () => BridgeWindow | null = () => null
let logSeq = 0

export function setWindowProvider(provider: () => BridgeWindow | null): void {
  windowProvider = provider
}

export function push(channel: string, payload: unknown): void {
  const win = windowProvider()
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

export function log(connId: string, level: LogEntry['level'], message: string): void {
  const entry: LogEntry = { id: ++logSeq, connId, ts: Date.now(), level, message }
  push(IpcChannel.log, entry)
}
```

- [ ] **Step 4: 重构 `NetworkManager`**

- 删除 `import { getMainWindow } from '../index'`、`let logSeq`、私有 `push`/`log`/`logSeq` 逻辑；改为 `import { push, log } from './bridge'` 并 `this.push(...)`→`push(...)`、`this.log(...)`→`log(...)`（或用同名解构避免大改）。
- 新增字段 `private stateBroadcaster: () => void = () => {}` 与方法 `setStateBroadcaster(fn: () => void): void { this.stateBroadcaster = fn }`；`private pushState(): void { this.stateBroadcaster() }`。

- [ ] **Step 5: `src/main/index.ts` 接线**

`import { setWindowProvider } from './core/bridge'`；在模块顶层（`getMainWindow` 声明之后、`createWindow` 之前的位置）调用 `setWindowProvider(getMainWindow)`。

- [ ] **Step 6: 验证**

Run: `npm test && npm run typecheck`
Expected: 全部 PASS，typecheck 通过（此时 `pushState` 暂无 broadcaster，推送为空操作——TCP 状态推送要等 Task 6 在 index.ts 注入后恢复）。

---

### Task 4: UdpManager — open / 收包 / close / dispose

**Files:**
- Create: `src/main/core/UdpManager.ts`
- Create: `tests/udpManager.test.ts`

**Interfaces:**
- Consumes: `bridge.push/log`、`payload.encodePayload/PayloadInput`、types 中 Task 1 的新类型。
- Produces: `class UdpManager`，方法 `setStateBroadcaster(fn: () => void): void`、`open(options: UdpOpenOptions): Promise<{ ok: boolean; id?: string; error?: string }>`、`close(id: string): Promise<{ ok: boolean; error?: string }>`、`send(connId: string, payload: PayloadInput, target?: UdpSendTarget): Promise<{ ok: boolean; error?: string }>`（Task 5 完成）、`getConnections(): ConnectionInfo[]`、`dispose(): void`。

- [ ] **Step 1: 写失败测试 `tests/udpManager.test.ts`**

```ts
import { describe, it, expect, afterEach } from 'vitest'
import { createSocket, Socket as DgramSocket } from 'dgram'
import { UdpManager } from '../src/main/core/UdpManager'
import { setWindowProvider } from '../src/main/core/bridge'
import { IpcChannel } from '../src/main/core/types'

const managers: UdpManager[] = []
const extraSockets: DgramSocket[] = []

function newManager(): UdpManager {
  const m = new UdpManager()
  managers.push(m)
  return m
}

function createCapture(): Array<{ channel: string; payload: any }> {
  const events: Array<{ channel: string; payload: any }> = []
  setWindowProvider(() => ({
    isDestroyed: () => false,
    webContents: { send: (channel: string, payload: unknown) => events.push({ channel, payload }) }
  }))
  return events
}

function waitFor<T>(fn: () => T | undefined | false, timeout = 2000): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = Date.now()
    const tick = (): void => {
      const v = fn()
      if (v) return resolve(v)
      if (Date.now() - start > timeout) return reject(new Error('waitFor timeout'))
      setTimeout(tick, 10)
    }
    tick()
  })
}

function bindExternal(): Promise<DgramSocket> {
  return new Promise((resolve) => {
    const s = createSocket('udp4')
    extraSockets.push(s)
    s.bind(0, '127.0.0.1', () => resolve(s))
  })
}

afterEach(() => {
  managers.splice(0).forEach((m) => m.dispose())
  extraSockets.splice(0).forEach((s) => { try { s.close() } catch { /* ignore */ } })
  setWindowProvider(() => null)
})

describe('UdpManager open/receive/close', () => {
  it('open 绑定随机端口并上报真实地址与事件', async () => {
    const events = createCapture()
    const m = newManager()
    const res = await m.open({ localPort: 0, localHost: '127.0.0.1' })
    expect(res.ok).toBe(true)
    expect(res.id).toMatch(/^udp-/)
    const conns = m.getConnections()
    expect(conns).toHaveLength(1)
    expect(conns[0]).toMatchObject({ id: res.id, kind: 'udp', role: 'bound', localAddr: '127.0.0.1' })
    expect(conns[0].localAddr).toBe('127.0.0.1')
    expect(conns[0].localPort).toBeGreaterThan(0)
    expect(events.some((e) => e.channel === IpcChannel.connectionOpened && e.payload.id === res.id)).toBe(true)
    expect(events.some((e) => e.channel === IpcChannel.log && String(e.payload.message).includes('UDP 已绑定'))).toBe(true)
  })

  it('open 保存默认目标并标记 broadcast', async () => {
    createCapture()
    const m = newManager()
    const res = await m.open({ localPort: 0, localHost: '127.0.0.1', targetHost: '127.0.0.1', targetPort: 9999, broadcast: true })
    expect(res.ok).toBe(true)
    expect(m.getConnections()[0]).toMatchObject({
      remoteAddr: '127.0.0.1', remotePort: 9999, host: '127.0.0.1', port: 9999, broadcast: true
    })
  })

  it('open 校验非法参数', async () => {
    createCapture()
    const m = newManager()
    expect(await m.open({ localPort: -1 })).toEqual({ ok: false, error: '本地端口无效' })
    expect(await m.open({ localPort: 70000 })).toEqual({ ok: false, error: '本地端口无效' })
    expect(await m.open({ localPort: 1.5 })).toEqual({ ok: false, error: '本地端口无效' })
    expect(await m.open({ localPort: 0, targetHost: '127.0.0.1' })).toEqual({ ok: false, error: '默认目标端口无效' })
    expect(await m.open({ localPort: 0, targetPort: 5000 })).toEqual({ ok: false, error: '默认目标地址不能为空' })
    expect(m.getConnections()).toHaveLength(0)
  })

  it('端口被占用时返回错误且不残留会话，之后可重新绑定', async () => {
    const events = createCapture()
    const m = newManager()
    const first = await m.open({ localPort: 0, localHost: '127.0.0.1' })
    const port = m.getConnections()[0].localPort
    const second = await m.open({ localPort: port, localHost: '127.0.0.1' })
    expect(second.ok).toBe(false)
    expect(second.error).toBeTruthy()
    expect(m.getConnections()).toHaveLength(1)
    expect(events.filter((e) => e.channel === IpcChannel.connectionOpened)).toHaveLength(1)
    expect(events.filter((e) => e.channel === IpcChannel.udpError)).toHaveLength(0)
    await m.close(first.id!)
    await waitFor(() => m.getConnections().length === 0)
    const again = await m.open({ localPort: port, localHost: '127.0.0.1' })
    expect(again.ok).toBe(true)
  })

  it('收到数据报时推送 in 事件并带上 rinfo 来源地址', async () => {
    const events = createCapture()
    const m = newManager()
    const res = await m.open({ localPort: 0, localHost: '127.0.0.1', targetHost: '10.9.9.9', targetPort: 1111 })
    const localPort = m.getConnections()[0].localPort
    const ext = await bindExternal()
    const extPort = ext.address().port
    ext.send(Buffer.from('hi'), localPort, '127.0.0.1')
    const ev = await waitFor(() => events.find((e) => e.channel === IpcChannel.dataReceived)?.payload)
    expect(ev).toMatchObject({ connId: res.id, direction: 'in', data: [104, 105], peerAddr: '127.0.0.1', peerPort: extPort })
    expect(typeof ev.timestamp).toBe('number')
    await waitFor(() =>
      events.some((e) => e.channel === IpcChannel.log && String(e.payload.message).includes(`收到 2 字节 来自 127.0.0.1:${extPort}`))
    )
  })

  it('close 关闭会话、推送 connectionClosed 并清理；重复 close 报错', async () => {
    const events = createCapture()
    const m = newManager()
    const res = await m.open({ localPort: 0, localHost: '127.0.0.1' })
    expect(await m.close(res.id!)).toEqual({ ok: true })
    await waitFor(() => events.some((e) => e.channel === IpcChannel.connectionClosed && e.payload.id === res.id))
    expect(m.getConnections()).toHaveLength(0)
    expect(await m.close(res.id!)).toEqual({ ok: false, error: '会话不存在' })
  })

  it('dispose 关闭全部会话', async () => {
    createCapture()
    const m = newManager()
    await m.open({ localPort: 0, localHost: '127.0.0.1' })
    await m.open({ localPort: 0, localHost: '127.0.0.1' })
    expect(m.getConnections()).toHaveLength(2)
    m.dispose()
    expect(m.getConnections()).toHaveLength(0)
  })
})
```

- [ ] **Step 2: 运行确认失败**

Run: `npm test -- tests/udpManager.test.ts`
Expected: FAIL（找不到 `../src/main/core/UdpManager`）。

- [ ] **Step 3: 实现 `src/main/core/UdpManager.ts`（本任务只含 open/收包/close/dispose；`send` 先给出 Task 5 的签名并返回 `{ ok: false, error: '未实现' }`）**

要点：
- `import { createSocket, Socket as DgramSocket } from 'dgram'`、`import type { AddressInfo } from 'net'`；模块级 `udpSeq` + `newUdpId()` 生成 `udp-<Date.now().toString(36)>-<n>`。
- `open(options)`：
  - 校验顺序：`localPort` 非整数或 <0 或 >65535 → `本地端口无效`；`localHost = options.localHost?.trim() || '0.0.0.0'`；`targetHost = options.targetHost?.trim() || ''`；`targetPort = options.targetPort ?? 0`；若 `targetHost || targetPort`：`!targetHost` → `默认目标地址不能为空`，`!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535` → `默认目标端口无效`。
  - 构造 `ConnectionInfo`：`{ id, kind: 'udp', role: 'bound', localAddr: localHost, localPort, remoteAddr: targetHost, remotePort: targetHost ? targetPort : 0, host: targetHost || undefined, port: targetHost ? targetPort : undefined, broadcast: !!options.broadcast, connectedAt: Date.now() }`，先放入 `sockets`/`infos` 两个 Map。
  - `createSocket('udp4')`；`settled` 标志保证 resolve 一次。
  - `listening`：`const addr = socket.address() as AddressInfo`；回填 `info.localAddr = addr.address`、`info.localPort = addr.port`；`options.broadcast` 时 `try { socket.setBroadcast(true) } catch {}`；`log(connId,'success', \`UDP 已绑定 ${info.localAddr}:${info.localPort}\` + (targetHost ? \`，默认目标 ${targetHost}:${targetPort}\` : ''))`；`push(IpcChannel.connectionOpened, info)`；`stateBroadcaster()`；resolve `{ ok: true, id: connId }`。
  - `message (msg, rinfo)`：`push(IpcChannel.dataReceived, { connId, direction: 'in', timestamp: Date.now(), data: Array.from(msg), peerAddr: rinfo.address, peerPort: rinfo.port })`；`log(connId,'info', \`收到 ${msg.length} 字节 来自 ${rinfo.address}:${rinfo.port}\`)`。
  - `error (err: NodeJS.ErrnoException)`：`log(connId,'error', \`UDP 错误: ${err.message}\`)`；若尚未进入 listening：从两个 Map 删除、`try { socket.close() } catch {}`、resolve `{ ok: false, error: err.message }`（不推 `udpError`、不推 `connectionOpened`）；若已 listening：`push(IpcChannel.udpError, { connId, error: err.message })`，保留会话。
  - `close` 事件：仅当 `infos.has(connId)` 时：`log(connId,'info','UDP 会话已关闭')`、`push(IpcChannel.connectionClosed, info)`、从两个 Map 删除、`stateBroadcaster()`。（bind 失败的 socket 已被 error 分支删掉 infos，不会重复上报关闭。）
  - `socket.bind(localPort, localHost)`。
- `close(id)`：无 socket → `{ ok: false, error: '会话不存在' }`；`try { socket.close() } catch (err) { return { ok:false, error: (err as Error).message } }`；返回 `{ ok: true }`（清理由 close 事件完成）。
- `getConnections()`：`Array.from(this.infos.values())`。
- `dispose()`：对全部 socket `try { socket.close() } catch {}`，清空两个 Map。

- [ ] **Step 4: 验证**

Run: `npm test -- tests/udpManager.test.ts && npm run typecheck`
Expected: 全部用例 PASS（含端口冲突、来源地址、close/再绑定）；typecheck 通过。

---

### Task 5: UdpManager — send 与目标解析

**Files:**
- Modify: `src/main/core/UdpManager.ts`
- Modify: `tests/udpManager.test.ts`（追加 send 用例）

**Interfaces:**
- Consumes: Task 4 的 `UdpManager`、`payload.encodePayload`。
- Produces: `UdpManager.send(connId: string, payload: PayloadInput, target?: UdpSendTarget): Promise<{ ok: boolean; error?: string }>`。

- [ ] **Step 1: 在 `tests/udpManager.test.ts` 追加失败测试**

```ts
function receiveOne(socket: DgramSocket): Promise<{ msg: Buffer; rinfo: { address: string; port: number } }> {
  return new Promise((resolve) => {
    socket.once('message', (msg, rinfo) => resolve({ msg, rinfo }))
  })
}

describe('UdpManager send', () => {
  it('显式目标发送并推送 out 事件与日志', async () => {
    const events = createCapture()
    const m = newManager()
    const res = await m.open({ localPort: 0, localHost: '127.0.0.1' })
    const receiver = await bindExternal()
    const receiverPort = receiver.address().port
    const got = receiveOne(receiver)
    const r = await m.send(res.id!, { mode: 'text', text: 'ping' }, { host: '127.0.0.1', port: receiverPort })
    expect(r).toEqual({ ok: true })
    const { msg, rinfo } = await got
    expect(msg.toString()).toBe('ping')
    expect(rinfo.port).toBe(m.getConnections()[0].localPort)
    const ev = events.find((e) => e.channel === IpcChannel.dataSent)?.payload
    expect(ev).toMatchObject({ connId: res.id, direction: 'out', data: [112, 105, 110, 103], peerAddr: '127.0.0.1', peerPort: receiverPort })
    expect(events.some((e) => e.channel === IpcChannel.log && String(e.payload.message).includes(`发送 4 字节 至 127.0.0.1:${receiverPort}`))).toBe(true)
  })

  it('未传 target 时使用会话默认目标（hex 发送）', async () => {
    createCapture()
    const m = newManager()
    const receiver = await bindExternal()
    const receiverPort = receiver.address().port
    const res = await m.open({ localPort: 0, localHost: '127.0.0.1', targetHost: '127.0.0.1', targetPort: receiverPort })
    const got = receiveOne(receiver)
    expect(await m.send(res.id!, { mode: 'hex', hex: '01 03' })).toEqual({ ok: true })
    expect(Array.from((await got).msg)).toEqual([1, 3])
  })

  it('显式 target 优先于会话默认目标', async () => {
    createCapture()
    const m = newManager()
    const receiverA = await bindExternal()
    const receiverB = await bindExternal()
    const gotB = receiveOne(receiverB)
    const res = await m.open({ localPort: 0, localHost: '127.0.0.1', targetHost: '127.0.0.1', targetPort: receiverA.address().port })
    expect(await m.send(res.id!, { mode: 'text', text: 'toB' }, { host: '127.0.0.1', port: receiverB.address().port })).toEqual({ ok: true })
    expect((await gotB).msg.toString()).toBe('toB')
  })

  it('无目标/无效目标/无效负载/已关闭会话返回对应错误', async () => {
    createCapture()
    const m = newManager()
    const res = await m.open({ localPort: 0, localHost: '127.0.0.1' })
    expect(await m.send('udp-nope', { mode: 'text', text: 'x' })).toEqual({ ok: false, error: '会话不存在或已关闭' })
    expect(await m.send(res.id!, { mode: 'text', text: 'x' })).toEqual({ ok: false, error: '未指定目标地址' })
    expect(await m.send(res.id!, { mode: 'text', text: 'x' }, { host: '127.0.0.1', port: 0 })).toEqual({ ok: false, error: '目标端口无效' })
    expect(await m.send(res.id!, { mode: 'text', text: 'x' }, { host: '127.0.0.1', port: 70000 })).toEqual({ ok: false, error: '目标端口无效' })
    expect(await m.send(res.id!, { mode: 'hex', hex: 'zz' }, { host: '127.0.0.1', port: 9000 })).toEqual({ ok: false, error: '十六进制含非法字符' })
    await m.close(res.id!)
    await waitFor(() => m.getConnections().length === 0)
    expect(await m.send(res.id!, { mode: 'text', text: 'x' }, { host: '127.0.0.1', port: 9000 })).toEqual({ ok: false, error: '会话不存在或已关闭' })
  })
})
```

- [ ] **Step 2: 运行确认失败**

Run: `npm test -- tests/udpManager.test.ts`
Expected: 新增 4 个用例 FAIL（当前 send 返回 `未实现`），其余保持 PASS。

- [ ] **Step 3: 实现 `UdpManager.send`**

- `const socket = this.sockets.get(connId); const info = this.infos.get(connId)`；任一不存在 → `{ ok: false, error: '会话不存在或已关闭' }`。
- `const encoded = encodePayload(payload)`；`!encoded.ok` → 直接返回 `{ ok:false, error: encoded.error }`。
- 目标解析：`const host = (target ? target.host : (info.host ?? '')).trim()`；`const port = target ? target.port : (info.port ?? 0)`。`!host` → `未指定目标地址`；`!Number.isInteger(port) || port < 1 || port > 65535` → `目标端口无效`。
- `new Promise` 包 `socket.send(encoded.buf, port, host, (err) => ...)`：err → `log(connId,'error', \`发送失败: ${err.message}\`)` 并 resolve `{ ok:false, error: err.message }`；成功 → `push(IpcChannel.dataSent, { connId, direction: 'out', timestamp: Date.now(), data: Array.from(encoded.buf), peerAddr: host, peerPort: port })`、`log(connId,'info', \`发送 ${encoded.buf.length} 字节 至 ${host}:${port}\`)`、resolve `{ ok: true }`。

- [ ] **Step 4: 验证**

Run: `npm test -- tests/udpManager.test.ts && npm run typecheck`
Expected: 全部 PASS，typecheck 通过。

---

### Task 6: 状态合并 + IPC handler + 退出清理

**Files:**
- Create: `src/main/core/state.ts`
- Create: `tests/state.test.ts`
- Modify: `src/main/index.ts`
- Modify: `src/main/ipc.ts`

**Interfaces:**
- Consumes: Task 3 的 `setStateBroadcaster`、Task 4/5 的 `UdpManager`、Task 1 的 `IpcChannel` 新通道。
- Produces:
  - `state.ts`：`mergeNetworkState(server: NetworkState['server'], tcpConnections: ConnectionInfo[], udpConnections: ConnectionInfo[]): NetworkState`
  - `index.ts` 导出 `getUdpManager(): UdpManager`、`getAppState(): NetworkState`、`broadcastState(): void`
  - IPC handler：`udp:open`、`udp:close`、`network:send` 按 `udp-` 前缀路由、`network:getState` 返回合并状态

- [ ] **Step 1: 写失败测试 `tests/state.test.ts`**

```ts
import { describe, it, expect } from 'vitest'
import { mergeNetworkState } from '../src/main/core/state'
import type { ConnectionInfo } from '../src/main/core/types'

const tcp: ConnectionInfo = {
  id: 'cli-1', kind: 'client', role: 'outgoing', localAddr: '127.0.0.1', localPort: 1,
  remoteAddr: '127.0.0.1', remotePort: 2, connectedAt: 1
}
const udp: ConnectionInfo = {
  id: 'udp-1', kind: 'udp', role: 'bound', localAddr: '0.0.0.0', localPort: 5000,
  remoteAddr: '', remotePort: 0, connectedAt: 2
}

describe('mergeNetworkState', () => {
  it('合并 TCP 与 UDP 连接且保留 server 状态', () => {
    const s = mergeNetworkState({ running: true, port: 12345, host: '0.0.0.0' }, [tcp], [udp])
    expect(s.server).toEqual({ running: true, port: 12345, host: '0.0.0.0' })
    expect(s.connections.map((c) => c.id)).toEqual(['cli-1', 'udp-1'])
  })

  it('双方任一为空时另一方不丢', () => {
    expect(mergeNetworkState({ running: false }, [tcp], []).connections.map((c) => c.id)).toEqual(['cli-1'])
    expect(mergeNetworkState({ running: false }, [], [udp]).connections.map((c) => c.id)).toEqual(['udp-1'])
  })
})
```

- [ ] **Step 2: 运行确认失败**

Run: `npm test -- tests/state.test.ts`
Expected: FAIL（找不到 `state`）。

- [ ] **Step 3: 实现 `src/main/core/state.ts`**

```ts
import { ConnectionInfo, NetworkState } from './types'

export function mergeNetworkState(
  server: NetworkState['server'],
  tcpConnections: ConnectionInfo[],
  udpConnections: ConnectionInfo[]
): NetworkState {
  return { server, connections: [...tcpConnections, ...udpConnections] }
}
```

- [ ] **Step 4: 修改 `src/main/index.ts`**

- `const udpManager = new UdpManager()`；导出 `getUdpManager()`。
- 导出 `getAppState(): NetworkState`：`const tcp = networkManager.getState()`；返回 `mergeNetworkState(tcp.server, tcp.connections, udpManager.getConnections())`。
- 导出 `broadcastState(): void`：若 `mainWindow && !mainWindow.isDestroyed()`，`mainWindow.webContents.send(IpcChannel.stateUpdated, getAppState())`。
- 在模块顶层（`setWindowProvider(getMainWindow)` 之后）执行 `networkManager.setStateBroadcaster(broadcastState)` 与 `udpManager.setStateBroadcaster(broadcastState)`。
- `before-quit` 中追加 `udpManager.dispose()`。

- [ ] **Step 5: 修改 `src/main/ipc.ts`**

```ts
ipcMain.handle(IpcChannel.udpOpen, async (_e, options: UdpOpenOptions) => udpMgr.open(options))
ipcMain.handle(IpcChannel.udpClose, async (_e, id: string) => udpMgr.close(id))
ipcMain.handle(IpcChannel.send, async (_e, connId: string, payload: DataPayload, target?: UdpSendTarget) => {
  if (connId.startsWith('udp-')) return udpMgr.send(connId, payload, target)
  return mgr.send(connId, payload)
})
ipcMain.handle(IpcChannel.getState, async (): Promise<NetworkState> => getAppState())
```

（`const udpMgr = getUdpManager()`；从 `./index` 增加 import `getUdpManager, getAppState`；其余 handler 不动。）

- [ ] **Step 6: 验证**

Run: `npm test && npm run typecheck`
Expected: 全部 PASS，typecheck 通过。

---

### Task 7: sessionStore — 最近来源与每会话发送目标

**Files:**
- Modify: `src/renderer/src/stores/sessionStore.ts`
- Create: `tests/sessionStore.test.ts`

**Interfaces:**
- Produces（store 新增导出）：
  - `lastPeerByConn: Ref<Record<string, { addr: string; port: number }>>`
  - `udpTargetByConn: Ref<Record<string, { host: string; port: number }>>`
  - `setUdpTarget(connId: string, host: string, port: number): void`
- 行为：`pushData` 中当 `event.direction === 'in' && event.peerAddr` 时写 `lastPeerByConn[event.connId] = { addr: event.peerAddr, port: event.peerPort ?? 0 }`（无论该会话是否被选中）。

- [ ] **Step 1: 写失败测试 `tests/sessionStore.test.ts`**

```ts
import { beforeEach, describe, it, expect } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '../src/renderer/src/stores/sessionStore'

beforeEach(() => setActivePinia(createPinia()))

describe('sessionStore udp state', () => {
  it('收到带 peerAddr 的入站事件时按 connId 记录最近来源', () => {
    const s = useSessionStore()
    s.pushData(s.receivedByConn, {
      connId: 'udp-1', direction: 'in', timestamp: 1, data: [1], peerAddr: '10.0.0.2', peerPort: 5000
    })
    expect(s.lastPeerByConn['udp-1']).toEqual({ addr: '10.0.0.2', port: 5000 })
    expect(s.receivedByConn['udp-1']).toHaveLength(1)
  })

  it('出站事件不覆盖最近来源；无 peerAddr 的事件不记录', () => {
    const s = useSessionStore()
    s.pushData(s.sentByConn, {
      connId: 'udp-1', direction: 'out', timestamp: 1, data: [1], peerAddr: '10.0.0.9', peerPort: 6000
    })
    s.pushData(s.receivedByConn, { connId: 'udp-1', direction: 'in', timestamp: 2, data: [2] })
    expect(s.lastPeerByConn['udp-1']).toBeUndefined()
  })

  it('setUdpTarget 写入并更新该会话的发送目标', () => {
    const s = useSessionStore()
    s.setUdpTarget('udp-1', '192.168.1.5', 9000)
    expect(s.udpTargetByConn['udp-1']).toEqual({ host: '192.168.1.5', port: 9000 })
    s.setUdpTarget('udp-1', '192.168.1.6', 9001)
    expect(s.udpTargetByConn['udp-1']).toEqual({ host: '192.168.1.6', port: 9001 })
  })
})
```

- [ ] **Step 2: 运行确认失败**

Run: `npm test -- tests/sessionStore.test.ts`
Expected: FAIL（`lastPeerByConn`/`setUdpTarget` 未定义）。

- [ ] **Step 3: 实现 store 改动**

在 `useSessionStore` 内新增两个 `ref<Record<...>>({})`、`setUdpTarget`；在 `pushData` 的 `list.push(event)` 之后追加：

```ts
if (event.direction === 'in' && event.peerAddr) {
  lastPeerByConn.value[event.connId] = { addr: event.peerAddr, port: event.peerPort ?? 0 }
}
```

并在 return 对象中导出 `lastPeerByConn`、`udpTargetByConn`、`setUdpTarget`。

- [ ] **Step 4: 验证**

Run: `npm test -- tests/sessionStore.test.ts && npm run typecheck`
Expected: 3 个用例 PASS，typecheck 通过。

---

### Task 8: UdpPanel.vue + App.vue 接入

**Files:**
- Modify: `src/renderer/src/stores/prefsStore.ts`
- Create: `src/renderer/src/components/UdpPanel.vue`
- Modify: `src/renderer/src/App.vue`

**Interfaces:**
- Consumes: Task 1 的 `window.tcpApi.udpOpen` / `onUdpError`。
- Produces: prefsStore 字段 `udpLocalPort`(默认 0)、`udpLocalHost`('0.0.0.0')、`udpTargetHost`('')、`udpTargetPort`(0)、`udpBroadcast`(false)。

- [ ] **Step 1: `prefsStore.ts` 增加五个 UDP 表单字段并导出**

`udpLocalPort`、`udpLocalHost`、`udpTargetHost`、`udpTargetPort` 用 `ref<number>`/`ref<string>`，`udpBroadcast` 用 `ref<boolean>`，默认值如上。

- [ ] **Step 2: 新建 `src/renderer/src/components/UdpPanel.vue`**

- 结构与 `ServerPanel.vue`/`ClientPanel.vue` 一致（`el-card shadow="never" class="panel"`，header 为 `UDP 会话`）。表单行：本地端口（`v-model.number="prefs.udpLocalPort"`，placeholder `0 = 随机`）、绑定地址（`v-model="prefs.udpLocalHost"`）、默认目标地址（`v-model="prefs.udpTargetHost"`，placeholder `可选`）、目标端口（`v-model.number="prefs.udpTargetPort"`，placeholder `可选`）、`el-checkbox v-model="prefs.udpBroadcast"` "允许广播"、按钮 `打开`（`:loading="opening"`，`type="primary"`）。
- `openUdp()`：校验本地端口为 0–65535 整数（否则 `ElMessage.warning('本地端口应为 0-65535 的整数')`）；`targetHost = prefs.udpTargetHost.trim()`；若 `targetHost || prefs.udpTargetPort`：host 为空 → warning `请填写默认目标地址`；port 非 1–65535 整数 → warning `默认目标端口应为 1-65535 的整数`。通过后：

```ts
const res = await window.tcpApi.udpOpen({
  localPort: prefs.udpLocalPort,
  localHost: prefs.udpLocalHost.trim() || '0.0.0.0',
  targetHost: targetHost || undefined,
  targetPort: targetHost ? prefs.udpTargetPort : undefined,
  broadcast: prefs.udpBroadcast
})
if (!res.ok) ElMessage.error(`打开 UDP 失败: ${res.error}`)
```

- [ ] **Step 3: `App.vue` 接入**

- `import { ElMessage } from 'element-plus'`、`import UdpPanel from './components/UdpPanel.vue'`；左侧栏顺序变为 `ServerPanel / ClientPanel / UdpPanel / ConnectionList`。
- 订阅列表追加 `api.onUdpError((e) => ElMessage.error(\`UDP 错误: ${e.error}\`))`（**不** `pushLog`，主进程已写日志）。
- `onConnectionClosed` 回调中，`session.removeConnection(info.id)` 之后仅当 `info.kind !== 'udp'` 才 `pushLog` 原有的"连接已关闭"条目（UDP 由主进程日志 `UDP 会话已关闭` 覆盖，避免出现 `连接已关闭: :0` 之类）。

- [ ] **Step 4: 验证**

Run: `npm run typecheck && npm run build`
Expected: 通过（构建产物 `out/` 重新生成）。

---

### Task 9: ConnectionList.vue — UDP 会话展示与关闭

**Files:**
- Modify: `src/renderer/src/components/ConnectionList.vue`

**Interfaces:**
- Consumes: `ConnectionInfo` 的 `kind`/`localAddr`/`localPort`/`host`/`port`/`broadcast`；Task 1 的 `window.tcpApi.udpClose`。

- [ ] **Step 1: 修改 label 计算与断开逻辑**

- 标签函数：`server` → `⬇ ${remoteAddr}:${remotePort} (接入)`；`client` → `⬈ ${remoteAddr}:${remotePort}`；`udp` → `⇄ UDP ${localAddr}:${localPort}`，`host && port` 时追加 ` → ${host}:${port}`，`broadcast` 时追加 ` [广播]`。
- `disconnect(row)`：`const res = row.kind === 'udp' ? await window.tcpApi.udpClose(row.id) : await window.tcpApi.clientDisconnect(row.id)`；失败 `ElMessage.warning(res.error ?? '断开失败')`。
- 按钮 disabled 条件保持 `row.kind === 'server' && !session.server.running`。
- 选中逻辑（`session.selectedConnId = row.id` + 日志）不变。

- [ ] **Step 2: 验证**

Run: `npm run typecheck`
Expected: 通过。

---

### Task 10: DataView.vue — UDP 发送目标、最近来源与事件展示

**Files:**
- Modify: `src/renderer/src/components/DataView.vue`

**Interfaces:**
- Consumes: `session.udpTargetByConn`/`session.setUdpTarget`/`session.lastPeerByConn`（Task 7）、`send(connId, payload, target)`（Task 1）。

- [ ] **Step 1: 脚本部分**

- `const isUdp = computed(() => targetConn.value?.kind === 'udp')`
- 发送目标计算属性（get 读 `session.udpTargetByConn[session.selectedConnId]`，set 调 `session.setUdpTarget`；端口 setter 用 `Number(v) || 0`）：

```ts
const udpTargetHost = computed({
  get: () => session.udpTargetByConn[session.selectedConnId]?.host ?? '',
  set: (v: string) => {
    const id = session.selectedConnId
    if (id) session.setUdpTarget(id, v, session.udpTargetByConn[id]?.port ?? 0)
  }
})
const udpTargetPort = computed({
  get: () => session.udpTargetByConn[session.selectedConnId]?.port ?? 0,
  set: (v: number | string) => {
    const id = session.selectedConnId
    if (id) session.setUdpTarget(id, session.udpTargetByConn[id]?.host ?? '', Number(v) || 0)
  }
})
```

- 选中 UDP 会话时初始化目标（watch `session.selectedConnId`，`immediate: true`）：若 `conn?.kind === 'udp'` 且 `!session.udpTargetByConn[id]`，执行 `session.setUdpTarget(id, conn.host ?? '', conn.port ?? 0)`。
- `const lastPeer = computed(() => session.selectedConnId ? session.lastPeerByConn[session.selectedConnId] : undefined)`；`useLastPeer()` 把 `lastPeer` 写入 `session.setUdpTarget`。
- `watch(lastPeer, (peer) => ...)`：若 `peer` 存在且当前目标 `host` 与 `port` 都为空（entry 不存在或 `!host && !port`），自动 `setUdpTarget(id, peer.addr, peer.port)`。
- `doSend()`：构造 `payload` 后，若 `targetConn.value?.kind === 'udp'`：取 `host = udpTargetHost.value.trim()`、`port = Number(udpTargetPort.value)`；`!host` → `ElMessage.warning('请填写目标地址'); return`；端口非 1–65535 整数 → `ElMessage.warning('目标端口应为 1-65535 的整数'); return`；然后 `window.tcpApi.send(session.selectedConnId, payload, { host, port })`。否则保持 `window.tcpApi.send(session.selectedConnId, payload)`。

- [ ] **Step 2: 模板部分**

- 头部标签：`isUdp` 时显示 `UDP {{ targetConn.localAddr }}:{{ targetConn.localPort }}`；其余保持"目标: remoteAddr:remotePort"。
- 发送栏内新增（`v-if="isUdp"`）：目标地址输入 `v-model="udpTargetHost"`、目标端口输入 `v-model.number="udpTargetPort"`（`type="number"` 或 number 修饰均可），以及 `el-button v-if="lastPeer" link type="primary" size="small" @click="useLastPeer"` 文案 `用最近来源 {{ lastPeer.addr }}:{{ lastPeer.port }}`。
- 事件时间行：接收区 `ev.peerAddr` 存在时显示 `{{ fmtTime(ev.timestamp) }} 来自 {{ ev.peerAddr }}:{{ ev.peerPort }} [in]`，否则原样 `[in]`；发送区 `ev.peerAddr` 存在时显示 `发往 {{ ev.peerAddr }}:{{ ev.peerPort }} [out]`，否则原样 `[out]`。

- [ ] **Step 3: 验证**

Run: `npm run typecheck && npm test && npm run build`
Expected: 全部通过，构建成功。

---

### Task 11: 文档更新与整体验证

**Files:**
- Modify: `dev-docs/DEVELOPMENT.md`（IPC 表增加 `network:udpOpen`/`network:udpClose`/`event:udpError` 与 `network:send` 可选 target；模块设计补 `UdpManager`/`bridge`/`payload`/`state` 一段，注明仅 UDP IPv4、广播需勾选"允许广播"）
- Modify: `dev-docs/ROADMAP.md`（里程碑表增加 UDP 一行 ✅）
- Modify: `README.md`（功能列表加 UDP 一条）

- [ ] **Step 1: 更新上述文档**

- [ ] **Step 2: 全量验证**

Run: `npm test && npm run typecheck && npm run build`
Expected: 测试全 PASS、两项 typecheck 通过、构建成功。

- [ ] **Step 3: 手工验收清单（交给用户在 Windows 本机执行 `npm run dev`）**

1. 打开 UDP 会话 A（本地端口 0，绑定 `127.0.0.1`），再开会话 B（本地端口 0）；连接列表出现两条 `⇄ UDP …`，可切换选中。
2. 选中 A，手动把目标填为 `127.0.0.1:B 的端口`，Hex 发送 `01 03`，B 的接收区出现 `来自 127.0.0.1:a端口 [in]`，A 的发送区出现 `发往 127.0.0.1:b端口 [out]`。
3. 选中 B，点击"用最近来源"能一键把目标填回 A 的端口并成功回复文本。
4. 切到"日志"页再切回"数据"页，选中 A 时之前填的目标仍在（存于 store）。
5. 勾选"允许广播"，目标填 `255.255.255.255:端口`，同网段另一台机器/工具能收到；不勾选时发送会提示错误。
6. 用已占用端口再开会话，面板弹"打开 UDP 失败: …EADDRINUSE…"，列表不新增条目；关闭会话后该端口可重新绑定。
7. TCP 回归：起 Server、Client 连接、Hex/Text 收发、断开一切如常；两端状态推送不会互相覆盖（起 UDP 会话后 TCP 连接仍在列表，反之亦然）。

---

## 计划自检（已执行）

- 设计文档 §3~§7 的要求均映射到 Task 1–11；无遗漏。
- 名称/签名一致：`encodePayload`/`PayloadInput`、`push`/`log`/`setWindowProvider`、`UdpManager.{open,close,send,getConnections,dispose,setStateBroadcaster}`、`mergeNetworkState`、store 的 `lastPeerByConn`/`udpTargetByConn`/`setUdpTarget`、`TcpApi.{udpOpen,udpClose,onUdpError,send(…,target?)}`。
- Review Focus 5 条均有对应测试（Task 4/5/6）。
