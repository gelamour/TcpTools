// 发送报文编码：Hex 校验 / 文本编码。TCP 与 UDP 共用。

export type PayloadInput = {
  mode: 'hex' | 'text'
  hex?: string
  text?: string
  encoding?: string
}

export type EncodeResult = { ok: true; buf: Buffer } | { ok: false; error: string }

export function encodePayload(payload: PayloadInput): EncodeResult {
  if (payload.mode === 'hex') {
    const hex = (payload.hex ?? '').replace(/\s+/g, '')
    if (!/^[0-9a-fA-F]*$/.test(hex)) return { ok: false, error: '十六进制含非法字符' }
    if (hex.length % 2 !== 0) return { ok: false, error: '十六进制字节数必须为偶数' }
    return { ok: true, buf: Buffer.from(hex, 'hex') }
  }
  const enc = payload.encoding ?? 'utf8'
  // 文本发送：gbk 需经系统 iconv 支持，Node 原生不支持，暂按 utf8 处理
  const encoding: BufferEncoding = enc === 'gbk' ? 'utf8' : (enc as BufferEncoding)
  return { ok: true, buf: Buffer.from(payload.text ?? '', encoding) }
}