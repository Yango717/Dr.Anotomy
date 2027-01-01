/**
 * 教师学情看板接口测试（node --test）
 * 测试自己拉起独立服务进程 + 临时数据库，不依赖也不污染正在运行的 dev/线上数据库。
 * 运行：node --test scripts/api-teacher.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getSubsectionMap, getUnitTotals, getTotalSubsections } from '../server/services/subsectionCatalog.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const PASSWORD = 'test-secret'

// 用服务端自己的 sql.js 依赖直接读临时数据库，验证数据真的落盘
const require = createRequire(path.join(ROOT, 'server', 'package.json'))
const initSqlJs = require('sql.js')
let sqlJsPromise
function loadSqlJs() {
  if (!sqlJsPromise) sqlJsPromise = initSqlJs()
  return sqlJsPromise
}

async function readLearnerRow(dbPath, learnerId) {
  const SQL = await loadSqlJs()
  const db = new SQL.Database(fs.readFileSync(dbPath))
  try {
    const stmt = db.prepare('SELECT learner_id, name, last_seen_at FROM learners WHERE learner_id = ?')
    stmt.bind([learnerId])
    const row = stmt.step() ? stmt.getAsObject() : null
    stmt.free()
    return row
  } finally {
    db.close()
  }
}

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
    dbPath,
    async stop() {
      child.kill()
      let timer
      const exited = once(child, 'exit')
      const timeout = new Promise((resolve) => { timer = setTimeout(resolve, 3000) })
      await Promise.race([exited, timeout])
      clearTimeout(timer)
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

  // 空姓名 400，且不落库
  let r = await jsonRequest(`${server.base}/api/learner/profile`, {
    method: 'PUT', body: { name: '   ' }, headers: { 'X-Learner-Id': id },
  })
  assert.equal(r.status, 400)
  assert.equal(await readLearnerRow(server.dbPath, id), null, '空姓名不应写入 learners')

  // 正常保存 200，数据库里能读到整理后的姓名和 last_seen_at
  r = await jsonRequest(`${server.base}/api/learner/profile`, {
    method: 'PUT', body: { name: '  张三  ' }, headers: { 'X-Learner-Id': id },
  })
  assert.equal(r.status, 200)
  assert.equal(r.data.name, '张三')
  let row = await readLearnerRow(server.dbPath, id)
  assert.ok(row, '保存姓名后 learners 应有对应行')
  assert.equal(row.name, '张三')
  assert.ok(row.last_seen_at, '保存姓名后 last_seen_at 应非空')

  // 再次上报改名：走 ON CONFLICT 更新分支
  r = await jsonRequest(`${server.base}/api/learner/profile`, {
    method: 'PUT', body: { name: '张三丰' }, headers: { 'X-Learner-Id': id },
  })
  assert.equal(r.status, 200)
  assert.equal(r.data.name, '张三丰')
  row = await readLearnerRow(server.dbPath, id)
  assert.equal(row.name, '张三丰')
  assert.ok(row.last_seen_at)

  // 缺 learnerId 400
  r = await jsonRequest(`${server.base}/api/learner/profile`, {
    method: 'PUT', body: { name: '李四' },
  })
  assert.equal(r.status, 400)

  // 非字符串姓名按空姓名处理，且不覆盖已有姓名
  r = await jsonRequest(`${server.base}/api/learner/profile`, {
    method: 'PUT', body: { name: 123 }, headers: { 'X-Learner-Id': id },
  })
  assert.equal(r.status, 400)
  row = await readLearnerRow(server.dbPath, id)
  assert.equal(row.name, '张三丰')

  // ping 不覆盖姓名，last_seen_at 仍非空
  r = await jsonRequest(`${server.base}/api/learner/ping`, {
    method: 'POST', headers: { 'X-Learner-Id': id },
  })
  assert.equal(r.status, 200)
  row = await readLearnerRow(server.dbPath, id)
  assert.ok(row, 'ping 后 learners 行仍应存在')
  assert.equal(row.name, '张三丰', 'ping 不应覆盖已保存的姓名')
  assert.ok(row.last_seen_at, 'ping 后 last_seen_at 应非空')

  // 首次 ping 的新 learner：行不存在时应插入，name 为空
  const pingId = `stu-ping-${Date.now()}`
  r = await jsonRequest(`${server.base}/api/learner/ping`, {
    method: 'POST', headers: { 'X-Learner-Id': pingId },
  })
  assert.equal(r.status, 200)
  const pingRow = await readLearnerRow(server.dbPath, pingId)
  assert.ok(pingRow, '首次 ping 应创建 learners 行')
  assert.equal(pingRow.name, '')
  assert.ok(pingRow.last_seen_at)

  // 没有 learnerId 的 ping 不落库也不报错
  r = await jsonRequest(`${server.base}/api/learner/ping`, { method: 'POST' })
  assert.equal(r.status, 200)

  // 无 learnerId 的请求都不应产生 anonymous 行
  assert.equal(await readLearnerRow(server.dbPath, 'anonymous'), null)
})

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

test('登录成功后失败计数清零（再输错不会立刻被限流）', async () => {
  const s = await startTestServer()
  try {
    for (let i = 0; i < 4; i++) {
      const r = await jsonRequest(`${s.base}/api/teacher/login`, { method: 'POST', body: { password: `wrong-${i}` } })
      assert.equal(r.status, 401)
    }
    let r = await jsonRequest(`${s.base}/api/teacher/login`, { method: 'POST', body: { password: PASSWORD } })
    assert.equal(r.status, 200)
    r = await jsonRequest(`${s.base}/api/teacher/login`, { method: 'POST', body: { password: 'wrong-again' } })
    assert.equal(r.status, 401)
    r = await jsonRequest(`${s.base}/api/teacher/login`, { method: 'POST', body: { password: 'wrong-again-2' } })
    assert.equal(r.status, 401)
  } finally {
    await s.stop()
  }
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

test('未配置 TEACHER_PASSWORD 时 overview 返回 403', async () => {
  const s = await startTestServer({ TEACHER_PASSWORD: '' })
  try {
    const r = await jsonRequest(`${s.base}/api/teacher/overview`, { headers: { Authorization: 'Bearer anything' } })
    assert.equal(r.status, 403)
  } finally {
    await s.stop()
  }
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

test('overview 活跃日期取 last_seen 与答题较新者，且只出现在错题本的学生也计入', async () => {
  const stamp = Date.now()
  const oldSeen = `old-seen-${stamp}`
  const errOnly = `err-only-${stamp}`
  const mixed = `mixed-${stamp}`
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anatomy-teacher-seed-'))
  const dbPath = path.join(dir, 'seeded.db')

  // 用与服务端相同的表结构预置临时数据库
  const SQL = await loadSqlJs()
  const db = new SQL.Database()
  let exported
  try {
    db.run(`
      CREATE TABLE IF NOT EXISTS learners (
        learner_id   TEXT PRIMARY KEY,
        name         TEXT NOT NULL DEFAULT '',
        created_at   TEXT DEFAULT (datetime('now')),
        last_seen_at TEXT DEFAULT (datetime('now'))
      )
    `)
    db.run(`
      CREATE TABLE IF NOT EXISTS quiz_attempts (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        learner_id TEXT NOT NULL DEFAULT 'anonymous',
        unit_id    TEXT NOT NULL,
        question_id TEXT NOT NULL,
        user_answer  TEXT,
        correct      INTEGER DEFAULT 0,
        created_at   TEXT DEFAULT (datetime('now'))
      )
    `)
    db.run(`
      CREATE TABLE IF NOT EXISTS error_book (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        learner_id   TEXT NOT NULL DEFAULT 'anonymous',
        unit_id      TEXT NOT NULL,
        question_id  TEXT NOT NULL,
        question     TEXT NOT NULL,
        user_answer  TEXT,
        correct_answer TEXT,
        review_count   INTEGER DEFAULT 0,
        next_review    TEXT,
        created_at     TEXT DEFAULT (datetime('now'))
      )
    `)

    // 只有旧活跃时间、没有答题
    db.run(`INSERT INTO learners (learner_id, name, last_seen_at) VALUES (?, ?, datetime('now', '-2 days'))`, [oldSeen, '旧学生'])
    // 只有错题本记录，没有 learners 行也没有答题
    db.run(`
      INSERT INTO error_book (learner_id, unit_id, question_id, question, user_answer, correct_answer)
      VALUES (?, 'digestive-overview', 'q-x', '测试题', 'A', 'B')
    `, [errOnly])
    // 旧的 last_seen + 今天的新答题 → 活跃时间应取新答题
    db.run(`INSERT INTO learners (learner_id, name, last_seen_at) VALUES (?, '', datetime('now', '-3 days'))`, [mixed])
    db.run(`
      INSERT INTO quiz_attempts (learner_id, unit_id, question_id, user_answer, correct)
      VALUES (?, 'digestive-overview', 'q-y', 'B', 1)
    `, [mixed])
    exported = db.export()
  } finally {
    db.close()
  }
  fs.writeFileSync(dbPath, Buffer.from(exported))

  const s = await startTestServer({ DB_PATH: dbPath })
  try {
    const lr = await jsonRequest(`${s.base}/api/teacher/login`, { method: 'POST', body: { password: PASSWORD } })
    assert.equal(lr.status, 200)
    const r = await jsonRequest(`${s.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${lr.data.token}` } })
    assert.equal(r.status, 200)
    const { summary, students } = r.data

    assert.deepEqual(summary, { studentCount: 3, totalAttempts: 1, overallAccuracy: 1, activeToday: 1 })

    const m = students.find((x) => x.learnerId === mixed)
    assert.equal(m.attemptCount, 1)
    assert.equal(m.accuracy, 1)
    assert.ok(m.lastActiveAt)
    assert.equal(students[0].learnerId, mixed, '今天有答题的学生排最前')

    const o = students.find((x) => x.learnerId === oldSeen)
    assert.equal(o.name, '旧学生')
    assert.equal(o.attemptCount, 0)
    assert.equal(o.accuracy, null)
    assert.equal(o.errorCount, 0)
    assert.ok(o.lastActiveAt)

    const e = students.find((x) => x.learnerId === errOnly)
    assert.equal(e.name, '')
    assert.equal(e.attemptCount, 0)
    assert.equal(e.accuracy, null)
    assert.equal(e.errorCount, 1)
    assert.equal(e.lastActiveAt, null)
    assert.equal(students[students.length - 1].learnerId, errOnly, '无活跃时间的排最后')
    assert.ok(students.indexOf(o) < students.indexOf(e))
  } finally {
    await s.stop()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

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
  assert.ok(result.total > 0)

  let r = await jsonRequest(`${server.base}/api/teacher/students/${a}`, { headers })
  assert.equal(r.status, 200)
  assert.equal(r.data.student.name, '王五')
  assert.equal(r.data.units.length, 1)
  assert.equal(r.data.units[0].unitId, 'digestive-overview')
  assert.equal(r.data.units[0].title, '消化系统总论')
  assert.equal(r.data.units[0].attemptCount, result.total)
  assert.equal(r.data.units[0].accuracy, result.correct / result.total)
  assert.equal(r.data.errors.length, result.wrong.length)
  assert.ok(r.data.errors[0].question)
  assert.ok(r.data.errors[0].correctAnswer)
  assert.equal(r.data.errors[0].unitTitle, '消化系统总论')
  assert.equal(r.data.recentAttempts.length, Math.min(20, result.total))
  assert.equal(r.data.recentAttempts[0].unitTitle, '消化系统总论')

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

test('学生详情：运动系统内置单元回退中文标题（bone→骨学、muscle→肌学）', async () => {
  const learnerId = `legacy-bone-${Date.now()}`
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anatomy-teacher-legacy-'))
  const dbPath = path.join(dir, 'seeded.db')

  const SQL = await loadSqlJs()
  const db = new SQL.Database()
  let exported
  try {
    db.run(`
      CREATE TABLE IF NOT EXISTS learners (
        learner_id   TEXT PRIMARY KEY,
        name         TEXT NOT NULL DEFAULT '',
        created_at   TEXT DEFAULT (datetime('now')),
        last_seen_at TEXT DEFAULT (datetime('now'))
      )
    `)
    db.run(`
      CREATE TABLE IF NOT EXISTS quiz_attempts (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        learner_id TEXT NOT NULL DEFAULT 'anonymous',
        unit_id    TEXT NOT NULL,
        question_id TEXT NOT NULL,
        user_answer  TEXT,
        correct      INTEGER DEFAULT 0,
        created_at   TEXT DEFAULT (datetime('now'))
      )
    `)
    db.run(`
      CREATE TABLE IF NOT EXISTS error_book (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        learner_id   TEXT NOT NULL DEFAULT 'anonymous',
        unit_id      TEXT NOT NULL,
        question_id  TEXT NOT NULL,
        question     TEXT NOT NULL,
        user_answer  TEXT,
        correct_answer TEXT,
        review_count   INTEGER DEFAULT 0,
        next_review    TEXT,
        created_at     TEXT DEFAULT (datetime('now'))
      )
    `)

    db.run(`INSERT INTO learners (learner_id, name) VALUES (?, ?)`, [learnerId, '老学生'])
    db.run(`
      INSERT INTO quiz_attempts (learner_id, unit_id, question_id, user_answer, correct)
      VALUES (?, 'bone', 'bone-q-1', 'A', 1)
    `, [learnerId])
    db.run(`
      INSERT INTO error_book (learner_id, unit_id, question_id, question, user_answer, correct_answer)
      VALUES (?, 'muscle', 'muscle-q-1', '肌学测试题', 'A', 'B')
    `, [learnerId])
    exported = db.export()
  } finally {
    db.close()
  }
  fs.writeFileSync(dbPath, Buffer.from(exported))

  const s = await startTestServer({ DB_PATH: dbPath })
  try {
    const lr = await jsonRequest(`${s.base}/api/teacher/login`, { method: 'POST', body: { password: PASSWORD } })
    assert.equal(lr.status, 200)
    const r = await jsonRequest(`${s.base}/api/teacher/students/${learnerId}`, {
      headers: { Authorization: `Bearer ${lr.data.token}` },
    })
    assert.equal(r.status, 200)
    assert.equal(r.data.student.name, '老学生')
    assert.equal(r.data.units.length, 1)
    assert.equal(r.data.units[0].unitId, 'bone')
    assert.equal(r.data.units[0].title, '骨学')
    assert.equal(r.data.recentAttempts.length, 1)
    assert.equal(r.data.recentAttempts[0].unitTitle, '骨学')
    assert.equal(r.data.errors.length, 1)
    assert.equal(r.data.errors[0].unitTitle, '肌学')
  } finally {
    await s.stop()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ——— 学习进度上报 ———
async function readProgressRows(dbPath, learnerId) {
  const SQL = await loadSqlJs()
  const db = new SQL.Database(fs.readFileSync(dbPath))
  try {
    const stmt = db.prepare('SELECT sub_id, step, flashcard_done, quiz_score, updated_at FROM learner_progress WHERE learner_id = ? ORDER BY sub_id')
    stmt.bind([learnerId])
    const rows = []
    while (stmt.step()) rows.push(stmt.getAsObject())
    stmt.free()
    const metaStmt = db.prepare('SELECT streak_days, last_study_date, points FROM learners WHERE learner_id = ?')
    metaStmt.bind([learnerId])
    const meta = metaStmt.step() ? metaStmt.getAsObject() : null
    metaStmt.free()
    return { rows, meta }
  } finally {
    db.close()
  }
}

test('进度上报校验：匿名 400、items 非数组 400、非法 id 跳过、非法 step 归一、数值截断', async () => {
  const id = `stu-prog-val-${Date.now()}`
  const put = (body, learnerId = id) => jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT', body, headers: learnerId ? { 'X-Learner-Id': learnerId } : {},
  })

  let r = await put({ items: [] }, null)
  assert.equal(r.status, 400)
  r = await put({ items: 'nope' })
  assert.equal(r.status, 400)

  r = await put({
    items: [
      { id: 'bad id!', step: 'atlas', flashcardDone: 1, quizScore: null },
      { id: 'sub-01-01', step: 'weird-step', flashcardDone: -5, quizScore: 999 },
      { id: 'sub-01-02', step: 'quiz', flashcardDone: 99999, quizScore: 'abc' },
      null,
    ],
    streakDays: -1,
    lastStudyDate: 'not-a-date',
    points: -100,
  })
  assert.equal(r.status, 200)
  assert.equal(r.data.changed, 2)

  const { rows, meta } = await readProgressRows(server.dbPath, id)
  assert.equal(rows.length, 2)
  const first = rows.find((x) => x.sub_id === 'sub-01-01')
  assert.equal(first.step, 'flashcard')
  assert.equal(first.flashcard_done, 0)
  assert.equal(first.quiz_score, 100)
  const second = rows.find((x) => x.sub_id === 'sub-01-02')
  assert.equal(second.step, 'quiz')
  assert.equal(second.flashcard_done, 9999)
  assert.equal(second.quiz_score, null)
  assert.equal(Number(meta.streak_days), 0)
  assert.equal(meta.last_study_date, null)
  assert.equal(Number(meta.points), 0)
})

test('进度同步：初始条目不入库、无变化不更新时间、修改更新、重置删除', async () => {
  const id = `stu-prog-sync-${Date.now()}`
  const put = (body) => jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT', body, headers: { 'X-Learner-Id': id },
  })

  const snapshot1 = {
    items: [
      { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 100 },
      { id: 'sub-dig-01', step: 'atlas', flashcardDone: 3, quizScore: null },
      { id: 'sub-02-01', step: 'flashcard', flashcardDone: 0, quizScore: null },
    ],
    streakDays: 3,
    lastStudyDate: '2027-01-01',
    points: 120,
  }
  let r = await put(snapshot1)
  assert.equal(r.status, 200)
  assert.equal(r.data.changed, 3) // 2 条进度 + 元数据整体变更计 1（初始条目不落库也不计变更）

  let db1 = await readProgressRows(server.dbPath, id)
  assert.deepEqual(db1.rows.map((x) => x.sub_id), ['sub-01-01', 'sub-dig-01'])
  assert.equal(Number(db1.meta.streak_days), 3)
  assert.equal(db1.meta.last_study_date, '2027-01-01')
  assert.equal(Number(db1.meta.points), 120)
  const updatedBefore = db1.rows.find((x) => x.sub_id === 'sub-01-01').updated_at

  // 相同快照：无任何变更
  r = await put(snapshot1)
  assert.equal(r.data.changed, 0)
  const db2 = await readProgressRows(server.dbPath, id)
  assert.equal(db2.rows.find((x) => x.sub_id === 'sub-01-01').updated_at, updatedBefore)

  // 修改一条 + 把 sub-dig-01 重置回初始 → 删除
  r = await put({
    ...snapshot1,
    items: [
      { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 80 },
      { id: 'sub-dig-01', step: 'flashcard', flashcardDone: 0, quizScore: null },
    ],
  })
  assert.equal(r.status, 200)
  assert.equal(r.data.changed, 2)
  const db3 = await readProgressRows(server.dbPath, id)
  assert.deepEqual(db3.rows.map((x) => x.sub_id), ['sub-01-01'])
  assert.equal(db3.rows[0].quiz_score, 80)
})

test('进度元数据：部分上报不清空已有元数据，非法日期忽略，lastStudyDate: null 显式清空', async () => {
  const id = `stu-prog-meta-${Date.now()}`
  const put = (body) => jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT', body, headers: { 'X-Learner-Id': id },
  })
  const items = [{ id: 'sub-01-01', step: 'quiz', flashcardDone: 2, quizScore: 85 }]

  let r = await put({ items, streakDays: 3, lastStudyDate: '2027-01-01', points: 120 })
  assert.equal(r.status, 200)
  assert.equal(r.data.changed, 2) // 1 条进度 + 元数据

  // 不带任何元数据字段：不得清空/改写已有值
  r = await put({ items })
  assert.equal(r.status, 200)
  assert.equal(r.data.changed, 0)
  let d = await readProgressRows(server.dbPath, id)
  assert.equal(Number(d.meta.streak_days), 3)
  assert.equal(Number(d.meta.points), 120)
  assert.equal(d.meta.last_study_date, '2027-01-01')

  // 格式对但日历上不存在的日期（2027-99-99）忽略，保留原值
  r = await put({ items, lastStudyDate: '2027-99-99' })
  assert.equal(r.status, 200)
  assert.equal(r.data.changed, 0)
  d = await readProgressRows(server.dbPath, id)
  assert.equal(d.meta.last_study_date, '2027-01-01')

  // 显式 null 清空日期（计 1 次变更），其余元数据不受影响
  r = await put({ items, lastStudyDate: null })
  assert.equal(r.status, 200)
  assert.equal(r.data.changed, 1)
  d = await readProgressRows(server.dbPath, id)
  assert.equal(d.meta.last_study_date, null)
  assert.equal(Number(d.meta.streak_days), 3)
  assert.equal(Number(d.meta.points), 120)
})

test('进度上报：items 超过 500 条返回 400 且不落库', async () => {
  const id = `stu-prog-limit-${Date.now()}`
  const items = Array.from({ length: 501 }, (_, i) => ({ id: `sub-x-${i}`, step: 'atlas', flashcardDone: 1, quizScore: null }))
  const r = await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT', body: { items }, headers: { 'X-Learner-Id': id },
  })
  assert.equal(r.status, 400)
  const d = await readProgressRows(server.dbPath, id)
  assert.equal(d.rows.length, 0)
  assert.equal(d.meta, null)
})

test('进度隔离：学生 X 与 Y 的快照互不影响', async () => {
  const x = `stu-prog-iso-x-${Date.now()}`
  const y = `stu-prog-iso-y-${Date.now()}`
  const put = (learnerId, body) => jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT', body, headers: { 'X-Learner-Id': learnerId },
  })

  let r = await put(x, {
    items: [{ id: 'sub-01-01', step: 'complete', flashcardDone: 4, quizScore: 90 }],
    streakDays: 5, lastStudyDate: '2027-01-02', points: 200,
  })
  assert.equal(r.status, 200)
  r = await put(y, {
    items: [{ id: 'sub-02-01', step: 'atlas', flashcardDone: 1, quizScore: null }],
    streakDays: 1, lastStudyDate: '2027-01-01', points: 10,
  })
  assert.equal(r.status, 200)

  // X 重置自己的条目（且不带元数据）不影响 Y，也不清空 X 自己的元数据
  r = await put(x, { items: [{ id: 'sub-01-01', step: 'flashcard', flashcardDone: 0, quizScore: null }] })
  assert.equal(r.status, 200)
  assert.equal(r.data.changed, 1)

  const dx = await readProgressRows(server.dbPath, x)
  const dy = await readProgressRows(server.dbPath, y)
  assert.equal(dx.rows.length, 0)
  assert.equal(Number(dx.meta.streak_days), 5)
  assert.equal(Number(dx.meta.points), 200)
  assert.equal(dx.meta.last_study_date, '2027-01-02')
  assert.deepEqual(dy.rows.map((row) => row.sub_id), ['sub-02-01'])
  assert.equal(dy.rows[0].step, 'atlas')
  assert.equal(Number(dy.meta.streak_days), 1)
  assert.equal(Number(dy.meta.points), 10)
  assert.equal(dy.meta.last_study_date, '2027-01-01')
})

test('小节目录：总数 137、内置单元 31/16、与前端 progressStore 内置小节标题一致', () => {
  assert.equal(getTotalSubsections(), 137)
  const map = getSubsectionMap()
  assert.equal(map.size, 137)
  const totals = getUnitTotals()
  assert.equal(totals.get('bone').total, 31)
  assert.equal(totals.get('bone').title, '骨学')
  assert.equal(totals.get('muscle').total, 16)
  assert.equal(totals.get('muscle').title, '肌学')

  // 漂移守卫：服务端内置 47 条与客户端 progressStore.js 的 BONE/MUSCLE_SUBSECTIONS 完全一致
  const storeSrc = fs.readFileSync(path.join(ROOT, 'client', 'src', 'stores', 'progressStore.js'), 'utf-8')
  const clientLegacy = new Map()
  for (const m of storeSrc.matchAll(/\{\s*id:\s*'((?:sub-01|sub-02)-[^']+)',\s*title:\s*'([^']+)'/g)) {
    clientLegacy.set(m[1], m[2])
  }
  assert.equal(clientLegacy.size, 47)
  const serverLegacy = new Map()
  for (const [subId, info] of map) {
    if (subId.startsWith('sub-01-') || subId.startsWith('sub-02-')) serverLegacy.set(subId, info.title)
  }
  assert.deepEqual([...serverLegacy.entries()].sort(), [...clientLegacy.entries()].sort())

  // 新系统小节目录来自 contentRegistry
  assert.equal(map.get('sub-dig-01').unitId, 'digestive-overview')
  assert.equal(map.get('sub-dig-01').unitTitle, '消化系统总论')
  assert.equal(totals.get('digestive-overview').total, 6)
})

test('overview 包含学习进度：完成数、总数 137、百分比、当前学习与连续天数', async () => {
  const stamp = Date.now()
  const id = `stu-prog-ov-${stamp}`
  const token = await login()
  const headers = { Authorization: `Bearer ${token}`, 'X-Learner-Id': id }

  let r = await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '钱七' }, headers })
  assert.equal(r.status, 200)
  r = await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT',
    headers,
    body: {
      items: [
        { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 100 },
        { id: 'sub-01-02', step: 'complete', flashcardDone: 5, quizScore: 90 },
        { id: 'sub-dig-01', step: 'atlas', flashcardDone: 6, quizScore: null },
      ],
      streakDays: 4,
      lastStudyDate: '2027-01-01',
      points: 66,
    },
  })
  assert.equal(r.status, 200)

  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(r.status, 200)
  const s = r.data.students.find((x) => x.learnerId === id)
  assert.equal(s.progressCompleted, 2)
  assert.equal(s.progressTotal, 137)
  assert.equal(s.progressPercent, Math.round((2 / 137) * 100))
  assert.ok(s.lastProgressAt)
  assert.equal(s.streakDays, 4)
  assert.equal(s.currentStudy.subId, 'sub-dig-01')
  assert.equal(s.currentStudy.title, '消化系统的组成与功能')
  assert.equal(s.currentStudy.unitTitle, '消化系统总论')
  assert.equal(s.currentStudy.step, 'atlas')
  assert.equal(s.currentStudy.stepLabel, '图谱闪卡')

  // 没有进度的学生也有默认值
  const idle = `stu-prog-ov-idle-${stamp}`
  r = await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '无进度' }, headers: { Authorization: `Bearer ${token}`, 'X-Learner-Id': idle } })
  assert.equal(r.status, 200)
  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${token}` } })
  const si = r.data.students.find((x) => x.learnerId === idle)
  assert.equal(si.progressCompleted, 0)
  assert.equal(si.progressTotal, 137)
  assert.equal(si.progressPercent, 0)
  assert.equal(si.lastProgressAt, null)
  assert.equal(si.streakDays, 0)
  assert.equal(si.currentStudy, null)
})

test('只有进度记录的学生也出现在 overview 列表', async () => {
  const id = `stu-prog-only-${Date.now()}`
  let r = await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT',
    headers: { 'X-Learner-Id': id },
    body: { items: [{ id: 'sub-02-01', step: 'quiz', flashcardDone: 3, quizScore: 50 }] },
  })
  assert.equal(r.status, 200)
  const token = await login()
  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${token}` } })
  const s = r.data.students.find((x) => x.learnerId === id)
  assert.ok(s, '应出现在学生列表中')
  assert.equal(s.name, '')
  assert.equal(s.progressCompleted, 0)
  assert.equal(s.progressPercent, 0)
  assert.equal(s.currentStudy.subId, 'sub-02-01')
  assert.equal(s.currentStudy.title, '骨骼肌的构造与分类')
  assert.equal(s.currentStudy.unitTitle, '肌学')
})

test('overview 进度只统计小节目录内的完成条目：未知小节 ID 不计入', async () => {
  const stamp = Date.now()
  const id = `stu-prog-unknown-${stamp}`
  const token = await login()
  let r = await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT',
    headers: { 'X-Learner-Id': id },
    body: {
      items: [
        { id: 'ghost-1', step: 'complete', flashcardDone: 1, quizScore: null },
        { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 100 },
      ],
    },
  })
  assert.equal(r.status, 200)
  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(r.status, 200)
  const s = r.data.students.find((x) => x.learnerId === id)
  assert.equal(s.progressCompleted, 1)
  assert.equal(s.progressTotal, 137)
  assert.equal(s.progressPercent, Math.round((1 / 137) * 100))
})

test('overview 当前学习同一秒并列时按 sub_id DESC 取第一条', async () => {
  const stamp = Date.now()
  const id = `stu-prog-tie-${stamp}`
  const token = await login()
  let r = await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT',
    headers: { 'X-Learner-Id': id },
    body: {
      items: [
        { id: 'sub-01-01', step: 'atlas', flashcardDone: 1, quizScore: null },
        { id: 'sub-02-01', step: 'quiz', flashcardDone: 2, quizScore: 50 },
      ],
    },
  })
  assert.equal(r.status, 200)
  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(r.status, 200)
  const s = r.data.students.find((x) => x.learnerId === id)
  assert.equal(s.currentStudy.subId, 'sub-02-01')
  assert.equal(s.currentStudy.step, 'quiz')
  assert.equal(s.currentStudy.stepLabel, '章节测验')
})

test('overview 只有已完成条目的学生：有进度时间但没有当前学习', async () => {
  const stamp = Date.now()
  const id = `stu-prog-done-${stamp}`
  const token = await login()
  let r = await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT',
    headers: { 'X-Learner-Id': id },
    body: { items: [{ id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 100 }] },
  })
  assert.equal(r.status, 200)
  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(r.status, 200)
  const s = r.data.students.find((x) => x.learnerId === id)
  assert.equal(s.progressCompleted, 1)
  assert.equal(s.progressPercent, Math.round((1 / 137) * 100))
  assert.match(s.lastProgressAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  assert.equal(s.currentStudy, null)
})

test('overview 目录外小节的当前学习标题回退为 subId 与 unitId', async () => {
  const stamp = Date.now()
  const id = `stu-prog-legacy-${stamp}`
  const token = await login()
  let r = await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT',
    headers: { 'X-Learner-Id': id },
    body: { items: [{ id: 'legacy-x', step: 'atlas', flashcardDone: 1, quizScore: null }] },
  })
  assert.equal(r.status, 200)
  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(r.status, 200)
  const s = r.data.students.find((x) => x.learnerId === id)
  assert.equal(s.progressCompleted, 0)
  assert.equal(s.progressPercent, 0)
  assert.equal(s.currentStudy.subId, 'legacy-x')
  assert.equal(s.currentStudy.title, 'legacy-x')
  assert.equal(s.currentStudy.unitTitle, 'legacy-x')
  assert.equal(s.currentStudy.step, 'atlas')
  assert.equal(s.currentStudy.stepLabel, '图谱闪卡')
})

test('学生详情 progress：总体统计、内置/注册表单元标题与总数、当前学习、隔离', async () => {
  const stamp = Date.now()
  const a = `stu-prog-detail-a-${stamp}`
  const b = `stu-prog-detail-b-${stamp}`
  const token = await login()
  const auth = { Authorization: `Bearer ${token}` }

  await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '孙八' }, headers: { ...auth, 'X-Learner-Id': a } })
  await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '周九' }, headers: { ...auth, 'X-Learner-Id': b } })
  let r = await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT',
    headers: { ...auth, 'X-Learner-Id': a },
    body: {
      items: [
        { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 100 },
        { id: 'sub-01-02', step: 'drill', flashcardDone: 4, quizScore: 80 },
        { id: 'sub-dig-01', step: 'complete', flashcardDone: 6, quizScore: 90 },
      ],
      streakDays: 2,
      lastStudyDate: '2027-01-01',
      points: 45,
    },
  })
  assert.equal(r.status, 200)

  r = await jsonRequest(`${server.base}/api/teacher/students/${a}`, { headers: auth })
  assert.equal(r.status, 200)
  const p = r.data.progress
  assert.equal(p.completed, 2)
  assert.equal(p.total, 137)
  assert.equal(p.percent, Math.min(100, Math.round((2 / 137) * 100)))
  assert.ok(p.lastProgressAt)
  assert.equal(p.streakDays, 2)
  assert.equal(p.lastStudyDate, '2027-01-01')
  assert.equal(p.points, 45)
  assert.ok(p.currentStudy)
  assert.equal(p.currentStudy.subId, 'sub-01-02')
  assert.equal(p.currentStudy.stepLabel, '刷题巩固')

  assert.equal(p.units.length, 2)
  const bone = p.units.find((u) => u.unitId === 'bone')
  assert.equal(bone.title, '骨学')
  assert.equal(bone.completed, 1)
  assert.equal(bone.total, 31)
  assert.equal(bone.subsections.length, 2)
  assert.equal(bone.subsections[0].subId, 'sub-01-02')
  assert.equal(bone.subsections[0].stepLabel, '刷题巩固')
  assert.equal(bone.subsections[0].flashcardDone, 4)
  assert.equal(bone.subsections[0].quizScore, 80)
  assert.equal(bone.subsections[1].subId, 'sub-01-01')
  const dig = p.units.find((u) => u.unitId === 'digestive-overview')
  assert.equal(dig.title, '消化系统总论')
  assert.equal(dig.total, 6)
  assert.equal(dig.completed, 1)
  assert.equal(dig.subsections[0].title, '消化系统的组成与功能')
  assert.equal(dig.subsections[0].quizScore, 90)
  assert.equal(p.units[0].completed, 1)

  // 隔离：B 没有进度
  r = await jsonRequest(`${server.base}/api/teacher/students/${b}`, { headers: auth })
  assert.equal(r.status, 200)
  assert.equal(r.data.progress.completed, 0)
  assert.equal(r.data.progress.units.length, 0)
  assert.equal(r.data.progress.currentStudy, null)
})

test('只有进度记录的学生详情返回 200（非 404）', async () => {
  const id = `stu-prog-only-detail-${Date.now()}`
  await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT',
    headers: { 'X-Learner-Id': id },
    body: { items: [{ id: 'sub-02-01', step: 'atlas', flashcardDone: 2, quizScore: null }] },
  })
  const token = await login()
  const r = await jsonRequest(`${server.base}/api/teacher/students/${id}`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(r.status, 200)
  assert.equal(r.data.progress.units.length, 1)
  assert.equal(r.data.progress.units[0].unitId, 'muscle')
  assert.equal(r.data.progress.units[0].title, '肌学')
  assert.equal(r.data.progress.units[0].total, 16)
})
