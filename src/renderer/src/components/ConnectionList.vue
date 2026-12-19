<script setup lang="ts">
import { computed } from 'vue'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '../stores/sessionStore'
import type { ConnectionInfo } from '../../../main/core/types'

const session = useSessionStore()

interface DisplayRow extends ConnectionInfo {
  label: string
}

function labelFor(c: ConnectionInfo): string {
  if (c.kind === 'udp') {
    let s = `⇄ UDP ${c.localAddr}:${c.localPort}`
    if (c.host && c.port) s += ` → ${c.host}:${c.port}`
    if (c.broadcast) s += ' [广播]'
    return s
  }
  return c.kind === 'server'
    ? `⬇ ${c.remoteAddr}:${c.remotePort} (接入)`
    : `⬈ ${c.remoteAddr}:${c.remotePort}`
}

const rows = computed<DisplayRow[]>(() =>
  session.connections.map((c) => ({
    ...c,
    label: labelFor(c)
  }))
)

function select(row: DisplayRow): void {
  session.selectedConnId = row.id
  session.pushLog({
    id: Date.now(),
    connId: row.id,
    ts: Date.now(),
    level: 'info',
    message:
      row.kind === 'udp'
        ? `已将 UDP ${row.localAddr}:${row.localPort} 设为目标会话`
        : `已将 ${row.remoteAddr}:${row.remotePort} 设为目标连接`
  })
}

async function disconnect(row: DisplayRow): Promise<void> {
  const res =
    row.kind === 'udp'
      ? await window.tcpApi.udpClose(row.id)
      : await window.tcpApi.clientDisconnect(row.id)
  if (!res.ok) ElMessage.warning(res.error ?? '断开失败')
}
</script>

<template>
  <el-card shadow="never" class="conn-card">
    <template #header>
      <div class="card-head">
        <span>连接列表</span>
        <span class="count">{{ session.connections.length }}</span>
      </div>
    </template>

    <div v-if="rows.length === 0" class="empty">暂无连接</div>
    <ul v-else class="list">
      <li
        v-for="row in rows"
        :key="row.id"
        class="item"
        :class="{ active: row.id === session.selectedConnId }"
        @click="select(row)"
      >
        <span class="label">{{ row.label }}</span>
        <el-button
          link
          type="danger"
          size="small"
          :disabled="row.kind === 'server' && !session.server.running"
          @click.stop="disconnect(row)"
        >
          断开
        </el-button>
      </li>
    </ul>
  </el-card>
</template>

<style scoped>
/* 连接列表占满左栏剩余高度；连接多时在卡片内部滚动 */
.conn-card {
  flex: 1 1 0;
  min-height: 120px;
  display: flex;
  flex-direction: column;
}
.conn-card :deep(.el-card__body) {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.count {
  background: var(--el-fill-color);
  color: var(--el-text-color-secondary);
  border-radius: 8px;
  padding: 0 8px;
  font-size: 12px;
}
.empty {
  color: var(--el-text-color-secondary);
  text-align: center;
  padding: 16px 0;
  font-size: 13px;
}
.list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 8px;
  border-radius: 4px;
  margin-bottom: 2px;
  cursor: pointer;
}
.item:hover {
  background: var(--el-fill-color-light);
}
.item.active {
  background: var(--el-color-primary-light-9);
}
.label {
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>