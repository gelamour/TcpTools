import { createServer, Server, Socket } from 'net'
import { ConnectionInfo, DataEvent, IpcChannel, NetworkState } from './types'
import { encodePayload, PayloadInput } from './payload'
import { push, log } from './bridge'

let idSeq = 0
function newConnId(prefix: 'svr' | 'cli'): string {
  idSeq += 1
  return `${prefix}-${Date.now().toString(36)}-${idSeq}`
}

/**
 * 网络层统一管理器：负责 TCP Server 与所有 TCP Client 的建立/销毁，
 * 向渲染进程推送所有数据/连接/日志事件。
 * 渲染进程不直接接触 net 模块，全部经过此处转发的 IPC。
 */
export class NetworkManager {
  private server: Server | null = null
  private serverPort = 0
  private serverHost = '0.0.0.0'
  private serverRunning = false

  /** key = connId -> socket */
  private readonly sockets = new Map<string, Socket>()
  private readonly connInfo = new Map<string, ConnectionInfo>()

  constructor() {
    this.handleConnection = this.handleConnection.bind(this)
    this.handleSocketClose = this.handleSocketClose.bind(this)
    this.handleSocketError = this.handleSocketError.bind(this)
  }

  // ---------- 状态广播（由 index.ts 注入合并后的广播函数） ----------
  private stateBroadcaster: () => void = () => {}

  setStateBroadcaster(fn: () => void): void {
    this.stateBroadcaster = fn
  }

  private pushState(): void {
    this.stateBroadcaster()
  }

  getState(): NetworkState {
    return {
      server: {
        running: this.serverRunning,
        port: this.serverPort,
        host: this.serverHost
      },
      connections: Array.from(this.connInfo.values())
    }
  }

  // ================= Server =================
  async serverStart(port: number, host = '0.0.0.0'): Promise<{ ok: boolean; error?: string }> {
    if (this.serverRunning) {
      return { ok: false, error: 'Server 已在运行' }
    }
    return new Promise((resolve) => {
      const server = createServer(this.handleConnection)
      server.on('error', (err: NodeJS.ErrnoException) => {
        log('', 'error', `Server 错误: ${err.message}`)
        push(IpcChannel.serverError, { error: err.message })
        this.serverRunning = false
        this.server = null
        resolve({ ok: false, error: err.message })
      })
      server.on('listening', () => {
        this.serverRunning = true
        log('', 'success', `Server 已监听 ${host}:${port}`)
        push(IpcChannel.serverListening, { port, host })
        this.pushState()
        resolve({ ok: true })
      })
      server.on('close', () => {
        this.serverRunning = false
        log('', 'info', 'Server 已停止')
        push(IpcChannel.serverClosed, {})
        this.pushState()
      })
      server.listen(port, host)
      this.server = server
      this.serverPort = port
      this.serverHost = host
    })
  }

  async serverStop(): Promise<{ ok: boolean; error?: string }> {
    if (!this.server) {
      return { ok: false, error: 'Server 未运行' }
    }
    const s = this.server
    this.server = null
    return new Promise((resolve) => {
      // 先断开所有已接受的客户端
      for (const [id, sock] of this.sockets) {
        if (this.connInfo.get(id)?.role === 'accepted') {
          sock.destroy()
        }
      }
      s.close(() => resolve({ ok: true }))
      setTimeout(() => resolve({ ok: true }), 300)
    })
  }

  // ================= 收到的连接处理 =================
  private handleConnection(socket: Socket): void {
    const remote = socket.remoteAddress ?? 'unknown'
    const remotePort = socket.remotePort ?? 0
    const connId = newConnId('svr')
    const info: ConnectionInfo = {
      id: connId,
      kind: 'server',
      role: 'accepted',
      localAddr: socket.localAddress ?? '0.0.0.0',
      localPort: socket.localPort ?? 0,
      remoteAddr: remote,
      remotePort,
      connectedAt: Date.now()
    }
    this.sockets.set(connId, socket)
    this.connInfo.set(connId, info)

    log(connId, 'info', `客户端接入 ${remote}:${remotePort} (${connId})`)
    push(IpcChannel.connectionOpened, info)

    socket.setNoDelay(true)
    socket.on('data', (buf) => this.handleData(connId, buf))
    socket.on('close', () => this.handleSocketClose(connId))
    socket.on('error', (err) => this.handleSocketError(connId, err))

    this.pushState()
  }

  private handleData(connId: string, buf: Buffer): void {
    const event: DataEvent = {
      connId,
      direction: 'in',
      timestamp: Date.now(),
      data: Array.from(buf)
    }
    push(IpcChannel.dataReceived, event)
    log(connId, 'info', `收到 ${buf.length} 字节`)
  }

  private handleSocketClose(connId: string): void {
    const info = this.connInfo.get(connId)
    if (!info) return
    log(connId, 'info', `连接关闭 ${info.remoteAddr}:${info.remotePort}`)
    push(IpcChannel.connectionClosed, info)
    this.sockets.delete(connId)
    this.connInfo.delete(connId)
    this.pushState()
  }

  private handleSocketError(connId: string, err: Error): void {
    log(connId, 'error', `连接错误: ${err.message}`)
    push(IpcChannel.clientError, { connId, error: err.message })
  }

  // ================= Client =================
  async clientConnect(host: string, port: number): Promise<{ ok: boolean; id?: string; error?: string }> {
    const connId = newConnId('cli')
    return new Promise((resolve) => {
      const socket = new Socket()
      const info: ConnectionInfo = {
        id: connId,
        kind: 'client',
        role: 'outgoing',
        localAddr: '',
        localPort: 0,
        remoteAddr: host,
        remotePort: port,
        host,
        port,
        connectedAt: Date.now()
      }
      this.sockets.set(connId, socket)
      this.connInfo.set(connId, info)

      socket.setNoDelay(true)
      socket.on('connect', () => {
        const local = socket.localAddress ?? ''
        const localPort = socket.localPort ?? 0
        info.localAddr = local
        info.localPort = localPort
        info.connectedAt = Date.now()
        log(connId, 'success', `已连接 ${host}:${port} (${connId})`)
        push(IpcChannel.clientConnected, info)
        this.pushState()
        resolve({ ok: true, id: connId })
      })
      socket.on('data', (buf) => this.handleData(connId, buf))
      socket.on('close', () => this.handleSocketClose(connId))
      socket.on('error', (err) => {
        log(connId, 'error', `连接失败 ${host}:${port}: ${err.message}`)
        push(IpcChannel.clientError, { connId, error: err.message })
        // 未建立连接即失败：清理
        if (this.connInfo.has(connId) && !this.sockets.get(connId)?.connecting) {
          this.handleSocketClose(connId)
        }
        resolve({ ok: false, error: err.message })
      })

      socket.connect({ host, port })
    })
  }

  async clientDisconnect(connId: string): Promise<{ ok: boolean; error?: string }> {
    const sock = this.sockets.get(connId)
    if (!sock) return { ok: false, error: '连接不存在' }
    sock.destroy()
    // close 事件会走 handleSocketClose 清理
    return { ok: true }
  }

  // ================= 发送 =================
  async send(
    connId: string,
    payload: PayloadInput
  ): Promise<{ ok: boolean; error?: string }> {
    const sock = this.sockets.get(connId)
    if (!sock || sock.destroyed) return { ok: false, error: '连接不存在或已断开' }

    const encoded = encodePayload(payload)
    if (!encoded.ok) return { ok: false, error: encoded.error }
    const buf = encoded.buf

    return new Promise((resolve) => {
      sock.write(buf, (err) => {
        if (err) {
          log(connId, 'error', `发送失败: ${err.message}`)
          resolve({ ok: false, error: err.message })
          return
        }
        const event: DataEvent = {
          connId,
          direction: 'out',
          timestamp: Date.now(),
          data: Array.from(buf)
        }
        push(IpcChannel.dataSent, event)
        log(connId, 'info', `发送 ${buf.length} 字节`)
        resolve({ ok: true })
      })
    })
  }

  /** 应用退出前清理 */
  dispose(): void {
    try {
      for (const sock of this.sockets.values()) sock.destroy()
      this.sockets.clear()
      this.connInfo.clear()
      this.server?.close()
      this.server = null
    } catch {
      /* ignore */
    }
  }
}