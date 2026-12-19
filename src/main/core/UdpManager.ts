import { createSocket, Socket as DgramSocket } from 'dgram'
import type { AddressInfo } from 'net'
import { ConnectionInfo, DataEvent, IpcChannel, UdpOpenOptions, UdpSendTarget } from './types'
import { log, push } from './bridge'
import { encodePayload, PayloadInput } from './payload'

let udpSeq = 0
function newUdpId(): string {
  udpSeq += 1
  return `udp-${Date.now().toString(36)}-${udpSeq}`
}

/**
 * UDP 会话管理器：每个会话是一个绑定了本地端口的 udp4 socket，
 * 可接收任意来源的数据报，并向指定目标发送数据报。
 * 无 electron 依赖（事件经 bridge 推送），便于单元测试。
 */
export class UdpManager {
  private readonly sockets = new Map<string, DgramSocket>()
  private readonly infos = new Map<string, ConnectionInfo>()
  private stateBroadcaster: () => void = () => {}

  setStateBroadcaster(fn: () => void): void {
    this.stateBroadcaster = fn
  }

  getConnections(): ConnectionInfo[] {
    return Array.from(this.infos.values())
  }

  open(options: UdpOpenOptions): Promise<{ ok: boolean; id?: string; error?: string }> {
    const localPort = options.localPort
    if (!Number.isInteger(localPort) || localPort < 0 || localPort > 65535) {
      return Promise.resolve({ ok: false, error: '本地端口无效' })
    }
    const localHost = options.localHost?.trim() || '0.0.0.0'
    const targetHost = options.targetHost?.trim() || ''
    const targetPort = options.targetPort ?? 0
    if (targetHost || targetPort) {
      if (!targetHost) return Promise.resolve({ ok: false, error: '默认目标地址不能为空' })
      if (!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
        return Promise.resolve({ ok: false, error: '默认目标端口无效' })
      }
    }

    const connId = newUdpId()
    return new Promise((resolve) => {
      const socket = createSocket('udp4')
      let settled = false
      let listening = false

      const info: ConnectionInfo = {
        id: connId,
        kind: 'udp',
        role: 'bound',
        localAddr: localHost,
        localPort,
        remoteAddr: targetHost,
        remotePort: targetHost ? targetPort : 0,
        host: targetHost || undefined,
        port: targetHost ? targetPort : undefined,
        broadcast: !!options.broadcast,
        connectedAt: Date.now()
      }
      this.sockets.set(connId, socket)
      this.infos.set(connId, info)

      socket.on('listening', () => {
        listening = true
        const addr = socket.address() as AddressInfo
        info.localAddr = addr.address
        info.localPort = addr.port
        if (options.broadcast) {
          try {
            socket.setBroadcast(true)
          } catch {
            /* 忽略：个别平台设置失败不影响单播 */
          }
        }
        log(
          connId,
          'success',
          `UDP 已绑定 ${info.localAddr}:${info.localPort}` +
            (targetHost ? `，默认目标 ${targetHost}:${targetPort}` : '')
        )
        push(IpcChannel.connectionOpened, info)
        this.stateBroadcaster()
        if (!settled) {
          settled = true
          resolve({ ok: true, id: connId })
        }
      })

      socket.on('message', (msg, rinfo) => {
        const event: DataEvent = {
          connId,
          direction: 'in',
          timestamp: Date.now(),
          data: Array.from(msg),
          peerAddr: rinfo.address,
          peerPort: rinfo.port
        }
        push(IpcChannel.dataReceived, event)
        log(connId, 'info', `收到 ${msg.length} 字节 来自 ${rinfo.address}:${rinfo.port}`)
      })

      socket.on('error', (err: NodeJS.ErrnoException) => {
        log(connId, 'error', `UDP 错误: ${err.message}`)
        if (!listening) {
          // 绑定失败：清理，不推 connectionOpened / udpError，错误由 open 返回值提示
          this.sockets.delete(connId)
          this.infos.delete(connId)
          try {
            socket.close()
          } catch {
            /* ignore */
          }
          if (!settled) {
            settled = true
            resolve({ ok: false, error: err.message })
          }
        } else {
          // 运行期错误：提醒 UI，会话保留
          push(IpcChannel.udpError, { connId, error: err.message })
        }
      })

      socket.on('close', () => {
        if (!this.infos.has(connId)) return
        log(connId, 'info', 'UDP 会话已关闭')
        push(IpcChannel.connectionClosed, info)
        this.sockets.delete(connId)
        this.infos.delete(connId)
        this.stateBroadcaster()
      })

      socket.bind(localPort, localHost)
    })
  }

  close(id: string): Promise<{ ok: boolean; error?: string }> {
    const socket = this.sockets.get(id)
    if (!socket) return Promise.resolve({ ok: false, error: '会话不存在' })
    try {
      socket.close()
    } catch (err) {
      return Promise.resolve({ ok: false, error: (err as Error).message })
    }
    // close 事件异步到达；先摘除 socket，使期间的 send/close 立即得到明确错误
    this.sockets.delete(id)
    return Promise.resolve({ ok: true })
  }

  send(
    connId: string,
    payload: PayloadInput,
    target?: UdpSendTarget
  ): Promise<{ ok: boolean; error?: string }> {
    const socket = this.sockets.get(connId)
    const info = this.infos.get(connId)
    if (!socket || !info) return Promise.resolve({ ok: false, error: '会话不存在或已关闭' })

    const encoded = encodePayload(payload)
    if (!encoded.ok) return Promise.resolve({ ok: false, error: encoded.error })
    const buf = encoded.buf

    const host = (target ? target.host : info.host ?? '').trim()
    const port = target ? target.port : info.port ?? 0
    if (!host) return Promise.resolve({ ok: false, error: '未指定目标地址' })
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return Promise.resolve({ ok: false, error: '目标端口无效' })
    }

    return new Promise((resolve) => {
      try {
        socket.send(buf, port, host, (err) => {
          if (err) {
            log(connId, 'error', `发送失败: ${err.message}`)
            resolve({ ok: false, error: err.message })
            return
          }
          const event: DataEvent = {
            connId,
            direction: 'out',
            timestamp: Date.now(),
            data: Array.from(buf),
            peerAddr: host,
            peerPort: port
          }
          push(IpcChannel.dataSent, event)
          log(connId, 'info', `发送 ${buf.length} 字节 至 ${host}:${port}`)
          resolve({ ok: true })
        })
      } catch (err) {
        // socket 已关闭等同步异常：转为错误返回值
        const msg = (err as Error).message
        log(connId, 'error', `发送失败: ${msg}`)
        resolve({ ok: false, error: msg })
      }
    })
  }

  dispose(): void {
    for (const socket of this.sockets.values()) {
      try {
        socket.close()
      } catch {
        /* ignore */
      }
    }
    this.sockets.clear()
    this.infos.clear()
  }
}