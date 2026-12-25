// 网络连接相关共享类型。主进程、preload、渲染进程共用。

/** 连接类型 */
export type ConnectionKind = 'server' | 'client' | 'udp'

/** 一条网络连接的唯一标识 */
export interface ConnectionInfo {
  id: string
  kind: ConnectionKind
  /** 对 Server 而言：局域端口；对 Client 而言：远程端口 */
  role: 'listener' | 'accepted' | 'outgoing' | 'bound'
  localAddr: string
  localPort: number
  remoteAddr: string
  remotePort: number
  connectedAt: number
  peerId?: string
  /** client 有 fixed 远程地址 */
  host?: string
  port?: number
  /** UDP 会话：是否允许广播 */
  broadcast?: boolean
}

/** 数据事件（收到/发送的字节流） */
export interface DataEvent {
  connId: string
  direction: 'in' | 'out'
  timestamp: number
  data: number[] // Uint8Array 序列化为 number 数组便于 IPC 传输
  /** UDP：in 为来源地址，out 为发送目标地址 */
  peerAddr?: string
  peerPort?: number
}

/** UDP 会话打开参数 */
export interface UdpOpenOptions {
  localPort: number // 0 = 系统分配
  localHost?: string // 默认 '0.0.0.0'
  targetHost?: string // 默认目标（可选；须与 targetPort 同时提供）
  targetPort?: number
  broadcast?: boolean
}

/** UDP 发送目标 */
export interface UdpSendTarget {
  host: string
  port: number
}

/** 日志条目 */
export interface LogEntry {
  id: number
  connId: string
  ts: number
  level: 'info' | 'warn' | 'error' | 'success'
  message: string
}

/** 收发数据的表述 —— 渲染进程提交的原语（hex 字符串 或 文本） */
export type DataPayload =
  | { mode: 'hex'; hex: string } // 形如 "01 03 00 00"
  | { mode: 'text'; text: string; encoding: Encoding }

/** 编码 */
export type Encoding = 'utf8' | 'gbk' | 'ascii' | 'hex'

/** Server 会话结构（UI 用） */
export interface ServerSession {
  id: string
  port: number
  host: string
  running: boolean
  boundAddress?: string
}

/** 一个窗口里汇总的运行时快照（可选精简） */

/** IPC 事件通道名 */
export const IpcChannel = {
  // invoke
  serverStart: 'network:serverStart',
  serverStop: 'network:serverStop',
  serverStatus: 'network:serverStatus',
  clientConnect: 'network:clientConnect',
  clientDisconnect: 'network:clientDisconnect',
  clientStatus: 'network:clientStatus',
  send: 'network:send',
  dispose: 'network:dispose',
  getState: 'network:getState',
  udpOpen: 'udp:open',
  udpClose: 'udp:close',
  serialList: 'serial:list',
  serialOpen: 'serial:open',
  serialClose: 'serial:close',
  serialSend: 'serial:send',
  serialGetState: 'serial:getState',
  // event (main -> renderer)
  dataReceived: 'event:dataReceived',
  dataSent: 'event:dataSent',
  connectionOpened: 'event:connectionOpened',
  connectionClosed: 'event:connectionClosed',
  serverListening: 'event:serverListening',
  serverClosed: 'event:serverClosed',
  clientConnected: 'event:clientConnected',
  clientError: 'event:clientError',
  serverError: 'event:serverError',
  udpError: 'event:udpError',
  serialDataReceived: 'event:serialDataReceived',
  serialDataSent: 'event:serialDataSent',
  serialStateUpdated: 'event:serialStateUpdated',
  serialError: 'event:serialError',
  log: 'event:log',
  stateUpdated: 'event:stateUpdated'
} as const

/** preload 暴露给渲染进程的 API 定义 */
export interface TcpApi {
  serverStart(port: number, host?: string): Promise<{ ok: boolean; error?: string }>
  serverStop(): Promise<{ ok: boolean; error?: string }>
  serverStatus(): Promise<{ running: boolean; port?: number; host?: string }>
  clientConnect(host: string, port: number): Promise<{ ok: boolean; id?: string; error?: string }>
  clientDisconnect(id: string): Promise<{ ok: boolean; error?: string }>
  clientStatus(): Promise<ConnectionInfo[]>
  send(connId: string, payload: DataPayload, target?: UdpSendTarget): Promise<{ ok: boolean; error?: string }>
  dispose(): Promise<void>
  getState(): Promise<NetworkState>
  udpOpen(options: UdpOpenOptions): Promise<{ ok: boolean; id?: string; error?: string }>
  udpClose(id: string): Promise<{ ok: boolean; error?: string }>
  serialList(): Promise<SerialPortInfo[]>
  serialOpen(options: SerialOpenOptions): Promise<{ ok: boolean; error?: string }>
  serialClose(): Promise<{ ok: boolean; error?: string }>
  serialSend(payload: DataPayload): Promise<{ ok: boolean; error?: string }>
  serialGetState(): Promise<SerialState>

  onDataReceived(cb: (e: DataEvent) => void): () => void
  onDataSent(cb: (e: DataEvent) => void): () => void
  onConnectionOpened(cb: (i: ConnectionInfo) => void): () => void
  onConnectionClosed(cb: (i: ConnectionInfo) => void): () => void
  onServerListening(cb: (i: { port: number; host: string }) => void): () => void
  onServerClosed(cb: () => void): () => void
  onClientConnected(cb: (i: ConnectionInfo) => void): () => void
  onClientError(cb: (e: { connId: string; error: string }) => void): () => void
  onServerError(cb: (e: { error: string }) => void): () => void
  onUdpError(cb: (e: { connId: string; error: string }) => void): () => void
  onSerialDataReceived(cb: (e: SerialDataEvent) => void): () => void
  onSerialDataSent(cb: (e: SerialDataEvent) => void): () => void
  onSerialStateUpdated(cb: (s: SerialState) => void): () => void
  onSerialError(cb: (e: { error: string }) => void): () => void
  onLog(cb: (e: LogEntry) => void): () => void
  onStateUpdated(cb: (s: NetworkState) => void): () => void
}

/** 汇总运行时状态（UI 初次加载时拉取） */
export interface NetworkState {
  server: { running: boolean; port?: number; host?: string }
  connections: ConnectionInfo[]
}

/** 串口校验位 */
export type SerialParity = 'none' | 'even' | 'odd' | 'mark' | 'space'

/** 枚举到的串口设备信息 */
export interface SerialPortInfo {
  path: string
  manufacturer?: string
  friendlyName?: string
  vendorId?: string
  productId?: string
}

/** 打开串口参数 */
export interface SerialOpenOptions {
  path: string
  baudRate: number
  dataBits: 5 | 6 | 7 | 8
  stopBits: 1 | 1.5 | 2
  parity: SerialParity
}

/** 串口当前状态 */
export interface SerialState {
  opened: boolean
  path?: string
  options?: SerialOpenOptions
}

/** 串口数据事件 */
export interface SerialDataEvent {
  path: string
  direction: 'in' | 'out'
  timestamp: number
  data: number[]
}