import { SerialPort } from 'serialport'
import {
  IpcChannel,
  SerialDataEvent,
  SerialOpenOptions,
  SerialPortInfo,
  SerialState
} from './types'
import { log, push } from './bridge'
import { encodePayload, PayloadInput } from './payload'

/** 串口实例最小接口（便于测试注入 mock） */
export interface SerialPortLike {
  readonly isOpen: boolean
  on(event: 'data', listener: (buf: Buffer) => void): this
  on(event: 'close', listener: () => void): this
  on(event: 'error', listener: (err: Error) => void): this
  open(callback?: (err: Error | null | undefined) => void): void
  close(callback?: (err: Error | null | undefined) => void): void
  write(data: Buffer, callback?: (err: Error | null | undefined) => void): boolean
}

export interface SerialManagerDeps {
  listPorts: () => Promise<SerialPortInfo[]>
  createPort: (options: SerialOpenOptions) => SerialPortLike
}

const VALID_DATA_BITS = new Set([5, 6, 7, 8])
const VALID_STOP_BITS = new Set([1, 1.5, 2])
const VALID_PARITY = new Set(['none', 'even', 'odd', 'mark', 'space'])

const defaultDeps: SerialManagerDeps = {
  listPorts: async () => {
    const ports = await SerialPort.list()
    return ports.map((p) => ({
      path: p.path,
      manufacturer: p.manufacturer,
      friendlyName: (p as { friendlyName?: string }).friendlyName,
      vendorId: p.vendorId,
      productId: p.productId
    }))
  },
  createPort: (options) =>
    new SerialPort({
      path: options.path,
      baudRate: options.baudRate,
      dataBits: options.dataBits,
      stopBits: options.stopBits,
      parity: options.parity,
      autoOpen: false
    }) as unknown as SerialPortLike
}

/**
 * 串口管理器：单会话管理串口枚举、打开/关闭与收发。
 * 无 electron 依赖（事件经 bridge 推送），可通过构造函数注入 mock 便于单测。
 */
export class SerialManager {
  private readonly deps: SerialManagerDeps
  private port: SerialPortLike | null = null
  private currentOptions: SerialOpenOptions | null = null
  private opened = false

  constructor(deps: SerialManagerDeps = defaultDeps) {
    this.deps = deps
  }

  getState(): SerialState {
    if (!this.opened || !this.currentOptions) return { opened: false }
    return {
      opened: true,
      path: this.currentOptions.path,
      options: { ...this.currentOptions }
    }
  }

  private pushState(): void {
    push(IpcChannel.serialStateUpdated, this.getState())
  }

  private connTag(path?: string): string {
    return path ? `serial-${path}` : 'serial'
  }

  async list(): Promise<SerialPortInfo[]> {
    try {
      return await this.deps.listPorts()
    } catch (err) {
      log(this.connTag(), 'error', `枚举串口失败: ${(err as Error).message}`)
      return []
    }
  }

  open(options: SerialOpenOptions): Promise<{ ok: boolean; error?: string }> {
    if (this.opened || this.port) {
      return Promise.resolve({ ok: false, error: '串口已打开，请先关闭当前串口' })
    }
    const path = (options.path ?? '').trim()
    if (!path) return Promise.resolve({ ok: false, error: '请选择串口' })
    if (!Number.isInteger(options.baudRate) || options.baudRate <= 0) {
      return Promise.resolve({ ok: false, error: '波特率应为正整数' })
    }
    if (!VALID_DATA_BITS.has(options.dataBits)) {
      return Promise.resolve({ ok: false, error: '数据位无效' })
    }
    if (!VALID_STOP_BITS.has(options.stopBits)) {
      return Promise.resolve({ ok: false, error: '停止位无效' })
    }
    if (!VALID_PARITY.has(options.parity)) {
      return Promise.resolve({ ok: false, error: '校验位无效' })
    }

    const normalized: SerialOpenOptions = { ...options, path }
    let port: SerialPortLike
    try {
      port = this.deps.createPort(normalized)
    } catch (err) {
      const msg = (err as Error).message
      log(this.connTag(path), 'error', `创建串口失败: ${msg}`)
      return Promise.resolve({ ok: false, error: msg })
    }

    this.port = port
    this.currentOptions = normalized

    return new Promise((resolve) => {
      let settled = false

      port.on('data', (buf: Buffer) => {
        const event: SerialDataEvent = {
          path,
          direction: 'in',
          timestamp: Date.now(),
          data: Array.from(buf)
        }
        push(IpcChannel.serialDataReceived, event)
        log(this.connTag(path), 'info', `串口收到 ${buf.length} 字节`)
      })

      port.on('error', (err: Error) => {
        log(this.connTag(path), 'error', `串口错误: ${err.message}`)
        if (this.opened) {
          push(IpcChannel.serialError, { error: err.message })
        }
      })

      port.on('close', () => {
        if (this.port !== port) return
        log(this.connTag(path), 'info', `串口已关闭 ${path}`)
        this.port = null
        this.currentOptions = null
        this.opened = false
        this.pushState()
      })

      port.open((err) => {
        if (err) {
          log(this.connTag(path), 'error', `打开串口失败 ${path}: ${err.message}`)
          this.port = null
          this.currentOptions = null
          this.opened = false
          this.pushState()
          if (!settled) {
            settled = true
            resolve({ ok: false, error: err.message })
          }
          return
        }
        this.opened = true
        log(
          this.connTag(path),
          'success',
          `串口已打开 ${path} (${normalized.baudRate}, ${normalized.dataBits}${normalized.parity[0].toUpperCase()}${normalized.stopBits})`
        )
        this.pushState()
        if (!settled) {
          settled = true
          resolve({ ok: true })
        }
      })
    })
  }

  close(): Promise<{ ok: boolean; error?: string }> {
    const port = this.port
    if (!port || !this.opened) {
      return Promise.resolve({ ok: false, error: '串口未打开' })
    }
    const path = this.currentOptions?.path
    return new Promise((resolve) => {
      try {
        port.close((err) => {
          if (err) {
            log(this.connTag(path), 'error', `关闭串口失败: ${err.message}`)
            resolve({ ok: false, error: err.message })
            return
          }
          if (this.port === port) {
            log(this.connTag(path), 'info', `串口已关闭 ${path ?? ''}`.trim())
            this.port = null
            this.currentOptions = null
            this.opened = false
            this.pushState()
          }
          resolve({ ok: true })
        })
      } catch (err) {
        resolve({ ok: false, error: (err as Error).message })
      }
    })
  }

  send(payload: PayloadInput): Promise<{ ok: boolean; error?: string }> {
    const port = this.port
    const path = this.currentOptions?.path
    if (!port || !this.opened || !path) {
      return Promise.resolve({ ok: false, error: '串口未打开' })
    }

    const encoded = encodePayload(payload)
    if (!encoded.ok) return Promise.resolve({ ok: false, error: encoded.error })
    const buf = encoded.buf

    return new Promise((resolve) => {
      try {
        port.write(buf, (err) => {
          if (err) {
            log(this.connTag(path), 'error', `串口发送失败: ${err.message}`)
            resolve({ ok: false, error: err.message })
            return
          }
          const event: SerialDataEvent = {
            path,
            direction: 'out',
            timestamp: Date.now(),
            data: Array.from(buf)
          }
          push(IpcChannel.serialDataSent, event)
          log(this.connTag(path), 'info', `串口发送 ${buf.length} 字节`)
          resolve({ ok: true })
        })
      } catch (err) {
        const msg = (err as Error).message
        log(this.connTag(path), 'error', `串口发送失败: ${msg}`)
        resolve({ ok: false, error: msg })
      }
    })
  }

  dispose(): void {
    const port = this.port
    this.port = null
    this.currentOptions = null
    this.opened = false
    if (!port) return
    try {
      if (port.isOpen) port.close()
    } catch {
      /* ignore */
    }
  }
}
