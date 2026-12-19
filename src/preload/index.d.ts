import type { TcpApi } from '../main/core/types'

declare global {
  interface Window {
    tcpApi: TcpApi
  }
}

export {}