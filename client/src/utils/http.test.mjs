/**
 * fetchWithTimeout 单元测试（node --test）
 * 运行：node --test client/src/utils/http.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { fetchWithTimeout } from './http.js'

function startHangingServer() {
  const server = http.createServer(() => {
    // 故意不响应，模拟后端/AI 卡死
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

test('超过 timeout 时中止请求并抛出可读错误', async () => {
  const server = await startHangingServer()
  const { port } = server.address()
  const started = Date.now()

  try {
    await assert.rejects(
      () => fetchWithTimeout(`http://127.0.0.1:${port}/hang`, {}, 300),
      /请求超时/
    )
    const elapsed = Date.now() - started
    assert.ok(elapsed < 3000, `应在 3 秒内结束，实际 ${elapsed}ms`)
  } finally {
    server.closeAllConnections?.()
    server.close()
  }
})

test('正常响应不受影响', async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  try {
    const res = await fetchWithTimeout(`http://127.0.0.1:${port}/ok`, {}, 2000)
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { ok: true })
  } finally {
    server.closeAllConnections?.()
    server.close()
  }
})
