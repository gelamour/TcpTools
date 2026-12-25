import { describe, it, expect, afterEach } from 'vitest'
import { EventEmitter } from 'events'
import { SerialManager, SerialPortLike } from '../src/main/core/SerialManager'
import { setWindowProvider } from '../src/main/core/bridge'
import { IpcChannel, SerialOpenOptions, SerialPortInfo } from '../src/main/core/types'

class FakeSerialPort extends EventEmitter implements SerialPortLike {
  isOpen = false
  openError?: Error
  closeError?: Error
  writeError?: Error
  written: Buffer[] = []

  open(cb?: (err: Error | null | undefined) => void): void {
    if (this.openError) {
      cb?.(this.openError)
      return
    }
    this.isOpen = true
    cb?.(null)
  }

  close(cb?: (err: Error | null | undefined) => void): void {
    if (this.closeError) {
      cb?.(this.closeError)
      return
    }
    this.isOpen = false
    cb?.(null)
    this.emit('close')
  }

  write(data: Buffer, cb?: (err: Error | null | undefined) => void): boolean {
    if (this.writeError) {
      cb?.(this.writeError)
      return false
    }
    this.written.push(data)
    cb?.(null)
    return true
  }
}

function createCapture(): Array<{ channel: string; payload: any }> {
  const events: Array<{ channel: string; payload: any }> = []
  setWindowProvider(() => ({
    isDestroyed: () => false,
    webContents: { send: (channel: string, payload: unknown) => events.push({ channel, payload }) }
  }))
  return events
}

const VALID_OPTS: SerialOpenOptions = {
  path: 'COM3',
  baudRate: 115200,
  dataBits: 8,
  stopBits: 1,
  parity: 'none'
}

afterEach(() => {
  setWindowProvider(() => null)
})

describe('SerialManager', () => {
  it('list 返回枚举到的串口列表', async () => {
    createCapture()
    const list: SerialPortInfo[] = [{ path: 'COM3', friendlyName: 'USB-SERIAL CH340' }]
    const m = new SerialManager({
      listPorts: async () => list,
      createPort: () => new FakeSerialPort()
    })
    expect(await m.list()).toEqual(list)
  })

  it('open 校验非法参数且不创建串口实例', async () => {
    createCapture()
    let created = 0
    const m = new SerialManager({
      listPorts: async () => [],
      createPort: () => {
        created += 1
        return new FakeSerialPort()
      }
    })
    expect(await m.open({ ...VALID_OPTS, path: '   ' })).toEqual({ ok: false, error: '请选择串口' })
    expect(await m.open({ ...VALID_OPTS, baudRate: 0 })).toEqual({ ok: false, error: '波特率应为正整数' })
    expect(await m.open({ ...VALID_OPTS, dataBits: 9 as any })).toEqual({ ok: false, error: '数据位无效' })
    expect(await m.open({ ...VALID_OPTS, stopBits: 3 as any })).toEqual({ ok: false, error: '停止位无效' })
    expect(await m.open({ ...VALID_OPTS, parity: 'bad' as any })).toEqual({ ok: false, error: '校验位无效' })
    expect(created).toBe(0)
  })

  it('open / receive / send / close 全流程与事件推送', async () => {
    const events = createCapture()
    const fake = new FakeSerialPort()
    const m = new SerialManager({
      listPorts: async () => [],
      createPort: () => fake
    })

    expect(await m.open(VALID_OPTS)).toEqual({ ok: true })
    expect(m.getState()).toMatchObject({ opened: true, path: 'COM3' })
    expect(events.some((e) => e.channel === IpcChannel.serialStateUpdated && e.payload.opened)).toBe(true)

    // 重复打开被拒绝
    expect(await m.open(VALID_OPTS)).toEqual({ ok: false, error: '串口已打开，请先关闭当前串口' })

    // 发送 hex
    expect(await m.send({ mode: 'hex', hex: '01 03' })).toEqual({ ok: true })
    expect(Array.from(fake.written[0])).toEqual([1, 3])
    expect(
      events.some(
        (e) =>
          e.channel === IpcChannel.serialDataSent &&
          e.payload.path === 'COM3' &&
          JSON.stringify(e.payload.data) === '[1,3]'
      )
    ).toBe(true)

    // 非法 hex 被拦截
    expect(await m.send({ mode: 'hex', hex: 'zz' })).toEqual({ ok: false, error: '十六进制含非法字符' })

    // 接收数据
    fake.emit('data', Buffer.from('OK'))
    expect(
      events.some(
        (e) =>
          e.channel === IpcChannel.serialDataReceived &&
          e.payload.path === 'COM3' &&
          JSON.stringify(e.payload.data) === '[79,75]'
      )
    ).toBe(true)

    // 关闭
    expect(await m.close()).toEqual({ ok: true })
    expect(m.getState()).toEqual({ opened: false })
    expect(await m.close()).toEqual({ ok: false, error: '串口未打开' })
    expect(await m.send({ mode: 'text', text: 'hi' })).toEqual({ ok: false, error: '串口未打开' })
  })

  it('open 失败时清理状态并返回错误', async () => {
    createCapture()
    const fake = new FakeSerialPort()
    fake.openError = new Error('Access denied')
    const m = new SerialManager({
      listPorts: async () => [],
      createPort: () => fake
    })
    expect(await m.open(VALID_OPTS)).toEqual({ ok: false, error: 'Access denied' })
    expect(m.getState()).toEqual({ opened: false })
  })

  it('运行期断开（close 事件）自动复位状态并广播', async () => {
    const events = createCapture()
    const fake = new FakeSerialPort()
    const m = new SerialManager({
      listPorts: async () => [],
      createPort: () => fake
    })
    await m.open(VALID_OPTS)
    fake.isOpen = false
    fake.emit('close')
    expect(m.getState()).toEqual({ opened: false })
    const lastState = events.filter((e) => e.channel === IpcChannel.serialStateUpdated).pop()?.payload
    expect(lastState).toEqual({ opened: false })
  })
})
