# UDP 收发功能设计文档

> 日期：2026-12-19
> 状态：待评审
> 关联：方案 A（渲染层复用连接列表与数据视图，主进程新增独立 UdpManager）

## 1. 意图与目标

在现有 TCP 调试工具中加入 UDP 数据报收发能力，供测试工程师在本地调试 UDP 设备/服务。

### 目标

- 支持创建**多个** UDP 会话：绑定本地地址/端口（端口填 0 表示系统随机分配）；可配置默认目标 `host:port`；可勾选"允许广播"。
- 收到任意来源的数据报，并在记录中展示来源地址；可向指定目标（默认目标 / 最近来源 / 手填）发送数据报。
- 复用现有的 Hex/Text 发送校验与编码、收发历史、日志、环形缓冲、显示格式、暗色主题。
- UDP 会话与 TCP 连接出现在同一个连接列表中，可切换选中、可关闭。

### 非目标

- 不支持 IPv6（仅 `udp4`）。
- 不支持组播（`addMembership`）。
- 不做定时/循环发送、不做协议解析（`DataParser` 仍为后续事项）。
- 不持久化 UDP 表单参数（`ConfigStore` 不动）。

### 反目标

- 不重复实现 Hex 校验 / 文本编码。
- 不改变 TCP 已有的行为与事件语义。

## 2. 选定方案

**方案 A（已确认）**：渲染层复用现有连接列表与数据视图，UDP 会话作为 `kind: 'udp'` 的条目进入同一 `connections` 列表；主进程新增独立 `UdpManager`（`dgram`），与 `NetworkManager` 并列；抽出共享的报文编码与事件推送小模块供两者使用。

放弃的备选：

- 方案 B（独立 UDP 模块 + 独立界面）：ConnectionList、DataView、Hex 校验、历史缓冲、日志都要复制一份，后续改进要改两处。
- 方案 C（先抽象通用传输层再统一）：需改动已验收的 TCP 代码，回归风险与工期都明显更大，当前收益低。

## 3. 共享类型改动（`src/main/core/types.ts`）

### 3.1 连接信息

```ts
export type ConnectionKind = 'server' | 'client' | 'udp'
// ConnectionInfo.role 增加 'bound'
role: 'listener' | 'accepted' | 'outgoing' | 'bound'
```

`ConnectionInfo` 新增可选字段：`broadcast?: boolean`（UDP 会话是否允许广播）。

UDP 会话字段约定：

| 字段 | 值 |
|---|---|
| `id` | `udp-<base36 时间戳>-<自增序号>` |
| `kind` | `'udp'` |
| `role` | `'bound'` |
| `localAddr` / `localPort` | 实际绑定地址，来自 `socket.address()` |
| `remoteAddr` / `remotePort` | 默认目标地址；未配置时为 `''` / `0` |
| `host` / `port` | 同默认目标 |
| `broadcast` | 是否允许广播 |
| `connectedAt` | 打开时间 |

### 3.2 数据事件

`DataEvent` 新增可选字段：

```ts
peerAddr?: string
peerPort?: number
```

UDP 事件：`direction: 'in'` 时为来源地址；`'out'` 时为发送目标地址。TCP 事件不填这两个字段，渲染层按"字段存在与否"展示，不依赖 kind。

### 3.3 UDP 原语

```ts
export interface UdpOpenOptions {
  localPort: number          // 0 = 系统分配
  localHost?: string         // 默认 '0.0.0.0'
  targetHost?: string        // 默认目标（可选；须与 targetPort 同时提供）
  targetPort?: number
  broadcast?: boolean
}

export interface UdpSendTarget {
  host: string
  port: number
}
```

### 3.4 IPC 通道与 API

`IpcChannel` 新增：

- `udpOpen: 'udp:open'`（invoke）
- `udpClose: 'udp:close'`（invoke）
- `udpError: 'event:udpError'`（main → renderer）

`TcpApi` 变化：

```ts
udpOpen(options: UdpOpenOptions): Promise<{ ok: boolean; id?: string; error?: string }>
udpClose(id: string): Promise<{ ok: boolean; error?: string }>
send(connId: string, payload: DataPayload, target?: UdpSendTarget): Promise<{ ok: boolean; error?: string }>
onUdpError(cb: (e: { connId: string; error: string }) => void): () => void
```

`NetworkState` 结构不变（`server` 仍仅指 TCP Server；UDP 会话在 `connections` 里）。

## 4. 主进程设计

### 4.1 共享小模块

- `src/main/core/payload.ts`
  - 导出 `encodePayload(payload): { ok: true; buf: Buffer } | { ok: false; error: string }`。
  - 内容为从 `NetworkManager.send` 原样抽出的逻辑：hex 去空格、校验 `/^[0-9a-fA-F]*$/`、校验偶数长度、`Buffer.from(hex,'hex')`；text 按 utf8/ascii 编码，gbk 暂按 utf8 兜底。错误文案保持原文（"十六进制含非法字符"、"十六进制字节数必须为偶数"）。
  - `NetworkManager.send` 改为调用它，对外行为不变。
- `src/main/core/bridge.ts`
  - `push(channel: string, payload: unknown): void`：逻辑同原 `NetworkManager.push`（`getMainWindow()` + `isDestroyed()` 判断）。
  - `log(connId: string, level: LogEntry['level'], message: string): void`：模块级 `logSeq`，逻辑同原 `NetworkManager.log`，走 `IpcChannel.log`。
  - `NetworkManager` 改为使用 bridge（behavior 不变）；`UdpManager` 直接复用。

### 4.2 UdpManager（`src/main/core/UdpManager.ts`）

仅 `udp4`。内部状态：`sockets: Map<string, DgramSocket>`、`infos: Map<string, ConnectionInfo>`、`stateBroadcaster?: () => void`。

**`setStateBroadcaster(fn)`**：注入状态广播回调（见 4.3）。

**`open(options: UdpOpenOptions)`**

1. 参数校验：`localPort` 为 0–65535 的整数；`targetHost` 与 `targetPort` 要么都空，要么都填且端口为 1–65535 的整数。
2. `createSocket('udp4')`。
3. 监听 `listening`：取 `socket.address()` 写入 `info.localAddr/localPort`；日志 success `UDP 已绑定 ${addr}:${port}`（有默认目标时追加 `，默认目标 ${host}:${port}`）；若 `broadcast` 为真，先 `socket.setBroadcast(true)`；push `connectionOpened`；调用 `stateBroadcaster()`；resolve `{ ok: true, id }`。
4. 监听 `message(msg, rinfo)`：push `dataReceived`，`DataEvent` 含 `peerAddr: rinfo.address`、`peerPort: rinfo.port`；日志 info `收到 ${msg.length} 字节 来自 ${rinfo.address}:${rinfo.port}`。
5. 监听 `error(err)`：日志 error `UDP 错误: ${err.message}`（主进程是唯一写这条日志的地方）；若尚未进入 `listening`（绑定失败）：清理 maps、关闭 socket、resolve `{ ok: false, error }`（**不**推 `event:udpError`，由 `udpOpen` 返回值提示）。已进入运行态的运行时错误：日志 + push `event:udpError` `{ connId, error: err.message }`，不自动移除会话。
6. 监听 `close`：日志 info `UDP 会话已关闭`；push `connectionClosed`；清理 maps；调用 `stateBroadcaster()`。
7. `socket.bind(localPort, localHost ?? '0.0.0.0')`。
8. 用 settled 标志保证 resolve 只发生一次。

**`close(id: string)`**

- 不存在 → `{ ok: false, error: '会话不存在' }`。
- `socket.close()`（`try/catch` 处理未绑定即关闭的情形）；清理与状态广播统一由 `close` 事件完成；返回 `{ ok: true }`。

**`send(id, payload, target?: UdpSendTarget)`**

1. socket 不存在或已关闭 → `{ ok: false, error: '会话不存在或已关闭' }`。
2. `encodePayload(payload)` 失败直接返回。
3. 目标：显式 `target` 优先，否则会话的默认目标 `info.host/port`；都没有 → `{ ok: false, error: '未指定目标地址' }`；校验 host 非空、port 为 1–65535 整数。
4. `socket.send(buf, port, host, cb)`：失败则日志 error `发送失败: ...` 并返回错误；成功则 push `dataSent`，`DataEvent` 含 `peerAddr: host`、`peerPort: port`；日志 info `发送 ${buf.length} 字节 至 ${host}:${port}`；resolve `{ ok: true }`。

**`getConnections()`**：返回 `Array.from(infos.values())`。

**`dispose()`**：关闭全部 socket 并清空 maps。

### 4.3 状态合并（`src/main/index.ts`、`src/main/ipc.ts`）

- `index.ts` 创建 `udpManager`；导出 `getUdpManager()`。
- 导出 `getAppState(): NetworkState`：`{ server: networkManager.getState().server, connections: [...networkManager.getState().connections, ...udpManager.getConnections()] }`。
- 导出 `broadcastState()`：把 `getAppState()` 通过 `event:stateUpdated` 推给主窗口。
- `NetworkManager.pushState()` 与 `UdpManager` 的状态广播都改为调用注入的 broadcaster（`setStateBroadcaster(broadcastState)`，在 `index.ts` 构造后注入），保证任一方的变化都推送**合并后**的完整列表，避免两套状态互相覆盖。
- `ipc.ts` 的 `getState` handler 返回 `getAppState()`。
- `before-quit` 增加 `udpManager.dispose()`。

### 4.4 IPC 与 preload

- `ipcMain.handle(udpOpen)` → `udpManager.open(options)`。
- `ipcMain.handle(udpClose)` → `udpManager.close(id)`。
- `send` handler 增加第三个参数 `target` 透传给 `NetworkManager.send` / `UdpManager.send`（按 `connId` 前缀或是否存在于对应管理器路由；具体由 ipc.ts 决定，建议按前缀 `udp-` 路由到 UdpManager）。
- `src/preload/index.ts` 增加 `udpOpen`、`udpClose`、`onUdpError`，并让 `send` 透传 `target`。

## 5. 渲染层设计

### 5.1 `stores/prefsStore.ts`

新增 UDP 表单字段（纯内存，与现有偏好一致）：

```ts
udpLocalPort = 0
udpLocalHost = '0.0.0.0'
udpTargetHost = ''
udpTargetPort = 0
udpBroadcast = false
```

### 5.2 `stores/sessionStore.ts`

新增两块按 `connId` 索引的状态（放 store 而不是组件本地，因为 `DataView` 在切到"日志"页时会被 `v-if` 销毁，组件本地状态会丢）：

```ts
// 每个会话最近一次收到 UDP 报文的来源
lastPeerByConn: Record<string, { addr: string; port: number }>
// 每个 UDP 会话在数据视图中当前填写的发送目标
udpTargetByConn: Record<string, { host: string; port: number }>
```

- `pushData` 收到 `direction === 'in'` 且带 `peerAddr` 的事件时（无论该会话当前是否被选中），更新 `lastPeerByConn[connId]`。
- 提供 `setUdpTarget(connId, host, port)` 写入 `udpTargetByConn`。
- 切换/关闭会话不清理这两块（`clearLogs` 只清日志与数据历史，维持现有行为即可）。

### 5.3 `components/UdpPanel.vue`（新增）

卡片 "UDP 会话"，含：本地端口（number）、绑定地址、默认目标地址、目标端口、`允许广播` 复选框、`打开` 按钮。

- 点击：前端校验（端口为整数且在范围内；目标 host 与 port 要么都空要么都填）后调用 `window.tcpApi.udpOpen({...})`；失败 `ElMessage.error`。
- 成功后表单保持，可继续创建多个会话。
- 位置：`App.vue` 左侧栏，`ClientPanel` 之后、`ConnectionList` 之前。

### 5.4 `components/ConnectionList.vue`

- 标签按 kind 区分：
  - `server`：`⬇ addr:port (接入)`（保持现状）
  - `client`：`⬈ addr:port`（保持现状）
  - `udp`：`⇄ UDP localAddr:localPort`，有默认目标时追加 ` → host:port`，`broadcast` 为真时追加 `[广播]` 小标记。
- "断开"按钮：`kind === 'udp'` 调 `window.tcpApi.udpClose(row.id)`，否则保持 `clientDisconnect(row.id)`。
- 现有 `server` 类型的 disabled 判断不变。

### 5.5 `components/DataView.vue`

选中的是 UDP 会话（`targetConn?.kind === 'udp'`）时：

- 头部标签显示 `UDP {{ localAddr }}:{{ localPort }}`（取代 TCP 的"目标: …"）。
- 发送栏增加"目标地址 / 目标端口"输入框，值读写 `session.udpTargetByConn[selectedConnId]`（经 `setUdpTarget`）。
- 选中 UDP 会话时：若 `udpTargetByConn[connId]` 尚无该会话条目（首次选中或用户没填过），用该会话的默认目标（如有）初始化。
- "最近来源"读 `session.lastPeerByConn[connId]`：有值时显示可点击的"用最近来源 addr:port"按钮，一键填入目标输入。
- `pushData` 侧已在收到数据时记录最近来源；若当前目标输入为空（host 与 port 均空）且新来源到达，`DataView` 通过 watch `lastPeerByConn[connId]` 自动填入。
- 发送前校验目标 host 非空、端口 1–65535；调用 `window.tcpApi.send(connId, payload, { host, port })`。
- 历史记录时间行：`ev.peerAddr` 存在时显示 `来自 addr:port [in]` / `发往 addr:port [out]`；TCP 记录保持原样。
- 非 UDP 会话：发送栏与展示逻辑保持现状。

### 5.6 `App.vue`

- 左侧栏加入 `<UdpPanel />`。
- 订阅 `api.onUdpError`：只弹 `ElMessage.error('UDP 错误: ' + e.error)` 做即时提醒，**不**再 `pushLog`（主进程已经通过 `onLog` 写入同一条错误日志，避免重复行）。
- `onConnectionClosed` 的日志文案可保持通用（`会话已关闭` 或维持 `连接已关闭`）。

## 6. 边界与错误处理

| 场景 | 处理 |
|---|---|
| 端口被占用 / 绑定失败 | `open` 的 `error` 事件 resolve `{ ok:false, error }`，UI 弹错误，不留在连接列表 |
| 同端口重复开会话 | 同上（`EADDRINUSE`） |
| 未设默认目标且 DataView 目标未填 | 返回"未指定目标地址"提示 |
| 空数据报（0 字节） | 允许（合法 UDP 语义） |
| 广播到 `255.255.255.255`/子网广播 | 需在会话上勾选"允许广播"（`setBroadcast(true)`）；否则系统拒绝并回传错误 |
| 运行中 socket 错误 | 主进程记日志 + `udpError` 事件 → `App.vue` 弹 ElMessage 提醒（不重复写日志），会话保留在列表 |
| 关闭会话 / 退出应用 | `close` 事件统一清理并广播状态；退出时 `dispose()` 关闭全部 |
| IPv6 地址 | 不支持（udp4），解析/绑定失败会回传错误提示 |

## 7. 验证方式

- `npm run typecheck` 通过。
- 手工验证：
  - 本机开两个 UDP 会话（不同端口），互相发送文本与 Hex；
  - 接收记录显示来源地址，"用最近来源"可回复；
  - 勾选广播后向 `255.255.255.255` 发送，同网段可见；
  - 关闭会话后端口释放；日志、收发历史、显示格式切换正常；
  - TCP 原有功能回归：起 Server / 连 Client / 收发 / 断开均不受影响。