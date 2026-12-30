/**
 * 教师学情看板接口测试（node --test）
 * 测试自己拉起独立服务进程 + 临时数据库，不依赖也不污染正在运行的 dev/线上数据库。
 * 运行：node --test scripts/api-teacher.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const PASSWORD = 'test-secret'

async function startTestServer(extraEnv = {}) {
  const port = 3900 + Math.floor(Math.random() * 500)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anatomy-teacher-test-'))
  const dbPath = path.join(dir, 'test.db')
  const env = {
    ...process.env,
    PORT: String(port),
    DB_PATH: dbPath,
    TEACHER_PASSWORD: PASSWORD,
    ...extraEnv,
  }
  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let logs = ''
  child.stdout.on('data', (d) => { logs += d })
  child.stderr.on('data', (d) => { logs += d })

  const base = `http://127.0.0.1:${port}`
  const deadline = Date.now() + 20000
  let ready = false
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`测试服务启动失败：\n${logs}`)
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) { ready = true; break }
    } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 150))
  }
  if (!ready) {
    child.kill()
    throw new Error(`测试服务启动超时：\n${logs}`)
  }

  return {
    base,
    async stop() {
      child.kill()
      await new Promise((r) => setTimeout(r, 200))
      fs.rmSync(dir, { recursive: true, force: true })
    },
  }
}

async function jsonRequest(url, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  return { status: res.status, data }
}

let server

test.before(async () => { server = await startTestServer() })
test.after(async () => { await server?.stop() })

test('学生上报姓名：空姓名 400、正常保存 200、缺 learnerId 400、ping 200', async () => {
  const id = `stu-profile-${Date.now()}`

  let r = await jsonRequest(`${server.base}/api/learner/profile`, {
    method: 'PUT', body: { name: '   ' }, headers: { 'X-Learner-Id': id },
  })
  assert.equal(r.status, 400)

  r = await jsonRequest(`${server.base}/api/learner/profile`, {
    method: 'PUT', body: { name: '  张三  ' }, headers: { 'X-Learner-Id': id },
  })
  assert.equal(r.status, 200)
  assert.equal(r.data.name, '张三')

  r = await jsonRequest(`${server.base}/api/learner/profile`, {
    method: 'PUT', body: { name: '李四' },
  })
  assert.equal(r.status, 400)

  r = await jsonRequest(`${server.base}/api/learner/ping`, {
    method: 'POST', headers: { 'X-Learner-Id': id },
  })
  assert.equal(r.status, 200)

  // 没有 learnerId 的 ping 不落库也不报错
  r = await jsonRequest(`${server.base}/api/learner/ping`, { method: 'POST' })
  assert.equal(r.status, 200)
})
