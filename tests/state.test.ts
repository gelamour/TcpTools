import { describe, it, expect } from 'vitest'
import { mergeNetworkState } from '../src/main/core/state'
import type { ConnectionInfo } from '../src/main/core/types'

const tcp: ConnectionInfo = {
  id: 'cli-1',
  kind: 'client',
  role: 'outgoing',
  localAddr: '127.0.0.1',
  localPort: 1,
  remoteAddr: '127.0.0.1',
  remotePort: 2,
  connectedAt: 1
}
const udp: ConnectionInfo = {
  id: 'udp-1',
  kind: 'udp',
  role: 'bound',
  localAddr: '0.0.0.0',
  localPort: 5000,
  remoteAddr: '',
  remotePort: 0,
  connectedAt: 2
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