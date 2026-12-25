<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { useSessionStore } from './stores/sessionStore'
import { useSerialStore } from './stores/serialStore'
import ServerPanel from './components/ServerPanel.vue'
import ClientPanel from './components/ClientPanel.vue'
import UdpPanel from './components/UdpPanel.vue'
import ConnectionList from './components/ConnectionList.vue'
import DataView from './components/DataView.vue'
import LogPanel from './components/LogPanel.vue'
import SerialPanel from './components/SerialPanel.vue'
import ThemeSwitch from './components/ThemeSwitch.vue'

const session = useSessionStore()
const serial = useSerialStore()

const activeTab = ref<'data' | 'log' | 'serial'>('data')
const unsubscribes: Array<() => void> = []

onMounted(async () => {
  // 拉取初始状态
  const [state, serialState] = await Promise.all([
    window.tcpApi.getState(),
    window.tcpApi.serialGetState()
  ])
  session.applyState(state)
  serial.applyState(serialState)

  const api = window.tcpApi
  unsubscribes.push(
    api.onLog(session.pushLog),
    api.onDataReceived((e) => session.pushData(session.receivedByConn, e)),
    api.onDataSent((e) => session.pushData(session.sentByConn, e)),
    api.onConnectionOpened(session.upsertConnection),
    api.onConnectionClosed((info) => {
      session.removeConnection(info.id)
      if (info.kind !== 'udp') {
        session.pushLog({
          id: Date.now(),
          connId: info.id,
          ts: Date.now(),
          level: 'info',
          message: `连接已关闭: ${info.remoteAddr}:${info.remotePort}`
        })
      }
    }),
    api.onStateUpdated(session.applyState),
    api.onServerError((e) =>
      session.pushLog({
        id: Date.now(),
        connId: '',
        ts: Date.now(),
        level: 'error',
        message: `Server 错误: ${e.error}`
      })
    ),
    api.onClientError((e) =>
      session.pushLog({
        id: Date.now(),
        connId: e.connId,
        ts: Date.now(),
        level: 'error',
        message: `连接错误: ${e.error}`
      })
    ),
    // 运行期 UDP 错误：主进程已写日志，这里只做即时提醒
    api.onUdpError((e) => ElMessage.error(`UDP 错误: ${e.error}`)),
    // 串口状态与收发事件
    api.onSerialStateUpdated(serial.applyState),
    api.onSerialDataReceived(serial.pushReceived),
    api.onSerialDataSent(serial.pushSent),
    api.onSerialError((e) => ElMessage.error(`串口错误: ${e.error}`))
  )
})

onUnmounted(() => {
  unsubscribes.forEach((fn) => fn())
})
</script>

<template>
  <div class="layout">
    <header class="header">
      <span class="brand">数据调试工具</span>
      <el-tabs v-model="activeTab" class="tabs">
        <el-tab-pane label="数据" name="data" />
        <el-tab-pane label="日志" name="log" />
        <el-tab-pane label="串口" name="serial" />
      </el-tabs>
      <ThemeSwitch />
    </header>

    <main v-if="activeTab === 'serial'" class="body">
      <SerialPanel />
    </main>

    <main v-else class="body">
      <aside class="left">
        <ServerPanel />
        <ClientPanel />
        <UdpPanel />
        <ConnectionList />
      </aside>

      <section class="right">
        <DataView v-if="activeTab === 'data'" />
        <LogPanel v-else />
      </section>
    </main>
  </div>
</template>

<style scoped>
.layout {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.header {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 16px;
  height: 52px;
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-light);
}
.brand {
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.tabs {
  flex: 1;
}
.body {
  display: flex;
  flex: 1;
  min-height: 0;
}
.left {
  width: 320px;
  min-width: 280px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-right: 1px solid var(--el-border-color-light);
  overflow: hidden;
  background: var(--el-bg-color);
}
/* 左侧配置面板统一紧凑化：缩小卡片头/内边距，保证 640 最小高度下不出现滚动条 */
.left :deep(.el-card__header) {
  padding: 6px 10px;
}
.left :deep(.el-card__body) {
  padding: 8px 10px;
}
/* 双列输入的前置标签收窄，避免挤占输入区域 */
.left :deep(.el-input-group__prepend) {
  padding: 0 8px;
  font-size: 12px;
}
.right {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  padding: 8px;
}
</style>