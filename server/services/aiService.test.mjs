/**
 * AI 服务超时测试（node --test）
 * 运行：node --test server/services/aiService.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { chatWithAI } from './aiService.js'

test('DeepSeek 请求超过 timeoutMs 时返回超时文案', { timeout: 3000 }, async () => {
  process.env.DEEPSEEK_API_KEY = 'test-key'
  const realFetch = globalThis.fetch

  globalThis.fetch = (url, opts) => new Promise((_, reject) => {
    const signal = opts?.signal
    if (!signal) return // 没有超时信号 → 永远挂起，模拟网络卡死
    signal.addEventListener('abort', () => {
      const err = new Error('aborted')
      err.name = signal.reason?.name || 'AbortError'
      reject(err)
    }, { once: true })
  })

  try {
    const started = Date.now()
    const res = await chatWithAI([{ role: 'user', content: '你好' }], { timeoutMs: 150 })
    const elapsed = Date.now() - started
    assert.match(res.reply, /超时/)
    assert.ok(elapsed < 2000, `应在 2 秒内返回，实际 ${elapsed}ms`)
  } finally {
    globalThis.fetch = realFetch
    delete process.env.DEEPSEEK_API_KEY
  }
})
