import { ConnectionInfo, NetworkState } from './types'

/** 合并 TCP 与 UDP 的连接列表，生成统一状态快照 */
export function mergeNetworkState(
  server: NetworkState['server'],
  tcpConnections: ConnectionInfo[],
  udpConnections: ConnectionInfo[]
): NetworkState {
  return { server, connections: [...tcpConnections, ...udpConnections] }
}