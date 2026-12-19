import { app } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'

export interface PersistedConfig {
  recentServerPort?: number
  recentServerHost?: string
  recentClientHost?: string
  recentClientPort?: number
}

const DEFAULT: PersistedConfig = {}

/**
 * 简单 JSON 配置持久化，存于 userData。
 * 用于保存最近使用的连接参数，重启后自动恢复。
 */
export class ConfigStore {
  private filePath: string
  private config: PersistedConfig

  constructor() {
    this.filePath = join(app.getPath('userData'), 'tcp-debug-config.json')
    this.config = this.load()
  }

  private load(): PersistedConfig {
    try {
      const raw = readFileSync(this.filePath, 'utf-8')
      return { ...DEFAULT, ...JSON.parse(raw) }
    } catch {
      return { ...DEFAULT }
    }
  }

  private save(): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      writeFileSync(this.filePath, JSON.stringify(this.config, null, 2), 'utf-8')
    } catch {
      /* 忽略写入失败 */
    }
  }

  get(): PersistedConfig {
    return { ...this.config }
  }

  setRecentServer(port: number, host: string): void {
    this.config.recentServerPort = port
    this.config.recentServerHost = host
    this.save()
  }

  setRecentClient(host: string, port: number): void {
    this.config.recentClientHost = host
    this.config.recentClientPort = port
    this.save()
  }
}