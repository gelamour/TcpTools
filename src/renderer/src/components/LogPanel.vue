<script setup lang="ts">
import { ref, nextTick, watch, computed } from 'vue'
import { useSessionStore } from '../stores/sessionStore'
import { usePrefsStore } from '../stores/prefsStore'

const session = useSessionStore()
const prefs = usePrefsStore()

/** 最新日志在最上方 */
const reversedLogs = computed(() => session.logs.slice().reverse())

const scroller = ref<HTMLDivElement | null>(null)

watch(
  () => session.logs.length,
  async () => {
    if (prefs.logAutoScroll) {
      await nextTick()
      if (scroller.value) scroller.value.scrollTop = 0
    }
  }
)

function fmtTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function exportLogs(): void {
  const lines = session.logs.map(
    (l) => `[${fmtTime(l.ts)}] [${l.level}] ${l.connId ? `(${l.connId}) ` : ''}${l.message}`
  )
  const content = lines.join('\n')
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `tcp-log-${Date.now()}.txt`
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <el-card shadow="never" class="log-card">
    <template #header>
      <div class="card-head">
        <span>运行日志 ({{ session.logs.length }})</span>
        <div class="tools">
          <el-checkbox v-model="prefs.logAutoScroll" size="small">自动滚动</el-checkbox>
          <el-button size="small" @click="exportLogs">导出</el-button>
          <el-button size="small" type="danger" @click="session.clearLogs">清空</el-button>
        </div>
      </div>
    </template>

    <div ref="scroller" class="log-body">
      <div
        v-for="log in reversedLogs"
        :key="log.id"
        class="log-line"
        :class="`lv-${log.level}`"
      >
        <span class="time">{{ fmtTime(log.ts) }}</span>
        <span class="lvl">[{{ log.level }}]</span>
        <span v-if="log.connId" class="conn">({{ log.connId }})</span>
        <span class="msg">{{ log.message }}</span>
      </div>
      <div v-if="session.logs.length === 0" class="empty">暂无日志</div>
    </div>
  </el-card>
</template>

<style scoped>
.log-card {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
/* el-card 内部 body 需要参与 flex 布局，否则内容会把卡片撑高、带动页面滚动 */
.log-card :deep(.el-card__body) {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.tools {
  display: flex;
  gap: 8px;
  align-items: center;
}
.log-body {
  flex: 1;
  overflow-y: auto;
  min-height: 0;
  font-family: 'Consolas', 'Menlo', monospace;
  font-size: 12px;
  line-height: 1.6;
}
.log-line {
  padding: 2px 8px;
  border-bottom: 1px solid var(--el-border-color-extra-light);
}
.log-line:hover {
  background: var(--el-fill-color-light);
}
.time {
  color: var(--el-text-color-secondary);
  margin-right: 8px;
}
.lvl {
  margin-right: 8px;
  font-weight: 600;
}
.conn {
  color: var(--el-text-color-regular);
  margin-right: 8px;
}
.lv-info .lvl {
  color: var(--el-color-primary);
}
.lv-success .lvl {
  color: var(--el-color-success);
}
.lv-warn .lvl {
  color: var(--el-color-warning);
}
.lv-error .lvl {
  color: var(--el-color-danger);
}
.empty {
  color: var(--el-text-color-secondary);
  text-align: center;
  padding: 20px 0;
}
</style>