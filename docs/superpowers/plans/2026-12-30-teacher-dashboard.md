# 教师学情看板 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 老师在线上系统 `/teacher` 口令登录后，能看全班学生列表、每个学生的各小节正确率、错题明细和最近答题记录。

**Architecture:** 服务端新增 `learners` 表绑定学生姓名（`/api/learner/*`），新增口令鉴权的 `/api/teacher/*` 接口（HMAC 签名 token + 登录失败限流）；前端新增独立 `/teacher` 页面（不经过学生端 `NavBar` 外壳），学生端在填名字/打开页面时把姓名与活跃时间同步到服务器。

**Tech Stack:** Express + sql.js（现有）、React 19 + react-router-dom 7 + Zustand（现有）、node:test、Playwright（已有 devDependency）。

**设计文档：** `docs/superpowers/specs/2026-12-30-teacher-dashboard-design.md`

---

### Task 1: 测试底座 + 服务端学生姓名接口

**Files:**
- Create: `scripts/api-teacher.test.mjs`
- Create: `server/routes/learner.js`
- Modify: `server/db/database.js`（在 `chat_history` 建表之后加 `learners` 表）
- Modify: `server/index.js`（挂载 `/api/learner`）

- [ ] **Step 1: 写失败的测试**

创建 `scripts/api-teacher.test.mjs`，内容：

```js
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: FAIL — `/api/learner/profile` 返回 404（断言 `400 == 404` 失败）。

- [ ] **Step 3: 实现 `learners` 表**

在 `server/db/database.js` 的 `chat_history` 建表语句之后（`// 旧数据库迁移` 注释之前）加：

```js
  db.run(`
    CREATE TABLE IF NOT EXISTS learners (
      learner_id   TEXT PRIMARY KEY,
      name         TEXT NOT NULL DEFAULT '',
      created_at   TEXT DEFAULT (datetime('now')),
      last_seen_at TEXT DEFAULT (datetime('now'))
    )
  `)
```

- [ ] **Step 4: 实现 `server/routes/learner.js`**

```js
import { Router } from 'express'

const router = Router()

// 姓名整理：压缩空白、去首尾、最长 20 字符
function normalizeName(raw) {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 20)
}

// PUT /api/learner/profile — 上报学生姓名（按 x-learner-id 绑定）
router.put('/profile', (req, res) => {
  try {
    const name = normalizeName(req.body?.name)
    if (!name) return res.status(400).json({ message: '姓名不能为空' })
    if (req.learnerId === 'anonymous') return res.status(400).json({ message: '缺少 learnerId' })
    const db = req.db
    db.run(`
      INSERT INTO learners (learner_id, name, last_seen_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(learner_id) DO UPDATE SET
        name = excluded.name,
        last_seen_at = datetime('now')
    `, [req.learnerId, name])
    db.save()
    res.json({ ok: true, name })
  } catch (err) {
    console.error('Learner profile error:', err)
    res.status(500).json({ message: '保存姓名失败' })
  }
})

// POST /api/learner/ping — 记录最近活跃时间
router.post('/ping', (req, res) => {
  try {
    if (req.learnerId === 'anonymous') return res.json({ ok: true })
    const db = req.db
    db.run(`
      INSERT INTO learners (learner_id, name, last_seen_at)
      VALUES (?, '', datetime('now'))
      ON CONFLICT(learner_id) DO UPDATE SET last_seen_at = datetime('now')
    `, [req.learnerId])
    db.save()
    res.json({ ok: true })
  } catch (err) {
    console.error('Learner ping error:', err)
    res.status(500).json({ message: '记录活跃失败' })
  }
})

export default router
```

- [ ] **Step 5: 挂载路由**

在 `server/index.js`：在其它 route import 后加

```js
import learnerRoutes from './routes/learner.js'
```

在 `app.use('/api/errorbook', errorBookRoutes)` 之后加

```js
app.use('/api/learner', learnerRoutes)
```

- [ ] **Step 6: 运行测试确认通过**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: PASS（1 个测试通过）。

- [ ] **Step 7: 提交**

```bash
git add scripts/api-teacher.test.mjs server/routes/learner.js server/db/database.js server/index.js
git commit -m "feat(server): 学生姓名绑定 learners 表与 /api/learner 接口"
```

---

### Task 2: 客户端姓名上报与启动同步

**Files:**
- Modify: `client/src/utils/api.js`（新增 `learnerApi`）
- Modify: `client/src/stores/userStore.js`（`setName` 后上报姓名）
- Modify: `client/src/App.jsx`（启动时同步姓名或 ping）

- [ ] **Step 1: `api.js` 增加 `learnerApi`**

在 `client/src/utils/api.js` 末尾追加（放在已有 `export const xxxApi = {...}` 之后即可）：

```js
// — 学生身份同步（教师看板用）—
export const learnerApi = {
  syncProfile: (name) =>
    request('/learner/profile', { method: 'PUT', body: JSON.stringify({ name }) }),
  ping: () =>
    request('/learner/ping', { method: 'POST' }),
}
```

- [ ] **Step 2: `userStore.js` 在设置名字后上报**

在 `client/src/stores/userStore.js` 顶部 import 之后加：

```js
import { learnerApi } from '../utils/api'
```

把 `setName` 改为：

```js
  setName: (name) => {
    const trimmed = (name || '').trim().slice(0, 12)
    try {
      if (trimmed) localStorage.setItem(STORAGE_KEY, trimmed)
    } catch { /* 忽略 */ }
    set({ name: trimmed, hasName: !!trimmed })
    if (trimmed) learnerApi.syncProfile(trimmed).catch(() => { /* 同步失败不影响学习 */ })
  },
```

- [ ] **Step 3: `App.jsx` 启动时同步**

在 Task 6 会重构 `App.jsx` 的路由；本步先只改 `useEffect`：在文件顶部加

```js
import useUserStore from './stores/userStore'
import { learnerApi } from './utils/api'
```

把现有的 `useEffect` 改为：

```js
  useEffect(() => {
    useProgressStore.getState().loadUnits()
    const storedName = useUserStore.getState().name
    if (storedName) learnerApi.syncProfile(storedName).catch(() => {})
    else learnerApi.ping().catch(() => {})
  }, [])
```

- [ ] **Step 4: 构建确认无语法错误**

Run: `cd client && npm run build`
Expected: `✓ built in ...`，退出码 0。

- [ ] **Step 5: 提交**

```bash
git add client/src/utils/api.js client/src/stores/userStore.js client/src/App.jsx
git commit -m "feat(client): 学生姓名与活跃时间同步到服务器"
```

---

### Task 3: 教师鉴权接口（登录 + 签名 token + 失败限流）

**Files:**
- Create: `server/routes/teacher.js`
- Modify: `server/index.js`（挂载 `/api/teacher`）
- Modify: `server/.env.example`（补 `TEACHER_PASSWORD` 说明）
- Modify: `scripts/api-teacher.test.mjs`（追加 3 个测试）

- [ ] **Step 1: 追加失败的测试**

在 `scripts/api-teacher.test.mjs` 末尾追加：

```js
test('未配置 TEACHER_PASSWORD 时教师看板整体关闭（403）', async () => {
  const s = await startTestServer({ TEACHER_PASSWORD: '' })
  try {
    const r = await jsonRequest(`${s.base}/api/teacher/login`, { method: 'POST', body: { password: 'anything' } })
    assert.equal(r.status, 403)
  } finally {
    await s.stop()
  }
})

test('口令错误返回 401，正确返回 64 位 hex token', async () => {
  let r = await jsonRequest(`${server.base}/api/teacher/login`, { method: 'POST', body: { password: 'wrong' } })
  assert.equal(r.status, 401)
  assert.ok(r.data.message)
  r = await jsonRequest(`${server.base}/api/teacher/login`, { method: 'POST', body: { password: PASSWORD } })
  assert.equal(r.status, 200)
  assert.match(r.data.token, /^[0-9a-f]{64}$/)
})

test('同一 IP 连续输错 5 次后被限流（429），正确口令也暂时拒绝', async () => {
  const s = await startTestServer()
  try {
    for (let i = 0; i < 5; i++) {
      const r = await jsonRequest(`${s.base}/api/teacher/login`, { method: 'POST', body: { password: `wrong-${i}` } })
      assert.equal(r.status, 401)
    }
    const r = await jsonRequest(`${s.base}/api/teacher/login`, { method: 'POST', body: { password: PASSWORD } })
    assert.equal(r.status, 429)
  } finally {
    await s.stop()
  }
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: 新测试 FAIL（`/api/teacher/login` 404）。

- [ ] **Step 3: 实现 `server/routes/teacher.js`（本任务只含鉴权部分）**

```js
import { Router } from 'express'
import crypto from 'node:crypto'

const router = Router()

const TOKEN_MESSAGE = 'teacher-session-v1'
// 登录失败限流：同一 IP 连续失败 5 次后锁定 60 秒
const MAX_FAILS = 5
const LOCK_MS = 60 * 1000
const failState = new Map()

function teacherPassword() {
  return String(process.env.TEACHER_PASSWORD || '')
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a))
  const bb = Buffer.from(String(b))
  if (ba.length !== bb.length) return false
  return crypto.timingSafeEqual(ba, bb)
}

function signToken(password) {
  return crypto.createHmac('sha256', password).update(TOKEN_MESSAGE).digest('hex')
}

function requireTeacher(req, res, next) {
  const password = teacherPassword()
  if (!password) return res.status(403).json({ message: '教师看板未启用' })
  const header = String(req.get('authorization') || '')
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token || !safeEqual(token, signToken(password))) {
    return res.status(401).json({ message: '请先输入教师口令' })
  }
  next()
}

function recordFailure(ip, now) {
  const state = failState.get(ip) || { fails: 0, lockedUntil: 0 }
  if (state.lockedUntil && state.lockedUntil <= now) {
    state.fails = 0
    state.lockedUntil = 0
  }
  state.fails += 1
  if (state.fails >= MAX_FAILS) state.lockedUntil = now + LOCK_MS
  failState.set(ip, state)
}

// POST /api/teacher/login — 口令登录，成功返回签名 token
router.post('/login', (req, res) => {
  const password = teacherPassword()
  if (!password) return res.status(403).json({ message: '教师看板未启用' })

  const ip = req.ip || 'unknown'
  const now = Date.now()
  const state = failState.get(ip)
  if (state && state.lockedUntil > now) {
    return res.status(429).json({ message: '尝试次数过多，请 1 分钟后再试' })
  }

  const input = String(req.body?.password || '')
  if (!input || !safeEqual(input, password)) {
    recordFailure(ip, now)
    return res.status(401).json({ message: '口令不正确' })
  }

  failState.delete(ip)
  res.json({ token: signToken(password) })
})

export default router
```

> 说明：`requireTeacher` 在本任务里还没被路由用到，下一任务使用；ESLint 未启用，不会报未使用错误。

- [ ] **Step 4: 挂载路由**

`server/index.js` 加 import：

```js
import teacherRoutes from './routes/teacher.js'
```

和挂载：

```js
app.use('/api/teacher', teacherRoutes)
```

- [ ] **Step 5: `.env.example` 补说明**

在 `server/.env.example` 末尾加：

```
# 教师学情看板口令；不设置则 /teacher 页面与 /api/teacher/* 接口关闭
TEACHER_PASSWORD=change-me-teacher-password
```

- [ ] **Step 6: 运行测试确认通过**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: 4 个测试全部 PASS。

- [ ] **Step 7: 提交**

```bash
git add server/routes/teacher.js server/index.js server/.env.example scripts/api-teacher.test.mjs
git commit -m "feat(server): 教师口令登录接口与签名 token 鉴权"
```

---

### Task 4: 班级总览接口 `GET /api/teacher/overview`

**Files:**
- Modify: `server/routes/teacher.js`（加 `queryRows`、`localDateKey`、overview 路由）
- Modify: `scripts/api-teacher.test.mjs`（追加测试 + 辅助函数）

- [ ] **Step 1: 追加失败的测试**

在 `scripts/api-teacher.test.mjs` 末尾追加：

```js
// ——— 教师接口辅助 ———
let teacherToken = ''

async function login() {
  if (teacherToken) return teacherToken
  const r = await jsonRequest(`${server.base}/api/teacher/login`, { method: 'POST', body: { password: PASSWORD } })
  assert.equal(r.status, 200)
  teacherToken = r.data.token
  return teacherToken
}

async function getQuiz(learnerId) {
  const url = `${server.base}/api/quiz/digestive-overview?subsection=${encodeURIComponent('消化系统总论')}&subId=sub-dig-01`
  const res = await fetch(url, { headers: { 'X-Learner-Id': learnerId } })
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.ok(data.questions.length > 0, '题库应有题目')
  return data.questions
}

async function submitQuiz(learnerId, unitId, questions, answerFor) {
  const answers = {}
  for (const q of questions) answers[q.id] = answerFor(q)
  const r = await jsonRequest(`${server.base}/api/quiz/${unitId}/submit`, {
    method: 'POST',
    headers: { 'X-Learner-Id': learnerId },
    body: { answers, questionIds: questions.map((q) => q.id) },
  })
  assert.equal(r.status, 200)
  return r.data
}

test('未带 token 或 token 错误访问 overview → 401', async () => {
  let r = await jsonRequest(`${server.base}/api/teacher/overview`)
  assert.equal(r.status, 401)
  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: 'Bearer 0000' } })
  assert.equal(r.status, 401)
})

test('overview 汇总学生姓名、答题数、正确率与错题数', async () => {
  const stamp = Date.now()
  const a = `stu-a-${stamp}`
  const b = `stu-b-${stamp}`
  const c = `stu-c-${stamp}`

  let r = await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '张三' }, headers: { 'X-Learner-Id': a } })
  assert.equal(r.status, 200)
  r = await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '李四' }, headers: { 'X-Learner-Id': b } })
  assert.equal(r.status, 200)

  const questions = await getQuiz(a)
  const resultA = await submitQuiz(a, 'digestive-overview', questions, () => 'WRONG_ANSWER')
  const resultC = await submitQuiz(c, 'digestive-overview', questions, (q) => q.answer)
  assert.ok(resultA.total > 0 && resultC.total > 0)

  const token = await login()
  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(r.status, 200)
  const { summary, students } = r.data
  assert.ok(summary.studentCount >= 3)
  assert.ok(summary.totalAttempts >= resultA.total + resultC.total)
  assert.ok(summary.overallAccuracy >= 0 && summary.overallAccuracy <= 1)
  assert.ok(summary.activeToday >= 1)

  const sa = students.find((s) => s.learnerId === a)
  assert.equal(sa.name, '张三')
  assert.equal(sa.attemptCount, resultA.total)
  assert.equal(sa.correctCount, resultA.correct)
  assert.equal(sa.accuracy, resultA.correct / resultA.total)
  assert.equal(sa.errorCount, resultA.wrong.length)
  assert.ok(sa.lastActiveAt)

  const sb = students.find((s) => s.learnerId === b)
  assert.equal(sb.name, '李四')
  assert.equal(sb.attemptCount, 0)
  assert.equal(sb.accuracy, null)

  // 只有答题记录、从未上报姓名的学生也能出现
  const sc = students.find((s) => s.learnerId === c)
  assert.equal(sc.name, '')
  assert.equal(sc.attemptCount, resultC.total)
  assert.equal(sc.correctCount, resultC.correct)

  // anonymous 不应出现在学生列表
  assert.ok(!students.some((s) => s.learnerId === 'anonymous'))

  // 有答题活跃的排在只有姓名没有活跃的前面
  const idxA = students.findIndex((s) => s.learnerId === a)
  const idxB = students.findIndex((s) => s.learnerId === b)
  assert.ok(idxA < idxB)

  // 改名后再上报，overview 显示新名字
  r = await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '张三丰' }, headers: { 'X-Learner-Id': a } })
  assert.equal(r.status, 200)
  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(r.data.students.find((s) => s.learnerId === a).name, '张三丰')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: 新测试 FAIL（overview 返回 404）。

- [ ] **Step 3: 实现 overview 路由**

在 `server/routes/teacher.js` 的 `import crypto from 'node:crypto'` 后加：

```js
import { buildRegistry } from '../services/contentRegistry.js'
```

在 `recordFailure` 函数之后、`// POST /api/teacher/login` 之前加辅助函数：

```js
function queryRows(db, sql, params = []) {
  const stmt = db.prepare(sql)
  stmt.bind(params)
  const rows = []
  while (stmt.step()) rows.push(stmt.getAsObject())
  stmt.free()
  return rows
}

// SQLite datetime('now') 是 UTC "YYYY-MM-DD HH:MM:SS"，转成服务器本地日期键
function localDateKey(utcText) {
  const d = new Date(String(utcText).replace(' ', 'T') + 'Z')
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function todayKey() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
```

在 `router.post('/login', ...)` 之后、`export default router` 之前加：

```js
// GET /api/teacher/overview — 班级汇总 + 学生列表
router.get('/overview', requireTeacher, (req, res) => {
  try {
    const db = req.db
    const learnerRows = queryRows(db, 'SELECT learner_id, name, last_seen_at FROM learners')
    const attemptStats = queryRows(db, `
      SELECT learner_id,
             COUNT(*) AS attempts,
             SUM(CASE WHEN correct = 1 THEN 1 ELSE 0 END) AS corrects,
             MAX(created_at) AS last_attempt_at
      FROM quiz_attempts
      WHERE learner_id <> 'anonymous'
      GROUP BY learner_id
    `)
    const errorCounts = queryRows(db, `
      SELECT learner_id, COUNT(*) AS errors
      FROM error_book
      WHERE learner_id <> 'anonymous'
      GROUP BY learner_id
    `)

    const byId = new Map()
    const ensure = (id) => {
      if (!byId.has(id)) {
        byId.set(id, {
          learnerId: id, name: '', attemptCount: 0, correctCount: 0, errorCount: 0,
          lastSeenAt: null, lastAttemptAt: null,
        })
      }
      return byId.get(id)
    }
    learnerRows.forEach((r) => {
      if (r.learner_id === 'anonymous') return
      const s = ensure(r.learner_id)
      s.name = r.name || ''
      s.lastSeenAt = r.last_seen_at || null
    })
    attemptStats.forEach((r) => {
      const s = ensure(r.learner_id)
      s.attemptCount = Number(r.attempts) || 0
      s.correctCount = Number(r.corrects) || 0
      s.lastAttemptAt = r.last_attempt_at || null
    })
    errorCounts.forEach((r) => {
      ensure(r.learner_id).errorCount = Number(r.errors) || 0
    })

    const today = todayKey()
    let totalAttempts = 0
    let totalCorrect = 0
    let activeToday = 0

    const students = [...byId.values()].map((s) => {
      const lastActiveAt = [s.lastSeenAt, s.lastAttemptAt].filter(Boolean).sort().pop() || null
      totalAttempts += s.attemptCount
      totalCorrect += s.correctCount
      if (lastActiveAt && localDateKey(lastActiveAt) === today) activeToday += 1
      return {
        learnerId: s.learnerId,
        name: s.name,
        attemptCount: s.attemptCount,
        correctCount: s.correctCount,
        accuracy: s.attemptCount > 0 ? s.correctCount / s.attemptCount : null,
        errorCount: s.errorCount,
        lastActiveAt,
      }
    }).sort((x, y) => String(y.lastActiveAt || '').localeCompare(String(x.lastActiveAt || '')))

    res.json({
      summary: {
        studentCount: students.length,
        totalAttempts,
        overallAccuracy: totalAttempts > 0 ? totalCorrect / totalAttempts : null,
        activeToday,
      },
      students,
    })
  } catch (err) {
    console.error('Teacher overview error:', err)
    res.status(500).json({ message: '获取班级总览失败' })
  }
})
```

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: 6 个测试全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add server/routes/teacher.js scripts/api-teacher.test.mjs
git commit -m "feat(server): 教师看板班级总览接口"
```

---

### Task 5: 学生详情接口 `GET /api/teacher/students/:learnerId`

**Files:**
- Modify: `server/routes/teacher.js`（加学生详情路由）
- Modify: `scripts/api-teacher.test.mjs`（追加测试）

- [ ] **Step 1: 追加失败的测试**

在 `scripts/api-teacher.test.mjs` 末尾追加：

```js
test('学生详情只含本人数据，非法 ID 400、无记录 404、未登录 401', async () => {
  const stamp = Date.now()
  const a = `stu-detail-a-${stamp}`
  const b = `stu-detail-b-${stamp}`
  const token = await login()
  const headers = { Authorization: `Bearer ${token}` }

  await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '王五' }, headers: { 'X-Learner-Id': a } })
  await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '赵六' }, headers: { 'X-Learner-Id': b } })

  const questions = await getQuiz(a)
  const result = await submitQuiz(a, 'digestive-overview', questions, () => 'WRONG_ANSWER')

  let r = await jsonRequest(`${server.base}/api/teacher/students/${a}`, { headers })
  assert.equal(r.status, 200)
  assert.equal(r.data.student.name, '王五')
  assert.equal(r.data.units.length, 1)
  assert.equal(r.data.units[0].unitId, 'digestive-overview')
  assert.equal(r.data.units[0].attemptCount, result.total)
  assert.equal(r.data.units[0].accuracy, result.correct / result.total)
  assert.equal(r.data.errors.length, result.wrong.length)
  assert.ok(r.data.errors[0].question)
  assert.ok(r.data.errors[0].correctAnswer)
  assert.equal(r.data.recentAttempts.length, Math.min(20, result.total))

  // B 看不到 A 的任何数据
  r = await jsonRequest(`${server.base}/api/teacher/students/${b}`, { headers })
  assert.equal(r.status, 200)
  assert.equal(r.data.student.name, '赵六')
  assert.equal(r.data.units.length, 0)
  assert.equal(r.data.errors.length, 0)
  assert.equal(r.data.recentAttempts.length, 0)

  r = await jsonRequest(`${server.base}/api/teacher/students/${encodeURIComponent('bad id!')}`, { headers })
  assert.equal(r.status, 400)

  r = await jsonRequest(`${server.base}/api/teacher/students/no-such-${stamp}`, { headers })
  assert.equal(r.status, 404)

  r = await jsonRequest(`${server.base}/api/teacher/students/${a}`)
  assert.equal(r.status, 401)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: 新测试 FAIL（学生详情返回 404，`r.status == 200` 断言失败）。

- [ ] **Step 3: 实现学生详情路由**

在 `server/routes/teacher.js` 的 overview 路由之后、`export default router` 之前加：

```js
const LEARNER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

// GET /api/teacher/students/:learnerId — 单个学生详情
router.get('/students/:learnerId', requireTeacher, (req, res) => {
  try {
    const { learnerId } = req.params
    if (!LEARNER_ID_RE.test(learnerId)) return res.status(400).json({ message: 'learnerId 非法' })
    const db = req.db

    const learnerRows = queryRows(db, 'SELECT name, last_seen_at FROM learners WHERE learner_id = ?', [learnerId])
    const unitRows = queryRows(db, `
      SELECT unit_id,
             COUNT(*) AS attempts,
             SUM(CASE WHEN correct = 1 THEN 1 ELSE 0 END) AS corrects,
             MAX(created_at) AS last_at
      FROM quiz_attempts
      WHERE learner_id = ?
      GROUP BY unit_id
    `, [learnerId])
    const recentRows = queryRows(db, `
      SELECT unit_id, question_id, user_answer, correct, created_at
      FROM quiz_attempts
      WHERE learner_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT 20
    `, [learnerId])
    const errorRows = queryRows(db, `
      SELECT id, unit_id, question_id, question, user_answer, correct_answer, review_count, created_at
      FROM error_book
      WHERE learner_id = ?
      ORDER BY created_at DESC, id DESC
    `, [learnerId])

    if (!learnerRows.length && !unitRows.length && !errorRows.length) {
      return res.status(404).json({ message: '没有找到该学生的数据' })
    }

    const reg = buildRegistry()
    const unitTitle = (unitId) => reg.byUnit[unitId]?.title || unitId
    const lastSeen = learnerRows[0]?.last_seen_at || null
    const lastAttempt = recentRows[0]?.created_at || null
    const lastActiveAt = [lastSeen, lastAttempt].filter(Boolean).sort().pop() || null

    res.json({
      student: {
        learnerId,
        name: learnerRows[0]?.name || '',
        lastActiveAt,
      },
      units: unitRows
        .map((r) => {
          const attempts = Number(r.attempts) || 0
          const corrects = Number(r.corrects) || 0
          return {
            unitId: r.unit_id,
            title: unitTitle(r.unit_id),
            attemptCount: attempts,
            accuracy: attempts > 0 ? corrects / attempts : null,
            lastAnsweredAt: r.last_at || null,
          }
        })
        .sort((x, y) => y.attemptCount - x.attemptCount),
      recentAttempts: recentRows.map((r) => ({
        unitId: r.unit_id,
        unitTitle: unitTitle(r.unit_id),
        questionId: r.question_id,
        userAnswer: r.user_answer,
        correct: Number(r.correct) ? 1 : 0,
        createdAt: r.created_at,
      })),
      errors: errorRows.map((r) => ({
        id: r.id,
        unitId: r.unit_id,
        unitTitle: unitTitle(r.unit_id),
        question: r.question,
        userAnswer: r.user_answer,
        correctAnswer: r.correct_answer,
        reviewCount: r.review_count,
        createdAt: r.created_at,
      })),
    })
  } catch (err) {
    console.error('Teacher student detail error:', err)
    res.status(500).json({ message: '获取学生详情失败' })
  }
})
```

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: 7 个测试全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add server/routes/teacher.js scripts/api-teacher.test.mjs
git commit -m "feat(server): 教师看板学生详情接口"
```

---

### Task 6: 前端教师 API 封装 + `/teacher` 页面 + 路由

**Files:**
- Create: `client/src/utils/teacherApi.js`
- Create: `client/src/features/teacher/TeacherPage.jsx`
- Create: `client/src/features/teacher/TeacherPage.css`
- Modify: `client/src/App.jsx`（`/teacher` 独立布局）

- [ ] **Step 1: 创建 `client/src/utils/teacherApi.js`**

```js
/**
 * 教师学情看板 API 封装
 * token 存在 sessionStorage（关浏览器即失效）；401 由页面捕获后回到口令界面。
 */
import { fetchWithTimeout } from './http'
import { getLearnerId } from './learner'

const BASE = (import.meta.env.VITE_API_BASE || '/api').replace(/\/+$/, '')
const TOKEN_KEY = 'anatomy-flashback-teacher-token'

export function getTeacherToken() {
  try { return sessionStorage.getItem(TOKEN_KEY) || '' } catch { return '' }
}

export function setTeacherToken(token) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token)
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch { /* 忽略 */ }
}

async function request(path, options = {}) {
  const token = getTeacherToken()
  const res = await fetchWithTimeout(`${BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Learner-Id': getLearnerId(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.message || `请求失败（${res.status}）`)
    err.status = res.status
    throw err
  }
  return data
}

export const teacherApi = {
  login: (password) =>
    request('/teacher/login', { method: 'POST', body: JSON.stringify({ password }) }),
  overview: () => request('/teacher/overview'),
  student: (learnerId) => request(`/teacher/students/${encodeURIComponent(learnerId)}`),
}
```

- [ ] **Step 2: 创建 `client/src/features/teacher/TeacherPage.jsx`**

```jsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { teacherApi, getTeacherToken, setTeacherToken } from '../../utils/teacherApi'
import './TeacherPage.css'

const SORTS = {
  lastActive: {
    label: '最近活跃',
    compare: (a, b) => String(b.lastActiveAt || '').localeCompare(String(a.lastActiveAt || '')),
  },
  accuracy: {
    label: '正确率',
    compare: (a, b) => (b.accuracy ?? -1) - (a.accuracy ?? -1),
  },
  attempts: {
    label: '答题数',
    compare: (a, b) => b.attemptCount - a.attemptCount,
  },
}

function displayName(s) {
  return s.name || `未命名学生（${String(s.learnerId).slice(0, 8)}）`
}

function pct(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return `${Math.round(v * 100)}%`
}

function accuracyLevel(v) {
  if (v === null || v === undefined) return 'none'
  if (v >= 0.8) return 'good'
  if (v >= 0.6) return 'mid'
  return 'bad'
}

function formatTime(utc) {
  if (!utc) return '—'
  const d = new Date(String(utc).replace(' ', 'T') + 'Z')
  if (Number.isNaN(d.getTime())) return utc
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function TeacherPage() {
  const [token, setToken] = useState(getTeacherToken())
  const [password, setPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [loggingIn, setLoggingIn] = useState(false)

  const handleLogin = async (e) => {
    e.preventDefault()
    const pwd = password.trim()
    if (!pwd) return
    setLoggingIn(true)
    setLoginError('')
    try {
      const { token: next } = await teacherApi.login(pwd)
      setTeacherToken(next)
      setToken(next)
      setPassword('')
    } catch (err) {
      setLoginError(err.message || '登录失败')
    } finally {
      setLoggingIn(false)
    }
  }

  const handleUnauthorized = useCallback(() => {
    setTeacherToken('')
    setToken('')
  }, [])

  if (!token) {
    return (
      <div className="teacher-page teacher-login">
        <form className="teacher-login__card" onSubmit={handleLogin}>
          <h1 className="teacher-login__title">解剖智学 · 教师学情看板</h1>
          <p className="teacher-login__sub">请输入教师口令</p>
          <input
            className="teacher-login__input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="教师口令"
            autoFocus
          />
          {loginError && <div className="teacher-login__error">{loginError}</div>}
          <button className="teacher-btn teacher-btn--primary" type="submit" disabled={loggingIn || !password.trim()}>
            {loggingIn ? '验证中…' : '进入看板'}
          </button>
        </form>
      </div>
    )
  }

  return <TeacherDashboard onUnauthorized={handleUnauthorized} />
}

function TeacherDashboard({ onUnauthorized }) {
  const [overview, setOverview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [keyword, setKeyword] = useState('')
  const [sortKey, setSortKey] = useState('lastActive')
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const selectedRef = useRef(null)
  selectedRef.current = selectedId

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const data = await teacherApi.overview()
      setOverview(data)
      setError('')
    } catch (err) {
      if (err.status === 401) return onUnauthorized()
      if (!silent) setError(err.message || '加载失败')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [onUnauthorized])

  const loadDetail = useCallback(async (id, silent = false) => {
    if (!id) return
    if (!silent) {
      setDetailLoading(true)
      setDetail(null)
      setDetailError('')
    }
    try {
      const data = await teacherApi.student(id)
      if (selectedRef.current === id) {
        setDetail(data)
        setDetailError('')
      }
    } catch (err) {
      if (err.status === 401) return onUnauthorized()
      if (!silent && selectedRef.current === id) setDetailError(err.message || '加载失败')
    } finally {
      if (!silent) setDetailLoading(false)
    }
  }, [onUnauthorized])

  useEffect(() => { loadOverview() }, [loadOverview])

  useEffect(() => {
    if (selectedId) loadDetail(selectedId)
  }, [selectedId, loadDetail])

  // 每 30 秒静默刷新当前视图
  useEffect(() => {
    const timer = setInterval(() => {
      if (selectedRef.current) loadDetail(selectedRef.current, true)
      else loadOverview(true)
    }, 30000)
    return () => clearInterval(timer)
  }, [loadDetail, loadOverview])

  const students = useMemo(() => {
    const list = overview?.students || []
    const kw = keyword.trim().toLowerCase()
    const filtered = kw ? list.filter((s) => displayName(s).toLowerCase().includes(kw)) : list
    return [...filtered].sort(SORTS[sortKey].compare)
  }, [overview, keyword, sortKey])

  const refresh = () => {
    if (selectedId) loadDetail(selectedId)
    else loadOverview()
  }

  if (selectedId) {
    return (
      <div className="teacher-page">
        <div className="teacher-topbar">
          <button className="teacher-btn" onClick={() => { setSelectedId(null); setDetail(null) }}>← 返回学生列表</button>
          <div className="teacher-topbar__actions">
            <button className="teacher-btn" onClick={refresh}>刷新</button>
            <button className="teacher-btn teacher-btn--ghost" onClick={onUnauthorized}>退出</button>
          </div>
        </div>
        <StudentDetail detail={detail} loading={detailLoading} error={detailError} onRetry={refresh} />
      </div>
    )
  }

  return (
    <div className="teacher-page">
      <div className="teacher-topbar">
        <h1 className="teacher-title">教师学情看板</h1>
        <div className="teacher-topbar__actions">
          <button className="teacher-btn" onClick={refresh}>刷新</button>
          <button className="teacher-btn teacher-btn--ghost" onClick={onUnauthorized}>退出</button>
        </div>
      </div>

      {error && (
        <div className="teacher-error">
          {error}
          <button className="teacher-btn" onClick={refresh}>重试</button>
        </div>
      )}
      {loading && !overview && <div className="teacher-empty">加载中…</div>}

      {overview && (
        <>
          <div className="teacher-summary">
            <SummaryCard label="学生数" value={overview.summary.studentCount} />
            <SummaryCard label="总答题数" value={overview.summary.totalAttempts} />
            <SummaryCard label="平均正确率" value={pct(overview.summary.overallAccuracy)} level={accuracyLevel(overview.summary.overallAccuracy)} />
            <SummaryCard label="今日活跃" value={overview.summary.activeToday} />
          </div>

          <div className="teacher-toolbar">
            <input
              className="teacher-search"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索学生姓名"
            />
            <div className="teacher-sorts">
              {Object.entries(SORTS).map(([key, s]) => (
                <button
                  key={key}
                  className={`teacher-chip${sortKey === key ? ' is-active' : ''}`}
                  onClick={() => setSortKey(key)}
                >
                  按{s.label}
                </button>
              ))}
            </div>
          </div>

          {students.length === 0 ? (
            <div className="teacher-empty">{keyword.trim() ? '没有匹配的学生' : '暂无学生数据'}</div>
          ) : (
            <div className="teacher-table-wrap">
              <table className="teacher-table">
                <thead>
                  <tr>
                    <th>姓名</th>
                    <th onClick={() => setSortKey('attempts')}>答题数{sortKey === 'attempts' ? ' ↓' : ''}</th>
                    <th onClick={() => setSortKey('accuracy')}>正确率{sortKey === 'accuracy' ? ' ↓' : ''}</th>
                    <th>错题数</th>
                    <th onClick={() => setSortKey('lastActive')}>最近活跃{sortKey === 'lastActive' ? ' ↓' : ''}</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.learnerId} onClick={() => setSelectedId(s.learnerId)}>
                      <td>{displayName(s)}</td>
                      <td>{s.attemptCount}</td>
                      <td className={`acc acc--${accuracyLevel(s.accuracy)}`}>{pct(s.accuracy)}</td>
                      <td>{s.errorCount}</td>
                      <td>{formatTime(s.lastActiveAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function SummaryCard({ label, value, level }) {
  return (
    <div className="teacher-card">
      <div className="teacher-card__label">{label}</div>
      <div className={`teacher-card__value${level ? ` acc--${level}` : ''}`}>{value}</div>
    </div>
  )
}

function StudentDetail({ detail, loading, error, onRetry }) {
  if (loading && !detail) return <div className="teacher-empty">加载中…</div>
  if (error && !detail) {
    return (
      <div className="teacher-error">
        {error}
        <button className="teacher-btn" onClick={onRetry}>重试</button>
      </div>
    )
  }
  if (!detail) return null

  const { student, units, recentAttempts, errors } = detail
  return (
    <>
      <div className="teacher-detail-head">
        <h2 className="teacher-title">{displayName(student)}</h2>
        <span className="teacher-muted">最近活跃：{formatTime(student.lastActiveAt)}</span>
      </div>

      <section className="teacher-section">
        <h3 className="teacher-section__title">各小节掌握情况</h3>
        {units.length === 0 ? (
          <div className="teacher-empty">还没有答题记录</div>
        ) : (
          <div className="teacher-units">
            {units.map((u) => (
              <div key={u.unitId} className="teacher-unit">
                <div className="teacher-unit__head">
                  <span className="teacher-unit__title">{u.title}</span>
                  <span className={`acc acc--${accuracyLevel(u.accuracy)}`}>{pct(u.accuracy)} · {u.attemptCount} 题</span>
                </div>
                <div className="teacher-bar">
                  <div
                    className={`teacher-bar__fill acc-bg--${accuracyLevel(u.accuracy)}`}
                    style={{ width: `${Math.round((u.accuracy ?? 0) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="teacher-section">
        <h3 className="teacher-section__title">错题明细（{errors.length}）</h3>
        {errors.length === 0 ? (
          <div className="teacher-empty">暂无错题</div>
        ) : (
          <ul className="teacher-errors">
            {errors.map((e) => (
              <li key={e.id} className="teacher-error-item">
                <div className="teacher-error-item__q">{e.question}</div>
                <div className="teacher-error-item__meta">
                  <span>{e.unitTitle}</span>
                  <span className="acc--bad">学生答案：{e.userAnswer || '未作答'}</span>
                  <span className="acc--good">正确答案：{e.correctAnswer}</span>
                  <span>复习 {e.reviewCount} 次</span>
                  <span>{formatTime(e.createdAt)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="teacher-section">
        <h3 className="teacher-section__title">最近答题记录</h3>
        {recentAttempts.length === 0 ? (
          <div className="teacher-empty">暂无答题记录</div>
        ) : (
          <ul className="teacher-attempts">
            {recentAttempts.map((a, idx) => (
              <li key={`${a.questionId}-${a.createdAt}-${idx}`} className="teacher-attempt">
                <span>{a.unitTitle}</span>
                <span>{a.questionId}</span>
                <span className={a.correct ? 'acc--good' : 'acc--bad'}>{a.correct ? '正确' : '错误'}</span>
                <span>{formatTime(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
```

- [ ] **Step 3: 创建 `client/src/features/teacher/TeacherPage.css`**

```css
/* 教师学情看板 — 桌面端为主，沿用 global tokens */
.teacher-page {
  width: 100%;
  max-width: 1080px;
  margin: 0 auto;
  padding: var(--space-lg) var(--space-md) var(--space-2xl);
  min-height: 100dvh;
}

.teacher-btn {
  font-family: inherit;
  font-size: var(--text-sm);
  color: var(--color-text-primary);
  background: var(--color-bg-card);
  border: 1px solid var(--color-bg-warm-deep);
  border-radius: var(--radius-sm);
  padding: 6px 14px;
  cursor: pointer;
  transition: opacity var(--duration-fast) var(--ease-out);
}

.teacher-btn:hover { opacity: 0.8; }
.teacher-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.teacher-btn--primary {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: var(--color-text-on-primary);
  font-weight: var(--weight-medium);
  padding: 10px 16px;
  border-radius: var(--radius-md);
}

.teacher-btn--ghost {
  background: transparent;
  color: var(--color-text-secondary);
}

/* — 登录 — */
.teacher-login {
  display: flex;
  align-items: center;
  justify-content: center;
  max-width: none;
}

.teacher-login__card {
  width: 100%;
  max-width: 380px;
  background: var(--color-bg-card);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-md);
  padding: var(--space-xl) var(--space-lg);
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.teacher-login__title { font-size: var(--text-xl); text-align: center; }
.teacher-login__sub { font-size: var(--text-sm); color: var(--color-text-secondary); text-align: center; }

.teacher-login__input {
  font-family: inherit;
  font-size: var(--text-base);
  color: var(--color-text-primary);
  background: var(--color-bg-warm);
  border: 1px solid var(--color-bg-warm-deep);
  border-radius: var(--radius-md);
  padding: 10px 12px;
  outline: none;
}

.teacher-login__input:focus { border-color: var(--color-primary); }
.teacher-login__error { font-size: var(--text-sm); color: var(--color-error); text-align: center; }

/* — 顶栏 — */
.teacher-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  margin-bottom: var(--space-lg);
}

.teacher-topbar__actions { display: flex; gap: var(--space-sm); }
.teacher-title { font-size: var(--text-xl); }
.teacher-muted { font-size: var(--text-sm); color: var(--color-text-secondary); }

/* — 汇总卡 — */
.teacher-summary {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--space-md);
  margin-bottom: var(--space-lg);
}

.teacher-card {
  background: var(--color-bg-card);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  padding: var(--space-md);
}

.teacher-card__label { font-size: var(--text-xs); color: var(--color-text-secondary); margin-bottom: var(--space-xs); }
.teacher-card__value { font-size: var(--text-2xl); font-weight: var(--weight-semibold); }

/* — 工具条 — */
.teacher-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-md);
  margin-bottom: var(--space-md);
  flex-wrap: wrap;
}

.teacher-search {
  font-family: inherit;
  font-size: var(--text-sm);
  color: var(--color-text-primary);
  background: var(--color-bg-card);
  border: 1px solid var(--color-bg-warm-deep);
  border-radius: var(--radius-sm);
  padding: 8px 12px;
  min-width: 200px;
  outline: none;
}

.teacher-search:focus { border-color: var(--color-primary); }
.teacher-sorts { display: flex; gap: var(--space-sm); flex-wrap: wrap; }

.teacher-chip {
  font-family: inherit;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  background: var(--color-bg-card);
  border: 1px solid var(--color-bg-warm-deep);
  border-radius: var(--radius-full);
  padding: 4px 12px;
  cursor: pointer;
}

.teacher-chip.is-active {
  color: var(--color-text-on-primary);
  background: var(--color-primary);
  border-color: var(--color-primary);
}

/* — 学生表 — */
.teacher-table-wrap {
  background: var(--color-bg-card);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  overflow-x: auto;
}

.teacher-table { width: 100%; border-collapse: collapse; font-size: var(--text-sm); }

.teacher-table th {
  text-align: left;
  font-weight: var(--weight-medium);
  color: var(--color-text-secondary);
  padding: 12px var(--space-md);
  border-bottom: 1px solid var(--color-bg-warm-deep);
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}

.teacher-table th:first-child,
.teacher-table th:nth-child(4) { cursor: default; }

.teacher-table td {
  padding: 12px var(--space-md);
  border-bottom: 1px solid var(--color-bg-warm-deep);
  white-space: nowrap;
}

.teacher-table tbody tr { cursor: pointer; transition: background var(--duration-fast) var(--ease-out); }
.teacher-table tbody tr:hover { background: var(--color-primary-ghost); }
.teacher-table tbody tr:last-child td { border-bottom: none; }

/* — 正确率配色 — */
.acc--good { color: var(--color-primary-dark); font-weight: var(--weight-medium); }
.acc--mid { color: #c79a3a; font-weight: var(--weight-medium); }
.acc--bad { color: var(--color-error); font-weight: var(--weight-medium); }
.acc--none { color: var(--color-text-secondary); }
.acc-bg--good { background: var(--color-primary); }
.acc-bg--mid { background: var(--color-warning); }
.acc-bg--bad { background: var(--color-error); }
.acc-bg--none { background: var(--color-locked); }

/* — 详情 — */
.teacher-detail-head {
  display: flex;
  align-items: baseline;
  gap: var(--space-md);
  margin-bottom: var(--space-lg);
  flex-wrap: wrap;
}

.teacher-section { margin-bottom: var(--space-xl); }
.teacher-section__title { font-size: var(--text-lg); margin-bottom: var(--space-md); }

.teacher-units { display: flex; flex-direction: column; gap: var(--space-md); }

.teacher-unit {
  background: var(--color-bg-card);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  padding: var(--space-md);
}

.teacher-unit__head { display: flex; justify-content: space-between; gap: var(--space-md); margin-bottom: var(--space-sm); }

.teacher-bar {
  height: 8px;
  background: var(--color-bg-warm-deep);
  border-radius: var(--radius-full);
  overflow: hidden;
}

.teacher-bar__fill { height: 100%; border-radius: var(--radius-full); transition: width var(--duration-normal) var(--ease-out); }

.teacher-errors,
.teacher-attempts { list-style: none; display: flex; flex-direction: column; gap: var(--space-sm); }

.teacher-error-item {
  background: var(--color-bg-card);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  padding: var(--space-md);
}

.teacher-error-item__q { font-size: var(--text-sm); font-weight: var(--weight-medium); margin-bottom: var(--space-sm); }

.teacher-error-item__meta,
.teacher-attempt {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-sm) var(--space-md);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.teacher-attempt {
  background: var(--color-bg-card);
  border-radius: var(--radius-sm);
  padding: 8px 12px;
}

.teacher-empty {
  text-align: center;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  padding: var(--space-lg) 0;
}

.teacher-error {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  color: var(--color-error);
  font-size: var(--text-sm);
  margin-bottom: var(--space-md);
}

@media (max-width: 720px) {
  .teacher-summary { grid-template-columns: repeat(2, 1fr); }
}
```

- [ ] **Step 4: 重构 `App.jsx` 路由（`/teacher` 独立于学生端外壳）**

把 `client/src/App.jsx` 整体改为（保留 Task 2 的启动同步逻辑）：

```jsx
import { useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import HomePage from './features/home/HomePage'
import StudyPage from './features/study/StudyPage'
import PortraitPage from './features/portrait/PortraitPage'
import ErrorBookPage from './features/errorbook/ErrorBookPage'
import TeacherPage from './features/teacher/TeacherPage'
import NavBar from './components/NavBar/NavBar'
import useProgressStore from './stores/progressStore'
import useUserStore from './stores/userStore'
import { learnerApi } from './utils/api'

function StudentShell() {
  return (
    <div className="app-shell">
      <div className="app-content">
        <Routes>
          <Route index element={<HomePage />} />
          <Route path="study/:unitId/:subId" element={<StudyPage />} />
          <Route path="portrait" element={<PortraitPage />} />
          <Route path="errorbook" element={<ErrorBookPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
      <NavBar />
    </div>
  )
}

export default function App() {
  // 启动时合并加载新系统单元（内置运动系统不受影响）
  useEffect(() => {
    useProgressStore.getState().loadUnits()
    const storedName = useUserStore.getState().name
    if (storedName) learnerApi.syncProfile(storedName).catch(() => {})
    else learnerApi.ping().catch(() => {})
  }, [])

  return (
    <Routes>
      <Route path="/teacher/*" element={<TeacherPage />} />
      <Route path="/*" element={<StudentShell />} />
    </Routes>
  )
}
```

- [ ] **Step 5: 构建 + 接口测试回归**

Run: `npm run build`
Expected: 构建成功，`client/dist` 更新。
Run: `node --test scripts/api-teacher.test.mjs`
Expected: 7 个测试全部 PASS。

- [ ] **Step 6: 提交**

```bash
git add client/src/utils/teacherApi.js client/src/features/teacher/TeacherPage.jsx client/src/features/teacher/TeacherPage.css client/src/App.jsx
git commit -m "feat(client): 教师学情看板页面 /teacher 与独立布局"
```

---

### Task 7: 端到端验证 + 测试脚本登记

**Files:**
- Create: `scripts/teacher.e2e.mjs`
- Modify: `package.json`（`test` 脚本加入 `scripts/api-teacher.test.mjs`）

- [ ] **Step 1: 创建 `scripts/teacher.e2e.mjs`**

```js
/**
 * 教师学情看板端到端检查（Playwright）
 * 自己拉起已构建的单服务（临时数据库），验证 /teacher 登录 → 总览 → 学生详情。
 * 前置：已执行 npm run build 生成 client/dist
 * 运行：node scripts/teacher.e2e.mjs
 */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const PASSWORD = 'e2e-teacher-secret'
const port = 4400 + Math.floor(Math.random() * 300)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anatomy-teacher-e2e-'))

const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(port), DB_PATH: path.join(dir, 'e2e.db'), TEACHER_PASSWORD: PASSWORD },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let logs = ''
child.stdout.on('data', (d) => { logs += d })
child.stderr.on('data', (d) => { logs += d })

const base = `http://127.0.0.1:${port}`
let failed = 0
function check(cond, msg, extra = '') {
  if (cond) console.log(`PASS  ${msg}`)
  else { failed++; console.error(`FAIL  ${msg}${extra ? ` — ${extra}` : ''}`) }
}

async function waitReady() {
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) return
    } catch { /* 等待启动 */ }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`服务启动超时：\n${logs}`)
}

let browser
try {
  await waitReady()

  // 造数据：张三答错一份测验，李四只上报名字
  const learnerA = `e2e-a-${Date.now()}`
  const learnerB = `e2e-b-${Date.now()}`
  const profile = (id, name) => fetch(`${base}/api/learner/profile`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Learner-Id': id },
    body: JSON.stringify({ name }),
  })
  await profile(learnerA, '张三')
  await profile(learnerB, '李四')

  const quizRes = await fetch(
    `${base}/api/quiz/digestive-overview?subsection=${encodeURIComponent('消化系统总论')}&subId=sub-dig-01`,
    { headers: { 'X-Learner-Id': learnerA } },
  )
  const quiz = await quizRes.json()
  const answers = {}
  for (const q of quiz.questions) answers[q.id] = 'WRONG_ANSWER'
  await fetch(`${base}/api/quiz/digestive-overview/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Learner-Id': learnerA },
    body: JSON.stringify({ answers, questionIds: quiz.questions.map((q) => q.id) }),
  })

  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(String(e)))

  await page.goto(`${base}/teacher`, { waitUntil: 'networkidle' })
  check(await page.locator('.teacher-login__card').isVisible(), '打开 /teacher 显示口令界面')

  await page.fill('.teacher-login__input', 'wrong-password')
  await page.click('.teacher-btn--primary')
  await page.waitForSelector('.teacher-login__error')
  check((await page.textContent('.teacher-login__error')).includes('不正确'), '错误口令给出提示')

  await page.fill('.teacher-login__input', PASSWORD)
  await page.click('.teacher-btn--primary')
  await page.waitForSelector('.teacher-table')
  const tableText = await page.textContent('.teacher-table')
  check(tableText.includes('张三'), '总览表格显示学生张三')
  check(tableText.includes('李四'), '总览表格显示学生李四')
  check((await page.locator('.teacher-summary').textContent()).includes('学生数'), '汇总卡片显示')

  await page.locator('.teacher-table tbody tr', { hasText: '张三' }).click()
  await page.waitForSelector('.teacher-detail-head')
  const detailText = await page.textContent('.teacher-page')
  check(detailText.includes('各小节掌握情况'), '进入学生详情')
  check(detailText.includes('错题明细'), '详情包含错题明细')
  check(detailText.includes('最近答题记录'), '详情包含答题记录')

  check(pageErrors.length === 0, '页面无 JS 报错', pageErrors.join('; '))

  fs.mkdirSync(path.join(ROOT, '_screenshots'), { recursive: true })
  await page.screenshot({ path: path.join(ROOT, '_screenshots', 'teacher-e2e.png'), fullPage: true })
} catch (err) {
  failed++
  console.error('FAIL  运行异常 —', err.message)
} finally {
  await browser?.close()
  child.kill()
  await new Promise((r) => setTimeout(r, 200))
  fs.rmSync(dir, { recursive: true, force: true })
}

if (failed) { console.error(`\n${failed} 项失败`); process.exit(1) }
console.log('\n全部通过')
```

- [ ] **Step 2: 运行端到端脚本**

Run: `node scripts/teacher.e2e.mjs`
Expected: 所有 PASS，最后输出 `全部通过`，生成 `_screenshots/teacher-e2e.png`。
（若 chromium 未安装：先 `npx playwright install chromium`；若仍无法运行，改用本地 `TEACHER_PASSWORD=xxx npm start` 后浏览器手工走一遍流程，并在回复里如实说明。）

- [ ] **Step 3: 把接口测试加入 `npm test`**

`package.json` 的 `test` 脚本里，在 `scripts/api-isolation.test.mjs` 之后插入 `scripts/api-teacher.test.mjs`：

```
... scripts/api-integrity.test.mjs scripts/api-isolation.test.mjs scripts/api-teacher.test.mjs scripts/content-quality.test.mjs ...
```

- [ ] **Step 4: 提交**

```bash
git add scripts/teacher.e2e.mjs package.json
git commit -m "test: 教师看板端到端脚本并登记接口测试"
```

---

### Task 8: 推送与上线（需要用户提供口令和 SSH 后再执行）

**Files:** 无代码改动；仅操作服务器。

- [ ] **Step 1: 推送到 GitHub**

Run: `git push origin master`
Expected: 推送成功。

- [ ] **Step 2: 询问用户**

向用户确认：
- `TEACHER_PASSWORD` 口令明文（由用户提供）
- SSH 登录方式（用户说可以给 SSH）

- [ ] **Step 3: 服务器更新**

登录服务器后（REPO_DIR 以线上实际部署为准，脚本默认 `/opt/anatomy`）：

```bash
cd /opt/anatomy
git pull
# 在 server/.env 末尾追加（若已有则替换）：
# TEACHER_PASSWORD=<用户提供的口令>
# 注意不要把口令打印到日志或聊天记录里
npm install --prefix server   # 若 server 无新依赖可跳过
npm run build
pm2 restart anatomy
pm2 logs anatomy --lines 20 --nostream
```

- [ ] **Step 4: 线上验证**

```bash
curl -s http://47.100.193.49:3002/api/health
# 期望 {"status":"ok","version":"2.0.0"}
curl -s -o /dev/null -w "%{http_code}\n" http://47.100.193.49:3002/teacher
# 期望 200
curl -s -X POST http://47.100.193.49:3002/api/teacher/login -H "Content-Type: application/json" -d '{"password":"wrong"}'
# 期望 401
```

再用正确口令登录一次拿 token、请求 `/api/teacher/overview` 返回 200（不要把口令写进任何提交的文件）。最后让用户在浏览器打开 `http://47.100.193.49:3002/teacher` 目视确认。

---

## 自检记录

- 设计文档各节均对应任务：姓名绑定（Task 1-2）、鉴权（Task 3）、overview（Task 4）、学生详情（Task 5）、页面（Task 6）、测试与端到端（Task 1-5、7）、部署（Task 8）。
- 字段名一致性：`learnerId / name / attemptCount / correctCount / accuracy / errorCount / lastActiveAt`、`summary.{studentCount,totalAttempts,overallAccuracy,activeToday}`、详情 `student / units / recentAttempts / errors` 与设计文档一致。
- 接口错误码：400（空姓名/缺 learnerId/非法 learnerId）、401（未登录/口令错）、403（未配置口令）、404（无此学生）、429（频繁失败）均有用例。
