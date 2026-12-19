<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { usePrefsStore } from '../stores/prefsStore'
import { buildUdpOpenOptions } from '../utils/udpForm'

const prefs = usePrefsStore()
const opening = ref(false)

async function openUdp(): Promise<void> {
  const built = buildUdpOpenOptions({
    localPort: prefs.udpLocalPort,
    localHost: prefs.udpLocalHost,
    targetHost: prefs.udpTargetHost,
    targetPort: prefs.udpTargetPort,
    broadcast: prefs.udpBroadcast
  })
  if (!built.ok) {
    ElMessage.warning(built.error)
    return
  }

  opening.value = true
  try {
    const res = await window.tcpApi.udpOpen(built.options)
    if (!res.ok) ElMessage.error(`打开 UDP 失败: ${res.error}`)
  } finally {
    opening.value = false
  }
}
</script>

<template>
  <el-card shadow="never" class="panel">
    <template #header>
      <div class="card-head">
        <span>UDP 会话</span>
        <el-tag type="info" size="small">新建</el-tag>
      </div>
    </template>

    <div class="row pair">
      <el-input v-model="prefs.udpLocalHost" placeholder="0.0.0.0" size="small">
        <template #prepend>本地</template>
      </el-input>
      <el-input v-model.number="prefs.udpLocalPort" placeholder="0=随机" size="small">
        <template #prepend>本地端口</template>
      </el-input>
    </div>
    <div class="row pair">
      <el-input v-model="prefs.udpTargetHost" placeholder="可选" size="small">
        <template #prepend>目标</template>
      </el-input>
      <el-input v-model.number="prefs.udpTargetPort" placeholder="可选" size="small">
        <template #prepend>目标端口</template>
      </el-input>
    </div>
    <div class="row actions">
      <el-checkbox v-model="prefs.udpBroadcast" size="small">允许广播</el-checkbox>
      <el-button type="primary" size="small" :loading="opening" @click="openUdp">打开</el-button>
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
.actions {
  margin-top: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
</style>