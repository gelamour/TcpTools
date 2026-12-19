import { defineStore } from 'pinia'
import {
  ConnectionInfo,
  DataEvent,
  LogEntry,
  NetworkState
} from '../../../main/core/types'
import { ref } from 'vue'

interface ServerState {
  running: boolean
  port?: number
  host?: string
}

/**
 * 网络会话中枢：订阅主进程事件，维护连接、日志、收发数据以及服务端状态。
 * 渲染视图只读该 store 来渲染。
 */
export const useSessionStore = defineStore('session', () => {
  const server = ref<ServerState>({ running: false })
  const connections = ref<ConnectionInfo[]>([])
  /** 当前选中的目标连接，用于发送与查看 */
  const selectedConnId = ref('')
  const logs = ref<LogEntry[]>([])
  const receivedByConn = ref<Record<string, DataEvent[]>>({})
  const sentByConn = ref<Record<string, DataEvent[]>>({})
  /** 每个会话最近一次收到 UDP 报文的来源 */
  const lastPeerByConn = ref<Record<string, { addr: string; port: number }>>({})
  /** 每个 UDP 会话在数据视图中当前填写的发送目标 */
  const udpTargetByConn = ref<Record<string, { host: string; port: number }>>({})

  const MAX_LOGS = 5000
  const MAX_DATA_PER_CONN = 2000

  function pushLog(entry: LogEntry): void {
    logs.value.push(entry)
    if (logs.value.length > MAX_LOGS) {
      logs.value.splice(0, logs.value.length - MAX_LOGS)
    }
  }

  function pushData(map: Record<string, DataEvent[]>, event: DataEvent): void {
    const list = map[event.connId] ?? (map[event.connId] = [])
    list.push(event)
    if (list.length > MAX_DATA_PER_CONN) {
      list.splice(0, list.length - MAX_DATA_PER_CONN)
    }
    if (event.direction === 'in' && event.peerAddr) {
      lastPeerByConn.value[event.connId] = { addr: event.peerAddr, port: event.peerPort ?? 0 }
    }
  }

  function setUdpTarget(connId: string, host: string, port: number): void {
    udpTargetByConn.value[connId] = { host, port }
  }

  function upsertConnection(info: ConnectionInfo): void {
    const idx = connections.value.findIndex((c) => c.id === info.id)
    if (idx >= 0) connections.value[idx] = info
    else connections.value.push(info)
  }

  function removeConnection(id: string): void {
    connections.value = connections.value.filter((c) => c.id !== id)
  }

  /** 初始化 / 重置为给定状态 */
  function applyState(s: NetworkState): void {
    server.value = s.server
    connections.value = s.connections
  }

  function clearLogs(): void {
    logs.value = []
    receivedByConn.value = {}
    sentByConn.value = {}
  }

  /** 便捷访问：当前选中的连接（由组件维护选中的 connId） */
  function findConnection(id: string): ConnectionInfo | undefined {
    return connections.value.find((c) => c.id === id)
  }

  return {
    server,
    connections,
    selectedConnId,
    logs,
    receivedByConn,
    sentByConn,
    lastPeerByConn,
    udpTargetByConn,
    pushLog,
    pushData,
    setUdpTarget,
    upsertConnection,
    removeConnection,
    applyState,
    clearLogs,
    findConnection
  }
})