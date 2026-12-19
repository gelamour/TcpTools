import { beforeEach, describe, it, expect } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '../src/renderer/src/stores/sessionStore'

beforeEach(() => setActivePinia(createPinia()))

describe('sessionStore udp state', () => {
  it('收到带 peerAddr 的入站事件时按 connId 记录最近来源', () => {
    const s = useSessionStore()
    s.pushData(s.receivedByConn, {
      connId: 'udp-1',
      direction: 'in',
      timestamp: 1,
      data: [1],
      peerAddr: '10.0.0.2',
      peerPort: 5000
    })
    expect(s.lastPeerByConn['udp-1']).toEqual({ addr: '10.0.0.2', port: 5000 })
    expect(s.receivedByConn['udp-1']).toHaveLength(1)
  })

  it('出站事件不覆盖最近来源；无 peerAddr 的事件不记录', () => {
    const s = useSessionStore()
    s.pushData(s.sentByConn, {
      connId: 'udp-1',
      direction: 'out',
      timestamp: 1,
      data: [1],
      peerAddr: '10.0.0.9',
      peerPort: 6000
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