import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { Encoding } from '../../../main/core/types'

/**
 * UI 偏好与表单状态。重启后由主进程配置恢复。此处先保持内存态。
 */
export const usePrefsStore = defineStore('prefs', () => {
  const serverPort = ref(12345)
  const serverHost = ref('0.0.0.0')

  const clientHost = ref('127.0.0.1')
  const clientPort = ref(12345)

  const sendMode = ref<'hex' | 'text'>('hex')
  const sendHex = ref('01 03 00 00 00 01')
  const sendText = ref('hello')
  const encoding = ref<Encoding>('utf8')

  // UDP 表单（本地端口 0 = 系统随机分配）
  const udpLocalPort = ref(0)
  const udpLocalHost = ref('0.0.0.0')
  const udpTargetHost = ref('')
  const udpTargetPort = ref(0)
  const udpBroadcast = ref(false)

  const logAutoScroll = ref(true)

  return {
    serverPort,
    serverHost,
    clientHost,
    clientPort,
    sendMode,
    sendHex,
    sendText,
    encoding,
    udpLocalPort,
    udpLocalHost,
    udpTargetHost,
    udpTargetPort,
    udpBroadcast,
    logAutoScroll
  }
})