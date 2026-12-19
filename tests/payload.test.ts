import { describe, it, expect } from 'vitest'
import { encodePayload } from '../src/main/core/payload'

describe('encodePayload', () => {
  it('hex: 解析带空格的十六进制', () => {
    const r = encodePayload({ mode: 'hex', hex: '01 03 00 00 00 01' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(Array.from(r.buf)).toEqual([1, 3, 0, 0, 0, 1])
  })

  it('hex: 容忍换行/制表符/大写', () => {
    const r = encodePayload({ mode: 'hex', hex: '0A\nff\t10' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(Array.from(r.buf)).toEqual([10, 255, 16])
  })

  it('hex: 空串得到空 Buffer', () => {
    const r = encodePayload({ mode: 'hex', hex: '' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.buf.length).toBe(0)
  })

  it('hex: 非法字符被拦截', () => {
    expect(encodePayload({ mode: 'hex', hex: 'zz 01' })).toEqual({ ok: false, error: '十六进制含非法字符' })
  })

  it('hex: 奇数长度被拦截', () => {
    expect(encodePayload({ mode: 'hex', hex: 'ABC' })).toEqual({ ok: false, error: '十六进制字节数必须为偶数' })
  })

  it('text: utf8 编码', () => {
    const r = encodePayload({ mode: 'text', text: '你好', encoding: 'utf8' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(Array.from(r.buf)).toEqual(Array.from(Buffer.from('你好', 'utf8')))
  })

  it('text: 未指定编码默认 utf8；gbk 暂按 utf8 兜底', () => {
    const a = encodePayload({ mode: 'text', text: 'AB' })
    const b = encodePayload({ mode: 'text', text: '你', encoding: 'gbk' })
    expect(a.ok && Array.from(a.buf)).toEqual([65, 66])
    expect(b.ok && Array.from(b.buf)).toEqual(Array.from(Buffer.from('你', 'utf8')))
  })

  it('text: ascii 编码', () => {
    const r = encodePayload({ mode: 'text', text: 'AB', encoding: 'ascii' })
    expect(r.ok && Array.from(r.buf)).toEqual([65, 66])
  })
})