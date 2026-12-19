import { contextBridge, ipcRenderer } from 'electron'
import { IpcChannel, TcpApi } from '../main/core/types'

function subscribe<T>(channel: string): (cb: (payload: T) => void) => () => void {
  return (cb) => {
    const listener = (_e: unknown, payload: T): void => cb(payload)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }
}

const api: TcpApi = {
  serverStart: (port, host) => ipcRenderer.invoke(IpcChannel.serverStart, port, host),
  serverStop: () => ipcRenderer.invoke(IpcChannel.serverStop),
  serverStatus: () => ipcRenderer.invoke(IpcChannel.serverStatus),
  clientConnect: (host, port) => ipcRenderer.invoke(IpcChannel.clientConnect, host, port),
  clientDisconnect: (id) => ipcRenderer.invoke(IpcChannel.clientDisconnect, id),
  clientStatus: () => ipcRenderer.invoke(IpcChannel.clientStatus),
  send: (connId, payload, target) => ipcRenderer.invoke(IpcChannel.send, connId, payload, target),
  dispose: () => ipcRenderer.invoke(IpcChannel.dispose),
  getState: () => ipcRenderer.invoke(IpcChannel.getState),
  udpOpen: (options) => ipcRenderer.invoke(IpcChannel.udpOpen, options),
  udpClose: (id) => ipcRenderer.invoke(IpcChannel.udpClose, id),

  onDataReceived: subscribe(IpcChannel.dataReceived),
  onDataSent: subscribe(IpcChannel.dataSent),
  onConnectionOpened: subscribe(IpcChannel.connectionOpened),
  onConnectionClosed: subscribe(IpcChannel.connectionClosed),
  onServerListening: subscribe(IpcChannel.serverListening),
  onServerClosed: subscribe(IpcChannel.serverClosed),
  onClientConnected: subscribe(IpcChannel.clientConnected),
  onClientError: subscribe(IpcChannel.clientError),
  onServerError: subscribe(IpcChannel.serverError),
  onUdpError: subscribe(IpcChannel.udpError),
  onLog: subscribe(IpcChannel.log),
  onStateUpdated: subscribe(IpcChannel.stateUpdated)
}

contextBridge.exposeInMainWorld('tcpApi', api)