<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '../stores/sessionStore'
import { usePrefsStore } from '../stores/prefsStore'
import type { DataEvent } from '../../../main/core/types'

const session = useSessionStore()
const prefs = usePrefsStore()

const sending = ref(false)

/** 接收/发送历史的显示格式 */
const viewMode = ref<'hex' | 'ascii' | 'utf8'>('hex')

const targetConn = computed(() => session.findConnection(session.selectedConnId))
const isUdp = computed(() => targetConn.value?.kind === 'udp')

// —— UDP：每个会话的发送目标（存于 sessionStore，切换标签页/会话不丢） ——
const udpTargetHost = computed({
  get: () => session.udpTargetByConn[session.selectedConnId]?.host ?? '',
  set: (v: string) => {
    const id = session.selectedConnId
    if (id) session.setUdpTarget(id, v, session.udpTargetByConn[id]?.port ?? 0)
  }
})
const udpTargetPort = computed({
  get: () => session.udpTargetByConn[session.selectedConnId]?.port ?? 0,
  set: (v: number | string) => {
    const id = session.selectedConnId
    if (id) session.setUdpTarget(id, session.udpTargetByConn[id]?.host ?? '', Number(v) || 0)
  }
})

// 选中 UDP 会话且尚未填过目标时，用会话默认目标初始化
watch(
  () => session.selectedConnId,
  (id) => {
    const conn = session.findConnection(id)
    if (conn?.kind === 'udp' && !session.udpTargetByConn[id]) {
      session.setUdpTarget(id, conn.host ?? '', conn.port ?? 0)
    }
  },
  { immediate: true }
)

const lastPeer = computed(() =>
  session.selectedConnId ? session.lastPeerByConn[session.selectedConnId] : undefined
)

function useLastPeer(): void {
  if (lastPeer.value && session.selectedConnId) {
    session.setUdpTarget(session.selectedConnId, lastPeer.value.addr, lastPeer.value.port)
  }
}

// 目标为空时，新来源到达自动填入
watch(lastPeer, (peer) => {
  const id = session.selectedConnId
  if (!peer || !id) return
  const t = session.udpTargetByConn[id]
  if (!t || (!t.host && !t.port)) {
    session.setUdpTarget(id, peer.addr, peer.port)
  }
})

async function doSend(): Promise<void> {
  if (!session.selectedConnId) {
    ElMessage.warning('请先在连接列表中选择一个目标连接')
    return
  }
  const payload =
    prefs.sendMode === 'hex'
      ? { mode: 'hex' as const, hex: prefs.sendHex }
      : { mode: 'text' as const, text: prefs.sendText, encoding: prefs.encoding }

  let target: { host: string; port: number } | undefined
  if (targetConn.value?.kind === 'udp') {
    const host = udpTargetHost.value.trim()
    const port = Number(udpTargetPort.value)
    if (!host) {
      ElMessage.warning('请填写目标地址')
      return
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      ElMessage.warning('目标端口应为 1-65535 的整数')
      return
    }
    target = { host, port }
  }

  sending.value = true
  try {
    const res = await window.tcpApi.send(session.selectedConnId, payload, target)
    if (!res.ok) ElMessage.error(`发送失败: ${res.error}`)
  } finally {
    sending.value = false
  }
}

/** 将字节数组渲染为 hex 字符串 */
function toHex(data: number[]): string {
  let out = ''
  for (const b of data) {
    out += b.toString(16).padStart(2, '0').toUpperCase() + ' '
  }
  return out.trimEnd()
}

/** 将字节数组渲染为 ASCII/可显示字符，不可打印用 . */
function toAscii(data: number[]): string {
  let out = ''
  for (const b of data) {
    out += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'
  }
  return out
}

/** 将字节数组按 UTF-8 解码为文本（非法字节显示为 .） */
function toUtf8(data: number[]): string {
  const decoder = new TextDecoder('utf-8', { fatal: false })
  return decoder.decode(Uint8Array.from(data)).replace(/[^\x20-\x7E一-龥　-〿＀-￯]/g, '.')
}

/** 按当前显示格式渲染一条数据 */
function formatData(data: number[]): string {
  if (viewMode.value === 'ascii') return toAscii(data)
  if (viewMode.value === 'utf8') return toUtf8(data)
  return toHex(data)
}

const receivedEvents = computed<DataEvent[]>(() => {
  const list = session.selectedConnId ? session.receivedByConn[session.selectedConnId] ?? [] : []
  return list.length ? list.slice().reverse() : list
})
const sentEvents = computed<DataEvent[]>(() => {
  const list = session.selectedConnId ? session.sentByConn[session.selectedConnId] ?? [] : []
  return list.length ? list.slice().reverse() : list
})

function fmtTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`
}

// —— 最新消息在顶部，因此新数据到达时把滚动条固定到顶部 ——
const recvScroller = ref<HTMLDivElement | null>(null)
const sentScroller = ref<HTMLDivElement | null>(null)

watch(
  receivedEvents,
  async () => {
    await nextTick()
    if (recvScroller.value) recvScroller.value.scrollTop = 0
  }
)
watch(
  sentEvents,
  async () => {
    await nextTick()
    if (sentScroller.value) sentScroller.value.scrollTop = 0
  }
)
</script>

<template>
  <el-card shadow="never" class="data-card">
    <template #header>
      <div class="card-head">
        <span>数据收发</span>
        <el-tag v-if="targetConn && isUdp" type="success" size="small">
          UDP {{ targetConn.localAddr }}:{{ targetConn.localPort }}
        </el-tag>
        <el-tag v-else-if="targetConn" type="success" size="small">
          目标: {{ targetConn.remoteAddr }}:{{ targetConn.remotePort }}
        </el-tag>
        <el-tag v-else type="info" size="small">未选择连接</el-tag>

        <div class="head-spacer" />

        <el-select v-model="viewMode" size="small" style="width: 110px" title="消息显示格式">
          <el-option label="Hex 显示" value="hex" />
          <el-option label="ASCII 显示" value="ascii" />
          <el-option label="UTF-8 显示" value="utf8" />
        </el-select>
      </div>
    </template>

    <!-- 发送栏 -->
    <div class="sendbar">
      <el-select v-model="prefs.sendMode" size="small" style="width: 96px">
        <el-option label="Hex" value="hex" />
        <el-option label="Text" value="text" />
      </el-select>

      <el-input
        v-if="prefs.sendMode === 'hex'"
        v-model="prefs.sendHex"
        placeholder="如 01 03 00 00 00 01"
        size="small"
        spellcheck="false"
        @keyup.enter="doSend"
      />
      <el-input
        v-else
        v-model="prefs.sendText"
        placeholder="输入文本报文"
        size="small"
        @keyup.enter="doSend"
      />

      <el-select v-if="prefs.sendMode === 'text'" v-model="prefs.encoding" size="small" style="width: 100px">
        <el-option label="UTF-8" value="utf8" />
        <el-option label="ASCII" value="ascii" />
      </el-select>

      <template v-if="isUdp">
        <el-input
          v-model="udpTargetHost"
          class="udp-target"
          placeholder="目标地址"
          size="small"
          style="width: 130px"
          spellcheck="false"
        />
        <el-input
          v-model.number="udpTargetPort"
          class="udp-target"
          placeholder="端口"
          size="small"
          style="width: 90px"
        />
        <el-button v-if="lastPeer" link type="primary" size="small" @click="useLastPeer">
          用最近来源 {{ lastPeer.addr }}:{{ lastPeer.port }}
        </el-button>
      </template>

      <el-button type="primary" size="small" :loading="sending" @click="doSend">发送</el-button>
    </div>

    <el-divider style="margin: 10px 0" />

    <!-- 接收/发送历史 -->
    <div class="views">
      <div class="view">
        <div class="view-title">接收 ({{ receivedEvents.length }})</div>
        <div ref="recvScroller" class="view-body">
          <div v-for="(ev, i) in receivedEvents" :key="i" class="ev">
            <div class="ev-time">{{ fmtTime(ev.timestamp) }} <template v-if="ev.peerAddr">来自 {{ ev.peerAddr }}:{{ ev.peerPort }}</template> [in]</div>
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
            <div class="ev-time">{{ fmtTime(ev.timestamp) }} <template v-if="ev.peerAddr">发往 {{ ev.peerAddr }}:{{ ev.peerPort }}</template> [out]</div>
            <div class="ev-mono">
              <span class="ev-data">{{ formatData(ev.data) }}</span>
            </div>
          </div>
          <div v-if="sentEvents.length === 0" class="empty">暂无发送数据</div>
        </div>
      </div>
    </div>
  </el-card>
</template>

<style scoped>
.data-card {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
/* el-card 内部 body 需要参与 flex 布局，否则内容会把卡片撑高、带动页面滚动 */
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
  gap: 8px;
}
.head-spacer {
  flex: 1;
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
.sendbar .udp-target {
  flex: 0 0 auto;
  min-width: 0;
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
  color: var(--el-text-color-primary);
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