import type { UdpOpenOptions } from '../../../main/core/types'

export interface UdpFormInput {
  localPort: unknown
  localHost?: unknown
  targetHost?: unknown
  targetPort?: unknown
  broadcast?: unknown
}

export type UdpFormResult = { ok: true; options: UdpOpenOptions } | { ok: false; error: string }

function parsePort(raw: unknown, allowZero: boolean): number | null {
  if (raw === '' || raw === null || raw === undefined) return null
  const n = Number(raw)
  if (!Number.isInteger(n) || n < (allowZero ? 0 : 1) || n > 65535) return null
  return n
}

/**
 * 把 UdpPanel 的表单解析为合法的 UdpOpenOptions。
 * 注意：el-input 的 v-model.number 实际会给到字符串，这里统一转数字后再校验。
 */
export function buildUdpOpenOptions(input: UdpFormInput): UdpFormResult {
  const localPort = parsePort(input.localPort, true)
  if (localPort === null) return { ok: false, error: '本地端口应为 0-65535 的整数' }

  const localHost =
    typeof input.localHost === 'string' && input.localHost.trim() ? input.localHost.trim() : '0.0.0.0'
  const targetHost = typeof input.targetHost === 'string' ? input.targetHost.trim() : ''
  const targetPortEmpty =
    input.targetPort === '' ||
    input.targetPort === null ||
    input.targetPort === undefined ||
    input.targetPort === 0 ||
    input.targetPort === '0'

  if (targetHost || !targetPortEmpty) {
    if (!targetHost) return { ok: false, error: '请填写默认目标地址' }
    const targetPort = parsePort(input.targetPort, false)
    if (targetPort === null) return { ok: false, error: '默认目标端口应为 1-65535 的整数' }
    return {
      ok: true,
      options: {
        localPort,
        localHost,
        targetHost,
        targetPort,
        broadcast: !!input.broadcast
      }
    }
  }

  return {
    ok: true,
    options: {
      localPort,
      localHost,
      targetHost: undefined,
      targetPort: undefined,
      broadcast: !!input.broadcast
    }
  }
}