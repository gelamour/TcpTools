import { describe, it, expect } from 'vitest'
import { buildUdpOpenOptions } from '../src/renderer/src/utils/udpForm'

describe('buildUdpOpenOptions', () => {
  it('数字字符串端口被正确解析为数字（el-input 的 v-model.number 实际给字符串）', () => {
    const r = buildUdpOpenOptions({
      localPort: '5000',
      localHost: '127.0.0.1',
      targetHost: '127.0.0.1',
      targetPort: '9000',
      broadcast: true
    })
    expect(r).toEqual({
      ok: true,
      options: {
        localPort: 5000,
        localHost: '127.0.0.1',
        targetHost: '127.0.0.1',
        targetPort: 9000,
        broadcast: true
      }
    })
  })

  it('默认值：本地端口 0 随机，无默认目标，绑定 0.0.0.0', () => {
    const r = buildUdpOpenOptions({
      localPort: 0,
      localHost: '0.0.0.0',
      targetHost: '',
      targetPort: 0,
      broadcast: false
    })
    expect(r).toEqual({
      ok: true,
      options: {
        localPort: 0,
        localHost: '0.0.0.0',
        targetHost: undefined,
        targetPort: undefined,
        broadcast: false
      }
    })
  })

  it('本地端口非法时报错', () => {
    expect(buildUdpOpenOptions({ localPort: -1 })).toEqual({ ok: false, error: '本地端口应为 0-65535 的整数' })
    expect(buildUdpOpenOptions({ localPort: 70000 })).toEqual({ ok: false, error: '本地端口应为 0-65535 的整数' })
    expect(buildUdpOpenOptions({ localPort: '1.5' })).toEqual({ ok: false, error: '本地端口应为 0-65535 的整数' })
    expect(buildUdpOpenOptions({ localPort: '' })).toEqual({ ok: false, error: '本地端口应为 0-65535 的整数' })
    expect(buildUdpOpenOptions({ localPort: 'abc' })).toEqual({ ok: false, error: '本地端口应为 0-65535 的整数' })
  })

  it('目标地址/端口须成对且合法', () => {
    expect(buildUdpOpenOptions({ localPort: 0, targetHost: '', targetPort: 5000 })).toEqual({
      ok: false,
      error: '请填写默认目标地址'
    })
    expect(buildUdpOpenOptions({ localPort: 0, targetHost: '127.0.0.1', targetPort: 0 })).toEqual({
      ok: false,
      error: '默认目标端口应为 1-65535 的整数'
    })
    expect(buildUdpOpenOptions({ localPort: 0, targetHost: '127.0.0.1', targetPort: '' })).toEqual({
      ok: false,
      error: '默认目标端口应为 1-65535 的整数'
    })
  })
})