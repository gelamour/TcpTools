<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { useSessionStore } from '../stores/sessionStore'
import { usePrefsStore } from '../stores/prefsStore'

const session = useSessionStore()
const prefs = usePrefsStore()

const starting = ref(false)

async function startServer(): Promise<void> {
  starting.value = true
  try {
    const res = await window.tcpApi.serverStart(prefs.serverPort, prefs.serverHost)
    if (!res.ok) ElMessage.error(`启动失败: ${res.error}`)
  } finally {
    starting.value = false
  }
}

async function stopServer(): Promise<void> {
  const res = await window.tcpApi.serverStop()
  if (!res.ok) ElMessage.warning(res.error ?? '停止失败')
}
</script>

<template>
  <el-card shadow="never" class="panel">
    <template #header>
      <div class="card-head">
        <span>TCP Server</span>
        <el-tag :type="session.server.running ? 'success' : 'info'" size="small">
          {{ session.server.running ? '运行中' : '未启动' }}
        </el-tag>
      </div>
    </template>

    <div class="row pair">
      <el-input v-model.number="prefs.serverPort" placeholder="端口" size="small">
        <template #prepend>端口</template>
      </el-input>
      <el-input v-model="prefs.serverHost" placeholder="0.0.0.0" size="small">
        <template #prepend>绑定</template>
      </el-input>
      <el-button
        v-if="!session.server.running"
        type="primary"
        size="small"
        :loading="starting"
        @click="startServer"
      >
        启动
      </el-button>
      <el-button v-else type="danger" size="small" @click="stopServer">停止</el-button>
    </div>
  </el-card>
</template>

<style scoped>
.panel {
  flex: 0 0 auto;
  margin-bottom: 0;
}
.card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.row {
  margin-top: 6px;
}
.pair {
  display: flex;
  gap: 6px;
}
.pair .el-input {
  flex: 1;
  min-width: 0;
}
.pair .el-button {
  flex: 0 0 auto;
  margin-left: 0;
}
</style>