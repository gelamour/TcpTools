<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useSerialStore } from '../stores/serialStore'
import type { SerialDataEvent, SerialParity } from '../../../main/core/types'

const serial = useSerialStore()

const refreshing = ref(false)
const opening = ref(false)
const sending = ref(false)

const BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600]
const DATA_BITS: Array<5 | 6 | 7 | 8> = [8, 7, 6, 5]
const STOP_BITS: Array<1 | 1.5 | 2> = [1, 1.5, 2]
const PARITIES: Array<{ label: string; value: SerialParity }> = [
  { label: 'None', value: 'none' },
  { label: 'Even', value: 'even' },
  { label: 'Odd', value: 'odd' },
  { label: 'Mark', value: 'mark' },
  { label: 'Space', value: 'space' }
]

const baudRateModel = computed({
  get: () => serial.baudRate,
  set: (v: number | string) => {
    const n = Number(v)
    if (!Number.isNaN(n)) serial.baudRate = n
  }
})

async function refreshPorts(): Promise<void> {
  refreshing.value = true
  try {
    const list = await window.tcpApi.serialList()
    serial.setPorts(list)
  } finally {
    refreshing.value = false
  }
}

onMounted(() => {
  if (serial.ports.length === 0) {
    void refreshPorts()
  }
})

async function openPort(): Promise<void> {
  if (!serial.path.trim()) {
    ElMessage.warning('请选择或输入串口名称')
    return
  }
  const baud = Number(serial.baudRate)
  if (!Number.isInteger(baud) || baud <= 0) {
    ElMessage.warning('波特率应为正整数')
    return
  }
  opening.value = true
  try {
    const res = await window.tcpApi.serialOpen({
      path: serial.path.trim(),
      baudRate: baud,
      dataBits: serial.dataBits,
      stopBits: serial.stopBits,
      parity: serial.parity
    })
    if (!res.ok) ElMessage.error(`打开串口失败: ${res.error}`)
  } finally {
    opening.value = false
  }
}

async function closePort(): Promise<void> {
  const res = await window.tcpApi.serialClose()
  if (!res.ok) ElMessage.warning(res.error ?? '关闭失败')
}

async function doSend(): Promise<void> {
  if (!serial.state.opened) {
    ElMessage.warning('请先打开串口')
    return
  }
  const payload =
    serial.sendMode === 'hex'
      ? { mode: 'hex' as const, hex: serial.sendHex }
      : {
          mode: 'text' as const,
          text: serial.appendCrlf ? `${serial.sendText}\r\n` : serial.sendText,
          encoding: serial.encoding
        }

  sending.value = true
  try {
    const res = await window.tcpApi.serialSend(payload)
    if (!res.ok) ElMessage.error(`发送失败: ${res.error}`)
  } finally {
    sending.value = false
  }
}

function toHex(data: number[]): string {
  let out = ''
  for (const b of data) {
    out += b.toString(16).padStart(2, '0').toUpperCase() + ' '
  }
  return out.trimEnd()
}

function toAscii(data: number[]): string {
  let out = ''
  for (const b of data) {
    out += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'
  }
  return out
}

function toUtf8(data: number[]): string {
  const decoder = new TextDecoder('utf-8', { fatal: false })
  return decoder.decode(Uint8Array.from(data)).replace(/[^\x20-\x7E一-龥　-〿＀-￯]/g, '.')
}

function formatData(data: number[]): string {
  if (serial.viewMode === 'ascii') return toAscii(data)
  if (serial.viewMode === 'utf8') return toUtf8(data)
  return toHex(data)
}

function fmtTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`
}

const receivedEvents = computed<SerialDataEvent[]>(() =>
  serial.received.length ? serial.received.slice().reverse() : serial.received
)
const sentEvents = computed<SerialDataEvent[]>(() =>
  serial.sent.length ? serial.sent.slice().reverse() : serial.sent
)

const recvScroller = ref<HTMLDivElement | null>(null)
const sentScroller = ref<HTMLDivElement | null>(null)

watch(receivedEvents, async () => {
  await nextTick()
  if (recvScroller.value) recvScroller.value.scrollTop = 0
})
watch(sentEvents, async () => {
  await nextTick()
  if (sentScroller.value) sentScroller.value.scrollTop = 0
})
</script>

<template>
  <div class="serial-layout">
    <!-- 左侧串口配置 -->
    <aside class="serial-left">
      <el-card shadow="never" class="config-card">
        <template #header>
          <div class="card-head">
            <span>串口配置</span>
            <el-tag :type="serial.state.opened ? 'success' : 'info'" size="small">
              {{ serial.state.opened ? '已打开' : '未打开' }}
            </el-tag>
          </div>
        </template>

        <div class="field">
          <label class="field-label">串口号</label>
          <div class="port-row">
            <el-select
              v-model="serial.path"
              filterable
              allow-create
              default-first-option
              size="small"
              placeholder="选择或输入 COM 口"
              :disabled="serial.state.opened"
            >
              <el-option
                v-for="p in serial.ports"
                :key="p.path"
                :label="p.friendlyName ? `${p.path} - ${p.friendlyName}` : p.path"
                :value="p.path"
              />
            </el-select>
            <el-button
              size="small"
              :loading="refreshing"
              :disabled="serial.state.opened"
              @click="refreshPorts"
            >
              刷新
            </el-button>
          </div>
        </div>

        <div class="field">
          <label class="field-label">波特率</label>
          <el-select
            v-model="baudRateModel"
            filterable
            allow-create
            default-first-option
            size="small"
            style="width: 100%"
            :disabled="serial.state.opened"
          >
            <el-option v-for="b in BAUD_RATES" :key="b" :label="String(b)" :value="b" />
          </el-select>
        </div>

        <div class="field">
          <label class="field-label">数据位</label>
          <el-select
            v-model="serial.dataBits"
            size="small"
            style="width: 100%"
            :disabled="serial.state.opened"
          >
            <el-option v-for="d in DATA_BITS" :key="d" :label="String(d)" :value="d" />
          </el-select>
        </div>

        <div class="field">
          <label class="field-label">停止位</label>
          <el-select
            v-model="serial.stopBits"
            size="small"
            style="width: 100%"
            :disabled="serial.state.opened"
          >
            <el-option v-for="s in STOP_BITS" :key="s" :label="String(s)" :value="s" />
          </el-select>
        </div>

        <div class="field">
          <label class="field-label">校验位</label>
          <el-select
            v-model="serial.parity"
            size="small"
            style="width: 100%"
            :disabled="serial.state.opened"
          >
            <el-option v-for="p in PARITIES" :key="p.value" :label="p.label" :value="p.value" />
          </el-select>
        </div>

        <div class="actions">
          <el-button
            v-if="!serial.state.opened"
            type="primary"
            size="small"
            style="flex: 1"
            :loading="opening"
            @click="openPort"
          >
            打开串口
          </el-button>
          <el-button v-else type="danger" size="small" style="flex: 1" @click="closePort">
            关闭串口
          </el-button>
          <el-button size="small" @click="serial.clearData">清空</el-button>
        </div>
      </el-card>
    </aside>

    <!-- 右侧数据收发 -->
    <section class="serial-right">
      <el-card shadow="never" class="data-card">
        <template #header>
          <div class="card-head">
            <span>串口收发</span>
            <el-tag v-if="serial.state.opened && serial.state.options" type="success" size="small">
              {{ serial.state.path }} ({{ serial.state.options.baudRate }},
              {{ serial.state.options.dataBits }}{{ serial.state.options.parity[0].toUpperCase()
              }}{{ serial.state.options.stopBits }})
            </el-tag>
            <el-tag v-else type="info" size="small">未打开串口</el-tag>

            <div class="head-spacer" />

            <el-select v-model="serial.viewMode" size="small" style="width: 110px" title="消息显示格式">
              <el-option label="Hex 显示" value="hex" />
              <el-option label="ASCII 显示" value="ascii" />
              <el-option label="UTF-8 显示" value="utf8" />
            </el-select>
          </div>
        </template>

        <!-- 发送栏 -->
        <div class="sendbar">
          <el-select v-model="serial.sendMode" size="small" style="width: 96px">
            <el-option label="Hex" value="hex" />
            <el-option label="Text" value="text" />
          </el-select>

          <el-input
            v-if="serial.sendMode === 'hex'"
            v-model="serial.sendHex"
            placeholder="如 01 03 00 00 00 01"
            size="small"
            spellcheck="false"
            @keyup.enter="doSend"
          />
          <el-input
            v-else
            v-model="serial.sendText"
            placeholder="输入文本报文"
            size="small"
            @keyup.enter="doSend"
          />

          <el-select
            v-if="serial.sendMode === 'text'"
            v-model="serial.encoding"
            size="small"
            style="width: 100px"
          >
            <el-option label="UTF-8" value="utf8" />
            <el-option label="ASCII" value="ascii" />
          </el-select>

          <el-checkbox v-if="serial.sendMode === 'text'" v-model="serial.appendCrlf" size="small">
            +CRLF
          </el-checkbox>

          <el-button type="primary" size="small" :loading="sending" @click="doSend">发送</el-button>
        </div>

        <el-divider style="margin: 10px 0" />

        <!-- 接收/发送历史 -->
        <div class="views">
          <div class="view">
            <div class="view-title">接收 ({{ receivedEvents.length }})</div>
            <div ref="recvScroller" class="view-body">
              <div v-for="(ev, i) in receivedEvents" :key="i" class="ev">
                <div class="ev-time">{{ fmtTime(ev.timestamp) }} {{ ev.path }} [in]</div>
                <div class="ev-mono">
                  <span class="ev-data">{{ formatData(ev.data) }}</span>
                </div>
              </div>
              <div v-if="receivedEvents.length === 0" class="empty">暂无接收数据</div>
            </div>
          </div>

          <div class="view">
            <div class="view-title">发送 ({{ sentEvents.length }})</div>
            <div ref="sentScroller" class="view-body">
              <div v-for="(ev, i) in sentEvents" :key="i" class="ev">
                <div class="ev-time">{{ fmtTime(ev.timestamp) }} {{ ev.path }} [out]</div>
                <div class="ev-mono">
                  <span class="ev-data">{{ formatData(ev.data) }}</span>
                </div>
              </div>
              <div v-if="sentEvents.length === 0" class="empty">暂无发送数据</div>
            </div>
          </div>
        </div>
      </el-card>
    </section>
  </div>
</template>

<style scoped>
.serial-layout {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.serial-left {
  width: 280px;
  min-width: 250px;
  padding: 8px;
  border-right: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color);
  overflow-y: auto;
}
.config-card :deep(.el-card__header) {
  padding: 8px 12px;
}
.config-card :deep(.el-card__body) {
  padding: 12px;
}
.serial-right {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  padding: 8px;
}
.data-card {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.data-card :deep(.el-card__body) {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.head-spacer {
  flex: 1;
}
.field {
  margin-bottom: 10px;
}
.field-label {
  display: block;
  margin-bottom: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.port-row {
  display: flex;
  gap: 6px;
}
.port-row .el-select {
  flex: 1;
  min-width: 0;
}
.actions {
  display: flex;
  gap: 8px;
  margin-top: 14px;
}
.sendbar {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.sendbar .el-input {
  flex: 1;
  min-width: 180px;
}
.views {
  display: flex;
  gap: 12px;
  flex: 1;
  min-height: 0;
}
.view {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  overflow: hidden;
}
.view-title {
  padding: 6px 10px;
  background: var(--el-fill-color-light);
  font-size: 13px;
  font-weight: 600;
  border-bottom: 1px solid var(--el-border-color-light);
}
.view-body {
  flex: 1;
  overflow-y: auto;
  padding: 4px;
  min-height: 0;
}
.ev {
  border-bottom: 1px dashed var(--el-border-color-lighter);
  padding: 4px 6px;
}
.ev-time {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}
.ev-mono {
  display: flex;
  gap: 12px;
  font-family: 'Consolas', 'Menlo', monospace;
  font-size: 12px;
}
.ev-data {
  color: var(--el-color-primary);
  word-break: break-all;
  white-space: pre-wrap;
}
.empty {
  color: var(--el-text-color-secondary);
  text-align: center;
  padding: 20px 0;
  font-size: 13px;
}
</style>
