import { ref } from 'vue'
import { defineStore } from 'pinia'

const STORAGE_KEY = 'tcp-tools-theme'

function apply(isDark: boolean): void {
  const el = document.documentElement
  el.classList.toggle('dark', isDark)
  // 同步原生 body 背景，避免暗黑模式下出现白闪
  el.style.colorScheme = isDark ? 'dark' : 'light'
}

function loadInitial(): boolean {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved === 'dark') return true
  if (saved === 'light') return false
  // 跟随操作系统偏好
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
}

export const useThemeStore = defineStore('theme', () => {
  const isDark = ref(loadInitial())
  apply(isDark.value)

  function toggle(): void {
    isDark.value = !isDark.value
    apply(isDark.value)
    localStorage.setItem(STORAGE_KEY, isDark.value ? 'dark' : 'light')
  }

  return { isDark, toggle }
})