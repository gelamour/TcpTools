import { ipcMain } from 'electron'
import {
  DataPayload,
  IpcChannel,
  NetworkState,
  SerialOpenOptions,
  UdpOpenOptions,
  UdpSendTarget
} from './core/types'
import { getAppState, getNetworkManager, getSerialManager, getUdpManager } from './index'
import { configStore } from './index'

export function registerIpcHandlers(): void {
  const mgr = getNetworkManager()
  const udpMgr = getUdpManager()
  const serialMgr = getSerialManager()

  ipcMain.handle(IpcChannel.serverStart, async (_e, port: number, host?: string) => {
    const res = await mgr.serverStart(port, host ?? '0.0.0.0')
    if (res.ok) configStore.setRecentServer(port, host ?? '0.0.0.0')
    return res
  })

  ipcMain.handle(IpcChannel.serverStop, async () => {
    return mgr.serverStop()
  })

  ipcMain.handle(IpcChannel.serverStatus, () => {
    const s = mgr.getState().server
    return { running: s.running, port: s.port, host: s.host }
  })

  ipcMain.handle(IpcChannel.clientConnect, async (_e, host: string, port: number) => {
    const res = await mgr.clientConnect(host, port)
    if (res.ok) configStore.setRecentClient(host, port)
    return res
  })

  ipcMain.handle(IpcChannel.clientDisconnect, async (_e, id: string) => {
    return mgr.clientDisconnect(id)
  })

  ipcMain.handle(IpcChannel.clientStatus, async () => {
    return mgr
      .getState()
      .connections.filter((c) => c.kind === 'client')
  })

  ipcMain.handle(
    IpcChannel.send,
    async (_e, connId: string, payload: DataPayload, target?: UdpSendTarget) => {
      if (connId.startsWith('udp-')) return udpMgr.send(connId, payload, target)
      return mgr.send(connId, payload)
    }
  )

  ipcMain.handle(IpcChannel.dispose, async () => {
    mgr.dispose()
    return { ok: true }
  })

  ipcMain.handle(IpcChannel.getState, async (): Promise<NetworkState> => {
    return getAppState()
  })

  ipcMain.handle(IpcChannel.udpOpen, async (_e, options: UdpOpenOptions) => {
    return udpMgr.open(options)
  })

  ipcMain.handle(IpcChannel.udpClose, async (_e, id: string) => {
    return udpMgr.close(id)
  })

  ipcMain.handle(IpcChannel.serialList, async () => {
    return serialMgr.list()
  })

  ipcMain.handle(IpcChannel.serialOpen, async (_e, options: SerialOpenOptions) => {
    return serialMgr.open(options)
  })

  ipcMain.handle(IpcChannel.serialClose, async () => {
    return serialMgr.close()
  })

  ipcMain.handle(IpcChannel.serialSend, async (_e, payload: DataPayload) => {
    return serialMgr.send(payload)
  })

  ipcMain.handle(IpcChannel.serialGetState, async () => {
    return serialMgr.getState()
  })
}