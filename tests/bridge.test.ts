import { describe, it, expect, afterEach, vi } from 'vitest'
import { push, log, setWindowProvider } from '../src/main/core/bridge'
import { IpcChannel } from '../src/main/core/types'

afterEach(() => setWindowProvider(() => null))

function fakeWindow(destroyed = false) {
  return { isDestroyed: () => destroyed, webContents: { send: vi.fn() } }
}

describe('bridge', () => {
  it('push 把事件发给窗口', () => {
    const win = fakeWindow()
    setWindowProvider(() => win)
    push('chan', { a: 1 })
    expect(win.webContents.send).toHaveBeenCalledWith('chan', { a: 1 })
  })

  it('窗口为空或已销毁时静默忽略', () => {
    const win = fakeWindow(true)
    setWindowProvider(() => win)
    push('chan', { a: 1 })
    expect(win.webContents.send).not.toHaveBeenCalled()
    setWindowProvider(() => null)
    expect(() => push('chan', {})).not.toThrow()
  })

  it('log 生成递增 id 的日志条目并走 event:log', () => {
    const win = fakeWindow()
    setWindowProvider(() => win)
    log('c1', 'info', 'hello')
    log('', 'error', 'boom')
    const calls = win.webContents.send.mock.calls
    expect(calls[0][0]).toBe(IpcChannel.log)
    expect(calls[0][1]).toMatchObject({ connId: 'c1', level: 'info', message: 'hello' })
    expect(calls[1][1].id).toBeGreaterThan(calls[0][1].id)
    expect(typeof calls[0][1].ts).toBe('number')
  })
})