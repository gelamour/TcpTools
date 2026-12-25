import { app, shell, BrowserWindow } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { registerIpcHandlers } from './ipc'
import { NetworkManager } from './core/NetworkManager'
import { UdpManager } from './core/UdpManager'
import { SerialManager } from './core/SerialManager'
import { ConfigStore } from './store/ConfigStore'
import { setWindowProvider, push } from './core/bridge'
import { mergeNetworkState } from './core/state'
import { IpcChannel, NetworkState } from './core/types'

let mainWindow: BrowserWindow | null = null
export const configStore = new ConfigStore()
const networkManager = new NetworkManager()
const udpManager = new UdpManager()
const serialManager = new SerialManager()

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}
export function getNetworkManager(): NetworkManager {
  return networkManager
}
export function getUdpManager(): UdpManager {
  return udpManager
}
export function getSerialManager(): SerialManager {
  return serialManager
}

/** 合并 TCP（含 Server 状态）与 UDP 会话的统一运行时快照 */
export function getAppState(): NetworkState {
  const tcp = networkManager.getState()
  return mergeNetworkState(tcp.server, tcp.connections, udpManager.getConnections())
}

/** 向渲染进程广播合并后的状态（任一方变化都走这里，避免互相覆盖） */
export function broadcastState(): void {
  push(IpcChannel.stateUpdated, getAppState())
}

setWindowProvider(getMainWindow)
networkManager.setStateBroadcaster(broadcastState)
udpManager.setStateBroadcaster(broadcastState)

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    title: '数据调试工具',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.tcpdebugtools.app')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerIpcHandlers()

  createWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  networkManager.dispose()
  udpManager.dispose()
  serialManager.dispose()
})