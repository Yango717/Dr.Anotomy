import { Router } from 'express'
import crypto from 'node:crypto'
import { buildRegistry } from '../services/contentRegistry.js'

const router = Router()

const TOKEN_MESSAGE = 'teacher-session-v1'
// 登录失败限流：同一 IP 连续失败 5 次后锁定 60 秒
const MAX_FAILS = 5
const LOCK_MS = 60 * 1000
// 超过这个时间未再失败的记录可清理，避免 Map 随 IP 无限增长
const FAIL_WINDOW_MS = 10 * 60 * 1000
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

function pruneFailState(now) {
  for (const [ip, s] of failState) {
    if ((!s.lockedUntil || s.lockedUntil <= now) && now - s.lastFailAt > FAIL_WINDOW_MS) {
      failState.delete(ip)
    }
  }
}

function recordFailure(ip, now) {
  if (failState.size > 500) pruneFailState(now)
  const state = failState.get(ip) || { fails: 0, lockedUntil: 0, lastFailAt: 0 }
  if (state.lockedUntil && state.lockedUntil <= now) {
    state.fails = 0
    state.lockedUntil = 0
  }
  state.fails += 1
  state.lastFailAt = now
  if (state.fails >= MAX_FAILS) state.lockedUntil = now + LOCK_MS
  failState.set(ip, state)
}

function queryRows(db, sql, params = []) {
  const stmt = db.prepare(sql)
  try {
    stmt.bind(params)
    const rows = []
    while (stmt.step()) rows.push(stmt.getAsObject())
    return rows
  } finally {
    stmt.free()
  }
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

  const raw = req.body?.password
  const input = typeof raw === 'string' ? raw : ''
  if (!input || !safeEqual(input, password)) {
    recordFailure(ip, now)
    return res.status(401).json({ message: '口令不正确' })
  }

  failState.delete(ip)
  res.set('Cache-Control', 'no-store')
  res.json({ token: signToken(password) })
})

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

    res.set('Cache-Control', 'no-store')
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

export default router
