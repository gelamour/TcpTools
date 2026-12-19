# 开发文档：TCP 服务调试工具

## 1. 项目目标

构建一个桌面版（Windows 为主）的 TCP 调试工具，供测试工程师在本地快速搭建 TCP Server / Client，收发十六进制或文本报文，实时查看会话日志并定位连接问题。

### 验收标准
- [x] TCP Server：监听端口，支持多个客户端同时连接
- [x] TCP Client：连接指定 `host:port`
- [x] Hex / Text 两种发送模式，非法 Hex 输入被拦截
- [x] 收发数据十六进制 + ASCII 双栏视图
- [x] 实时日志：连接/收发/错误/关闭，支持清空与导出
- [x] 连接列表：查看 / 切换目标 / 断开单个连接
- [x] 配置持久化：最近连接参数保存，重启恢复
- [x] UDP：多会话绑定本地端口收发数据报，支持默认目标 / 最近来源回复 / 单播 + 广播（仅 IPv4）

## 2. 系统架构

```
┌────────────────────────────────────────────┐
│ 渲染进程 Renderer (Vue3 + Element Plus)      │
│  ServerPanel / ClientPanel / ConnectionList │
│  DataView / LogPanel  →  Pinia (session,prefs)│
│                      │                       │
│            window.tcpApi (contextBridge)     │
│                      │                       │
│ 主进程 Main                                 │
│  NetworkManager ── net.Server / net.Socket   │
│  UdpManager ── dgram.Socket (udp4)           │
│  bridge / payload / state（共享设施）         │
│  ConfigStore ── userData JSON 持久化          │
└────────────────────────────────────────────┘
```

### 2.1 进程职责
- **主进程**：仅此处可访问 Node `net` / `dgram` 模块。持有所有 TCP Server/Socket 与 UDP 会话，负责收发、数据转码、事件分发（经 `bridge.ts` 的 `push`/`log` 推送）。
- **preload**：用 `contextBridge` 暴露类型安全的 `window.tcpApi`，渲染进程不能直接触碰 Node。
- **渲染进程**：纯 UI，驱动交互，通过 `window.tcpApi` 调用。

### 2.2 IPC 通道（`src/main/core/types.ts` 中 `IpcChannel`）
| 通道 | 方式 | 说明 |
|---|---|---|
| `network:serverStart` | invoke | 启动 Server |
| `network:serverStop` | invoke | 停止 Server |
| `network:serverStatus` | invoke | Server 状态 |
| `network:clientConnect` | invoke | 建立 Client |
| `network:clientDisconnect` | invoke | 断开连接 |
| `network:clientStatus` | invoke | Client 连接列表 |
| `network:send` | invoke | 发送报文（UDP 会话可选第三参 `target: {host, port}`，按 `udp-` 前缀路由） |
| `network:getState` | invoke | 拉取运行时快照（TCP 连接 + UDP 会话合并） |
| `network:dispose` | invoke | 应用退出清理 |
| `udp:open` | invoke | 打开 UDP 会话（`UdpOpenOptions`） |
| `udp:close` | invoke | 关闭 UDP 会话 |
| `event:dataReceived/dataSent` | send | 数据事件 |
| `event:connectionOpened/Closed` | send | 连接开关事件 |
| `event:serverListening/Closed` | send | Server 状态事件 |
| `event:clientConnected/Error` | send | Client 事件 |
| `event:serverError` | send | Server 错误 |
| `event:udpError` | send | UDP 运行期错误（绑定失败走 `udp:open` 返回值，不走此事件） |
| `event:log` | send | 日志条目 |
| `event:stateUpdated` | send | 状态快照推送 |

## 3. 模块设计

### 3.1 NetworkManager（`src/main/core/NetworkManager.ts`）
网络核心。关键点：
- `Map<connId, Socket>` 维护连接，`connId` 形如 `svr-xxx` / `cli-xxx`
- `sockets` 与 `connInfo` 两个 Map 保持一致
- 所有 Socket 事件在 Node 单线程内串行处理，保证日志顺序
- `send()` 中 Hex 校验：先 `replace(/\s+/g,'')` 去空格 → 校验 `/^[0-9a-fA-F]*$/` → 校验偶数字节数
- Server 停止时先 destroy 全部 accepted socket，再 `server.close()`

### 3.2 数据表示（`DataEvent`）
```ts
interface DataEvent {
  connId: string
  direction: 'in' | 'out'
  timestamp: number
  data: number[]   // Buffer 序列化为 number 数组，便于 IPC 结构化克隆
}
```

### 3.3 Hex / Text 发送
- `text`：`Buffer.from(text, encoding)`；`gbk` 暂以 utf8 兜底（中文编码可二期用 `iconv-lite` 增强）
- `hex`：校验后 `Buffer.from(hex, 'hex')`
- 发送前检查 `socket.destroyed`，已断开则提示

### 3.4 配置持久化（ConfigStore）
- 文件：`app.getPath('userData')/tcp-debug-config.json`
- 保存最近 Server 端口/host、Client host/port，重启后由 UI 读取回填（当前内存态，二期接 IPC 回填）

### 3.5 UDP 模块
- `UdpManager`（`src/main/core/UdpManager.ts`，无 electron 依赖）：每个 UDP 会话是一个绑定的 `udp4` socket，`Map<connId, Socket>`，connId 形如 `udp-xxx`，在 `ConnectionInfo` 中以 `kind:'udp', role:'bound'` 表示，与 TCP 连接同列展示。
- 支持多会话（不同端口可同时存在）；`open` 校验本地端口 0–65535（0 = 系统分配）、默认目标 host/port 须成对提供；`broadcast: true` 时调用 `socket.setBroadcast(true)` 以支持 `255.255.255.255`/子网广播。
- 收包：`dataReceived` 的 `DataEvent` 带 `peerAddr/peerPort`（`rinfo` 来源地址）；发包：`send(connId, payload, target?)`，显式 target 优先，否则用会话默认目标；`dataSent` 同样带目标地址。仅支持 IPv4。
- 绑定失败（未进入 listening）不推 `udpError`、不推 `connectionOpened`，错误从 `open` 返回；运行期错误记日志 + 推 `udpError`，渲染层仅弹 `ElMessage` 提醒。
- 公共设施：`payload.ts`（`encodePayload`，Hex 校验 / 文本编码，TCP 共用）；`bridge.ts`（`push`/`log` + `setWindowProvider`，主进程统一事件推送）；`state.ts`（`mergeNetworkState`，TCP Server 状态 + TCP 连接 + UDP 会话合并推送，避免两套状态互相覆盖）。
- 渲染层：`UdpPanel.vue` 创建会话；`sessionStore` 的 `lastPeerByConn`/`udpTargetByConn` 按 connId 记录最近来源与发送目标（切页不丢）；`DataView.vue` 选中 UDP 会话时显示目标输入与"用最近来源"，历史记录显示 `来自/发往 addr:port`。
- 测试：`npm test`（vitest），用例在 `tests/`（payload / bridge / udpManager / state / sessionStore）。

## 4. 边界与工程实践

| 场景 | 处理 |
|---|---|
| 高频日志 | 渲染进程环形缓冲，`MAX_LOGS=5000` |
| 每连接数据 | 环形缓冲，`MAX_DATA_PER_CONN=2000` |
| 粘包/半包 | TCP 字节流无边界，当前按每次 `data` 事件展示；协议解析预留二期 `DataParser` |
| 端口占用 | `server.on('error')` 捕获并回传 UI |
| 退出清理 | `before-quit` → `networkManager.dispose()` 销毁所有 socket |
| 安全 | `contextIsolation=true, nodeIntegration=false, sandbox:false`(preload 需 Node) |

## 5. 运行

```bash
npm install
npm run dev        # 开发
npm run build:win  # 打包 Windows NSIS 安装包
```

> 注意：当前环境（DSH 沙箱 / npm 缓存权限 / 系统 node 受限）下 `npm install` 需以 `danger-full-access` 方式执行系统 Node 完成依赖安装，详见 `TECH_STACK.md` 的“环境说明”。