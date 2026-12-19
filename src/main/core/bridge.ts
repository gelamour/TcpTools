import { IpcChannel, LogEntry } from './types'

/** 主进程向渲染进程推送事件的最小窗口接口（便于测试注入） */
export interface BridgeWindow {
  isDestroyed(): boolean
  webContents: { send(channel: string, payload: unknown): void }
}

let windowProvider: () => BridgeWindow | null = () => null
let logSeq = 0

/** 由 index.ts 在启动时注入 getMainWindow */
export function setWindowProvider(provider: () => BridgeWindow | null): void {
  windowProvider = provider
}

export function push(channel: string, payload: unknown): void {
  const win = windowProvider()
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

export function log(connId: string, level: LogEntry['level'], message: string): void {
  const entry: LogEntry = { id: ++logSeq, connId, ts: Date.now(), level, message }
  push(IpcChannel.log, entry)
}