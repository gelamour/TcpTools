import { defineStore } from 'pinia'
import { ref } from 'vue'
import type {
  Encoding,
  SerialDataEvent,
  SerialParity,
  SerialPortInfo,
  SerialState
} from '../../../main/core/types'

/**
 * 串口调试状态中枢：维护可用端口列表、打开状态、串口参数、发送表单与收发记录。
 */
export const useSerialStore = defineStore('serial', () => {
  const ports = ref<SerialPortInfo[]>([])
  const state = ref<SerialState>({ opened: false })

  // 串口参数表单
  const path = ref('')
  const baudRate = ref(115200)
  const dataBits = ref<5 | 6 | 7 | 8>(8)
  const stopBits = ref<1 | 1.5 | 2>(1)
  const parity = ref<SerialParity>('none')

  // 收发表单与显示设置
  const sendMode = ref<'hex' | 'text'>('hex')
  const sendHex = ref('01 03 00 00 00 01')
  const sendText = ref('AT')
  const appendCrlf = ref(false)
  const encoding = ref<Encoding>('utf8')
  const viewMode = ref<'hex' | 'ascii' | 'utf8'>('hex')

  const received = ref<SerialDataEvent[]>([])
  const sent = ref<SerialDataEvent[]>([])

  const MAX_RECORDS = 2000

  function setPorts(list: SerialPortInfo[]): void {
    ports.value = list
    if (!state.value.opened && !path.value && list.length > 0) {
      path.value = list[0].path
    }
  }

  function applyState(s: SerialState): void {
    state.value = s
    if (s.opened && s.options) {
      path.value = s.options.path
      baudRate.value = s.options.baudRate
      dataBits.value = s.options.dataBits
      stopBits.value = s.options.stopBits
      parity.value = s.options.parity
    }
  }

  function pushReceived(ev: SerialDataEvent): void {
    received.value.push(ev)
    if (received.value.length > MAX_RECORDS) {
      received.value.splice(0, received.value.length - MAX_RECORDS)
    }
  }

  function pushSent(ev: SerialDataEvent): void {
    sent.value.push(ev)
    if (sent.value.length > MAX_RECORDS) {
      sent.value.splice(0, sent.value.length - MAX_RECORDS)
    }
  }

  function clearData(): void {
    received.value = []
    sent.value = []
  }

  return {
    ports,
    state,
    path,
    baudRate,
    dataBits,
    stopBits,
    parity,
    sendMode,
    sendHex,
    sendText,
    appendCrlf,
    encoding,
    viewMode,
    received,
    sent,
    setPorts,
    applyState,
    pushReceived,
    pushSent,
    clearData
  }
})
