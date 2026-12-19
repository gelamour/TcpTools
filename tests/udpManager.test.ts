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
  extraSockets.splice(0).forEach((s) => {
    try {
      s.close()
    } catch {
      /* ignore */
    }
  })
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
    expect(conns[0].localPort).toBeGreaterThan(0)
    expect(events.some((e) => e.channel === IpcChannel.connectionOpened && e.payload.id === res.id)).toBe(true)
    expect(events.some((e) => e.channel === IpcChannel.log && String(e.payload.message).includes('UDP 已绑定'))).toBe(true)
  })

  it('open 保存默认目标并标记 broadcast', async () => {
    createCapture()
    const m = newManager()
    const res = await m.open({
      localPort: 0,
      localHost: '127.0.0.1',
      targetHost: '127.0.0.1',
      targetPort: 9999,
      broadcast: true
    })
    expect(res.ok).toBe(true)
    expect(m.getConnections()[0]).toMatchObject({
      remoteAddr: '127.0.0.1',
      remotePort: 9999,
      host: '127.0.0.1',
      port: 9999,
      broadcast: true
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
    expect(ev).toMatchObject({
      connId: res.id,
      direction: 'in',
      data: [104, 105],
      peerAddr: '127.0.0.1',
      peerPort: extPort
    })
    expect(typeof ev.timestamp).toBe('number')
    await waitFor(() =>
      events.some(
        (e) => e.channel === IpcChannel.log && String(e.payload.message).includes(`收到 2 字节 来自 127.0.0.1:${extPort}`)
      )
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

  it('close 后立即 send / 再次 close（不等 close 事件）返回明确错误而不抛异常', async () => {
    createCapture()
    const m = newManager()
    const res = await m.open({ localPort: 0, localHost: '127.0.0.1' })
    expect(await m.close(res.id!)).toEqual({ ok: true })
    // 不等待 close 事件
    expect(await m.send(res.id!, { mode: 'text', text: 'x' }, { host: '127.0.0.1', port: 9000 })).toEqual({
      ok: false,
      error: '会话不存在或已关闭'
    })
    expect(await m.close(res.id!)).toEqual({ ok: false, error: '会话不存在' })
    await waitFor(() => m.getConnections().length === 0)
  })
})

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
    expect(ev).toMatchObject({
      connId: res.id,
      direction: 'out',
      data: [112, 105, 110, 103],
      peerAddr: '127.0.0.1',
      peerPort: receiverPort
    })
    expect(
      events.some((e) => e.channel === IpcChannel.log && String(e.payload.message).includes(`发送 4 字节 至 127.0.0.1:${receiverPort}`))
    ).toBe(true)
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
    const res = await m.open({
      localPort: 0,
      localHost: '127.0.0.1',
      targetHost: '127.0.0.1',
      targetPort: receiverA.address().port
    })
    expect(
      await m.send(res.id!, { mode: 'text', text: 'toB' }, { host: '127.0.0.1', port: receiverB.address().port })
    ).toEqual({ ok: true })
    expect((await gotB).msg.toString()).toBe('toB')
  })

  it('无目标/无效目标/无效负载/已关闭会话返回对应错误', async () => {
    createCapture()
    const m = newManager()
    const res = await m.open({ localPort: 0, localHost: '127.0.0.1' })
    expect(await m.send('udp-nope', { mode: 'text', text: 'x' })).toEqual({ ok: false, error: '会话不存在或已关闭' })
    expect(await m.send(res.id!, { mode: 'text', text: 'x' })).toEqual({ ok: false, error: '未指定目标地址' })
    expect(await m.send(res.id!, { mode: 'text', text: 'x' }, { host: '127.0.0.1', port: 0 })).toEqual({
      ok: false,
      error: '目标端口无效'
    })
    expect(await m.send(res.id!, { mode: 'text', text: 'x' }, { host: '127.0.0.1', port: 70000 })).toEqual({
      ok: false,
      error: '目标端口无效'
    })
    expect(await m.send(res.id!, { mode: 'hex', hex: 'zz' }, { host: '127.0.0.1', port: 9000 })).toEqual({
      ok: false,
      error: '十六进制含非法字符'
    })
    await m.close(res.id!)
    await waitFor(() => m.getConnections().length === 0)
    expect(await m.send(res.id!, { mode: 'text', text: 'x' }, { host: '127.0.0.1', port: 9000 })).toEqual({
      ok: false,
      error: '会话不存在或已关闭'
    })
  })
})