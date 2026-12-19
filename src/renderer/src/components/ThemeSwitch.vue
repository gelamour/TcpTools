<script setup lang="ts">
import { useThemeStore } from '../stores/themeStore'

const theme = useThemeStore()
</script>

<template>
  <button class="theme-switch" type="button" :title="theme.isDark ? '切换到白天模式' : '切换到暗黑模式'" @click="theme.toggle">
    <svg v-if="theme.isDark" viewBox="0 0 24 24" class="icon" aria-hidden="true">
      <path fill="currentColor" d="M12 2a1 1 0 0 1 1 1v2a1 1 0 1 1-2 0V3a1 1 0 0 1 1-1Zm0 15a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm9-5a1 1 0 1 0 0-2h-2a1 1 0 1 0 0 2h2ZM5 11H3a1 1 0 1 0 0 2h2a1 1 0 1 0 0-2Zm13.07-6.07a1 1 0 0 0-1.41 0l-1.42 1.42a1 1 0 1 0 1.42 1.41l1.41-1.41a1 1 0 0 0 0-1.42ZM7.05 14.14 5.64 15.55a1 1 0 0 0 1.41 1.41l1.42-1.41a1 1 0 0 0-1.42-1.41Zm12.31 3.51a1 1 0 0 0-1.41-1.41l-1.41 1.41a1 1 0 0 0 1.41 1.41l1.41-1.41ZM9.17 4.83a1 1 0 0 0-1.41-1.41l-1.42 1.42a1 1 0 1 0 1.42 1.41l1.41-1.42Z"/>
    </svg>
    <svg v-else viewBox="0 0 24 24" class="icon" aria-hidden="true">
      <path fill="currentColor" d="M12.02 3a1 1 0 0 0-1.06.78 8 8 0 1 0 9.4 9.4 1 1 0 0 0-.83-1.22A6 6 0 0 1 12.4 4.66 1 1 0 0 0 12.02 3Z"/>
    </svg>
  </button>
</template>

<style scoped>
.theme-switch {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--el-text-color-regular);
  cursor: pointer;
  transition: background-color 0.2s, color 0.2s;
}
.theme-switch:hover {
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
}
.icon {
  width: 18px;
  height: 18px;
}
</style>