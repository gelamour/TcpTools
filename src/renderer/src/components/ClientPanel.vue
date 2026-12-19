<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { usePrefsStore } from '../stores/prefsStore'

const prefs = usePrefsStore()

const connecting = ref(false)

async function connect(): Promise<void> {
  connecting.value = true
  try {
    const res = await window.tcpApi.clientConnect(prefs.clientHost, prefs.clientPort)
    if (!res.ok) ElMessage.error(`连接失败: ${res.error}`)
  } finally {
    connecting.value = false
  }
}
</script>

<template>
  <el-card shadow="never" class="panel">
    <template #header>
      <div class="card-head">
        <span>TCP Client</span>
        <el-tag type="warning" size="small">新建连接</el-tag>
      </div>
    </template>

    <div class="row pair">
      <el-input v-model="prefs.clientHost" placeholder="地址" size="small">
        <template #prepend>地址</template>
      </el-input>
      <el-input v-model.number="prefs.clientPort" placeholder="端口" size="small">
        <template #prepend>端口</template>
      </el-input>
      <el-button type="primary" size="small" :loading="connecting" @click="connect">连接</el-button>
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