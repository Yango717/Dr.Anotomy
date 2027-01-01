import { Router } from 'express'
import crypto from 'node:crypto'
import { buildRegistry } from '../services/contentRegistry.js'
import { getCatalog, STEP_LABELS } from '../services/subsectionCatalog.js'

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
    const learnerRows = queryRows(db, 'SELECT learner_id, name, last_seen_at, streak_days FROM learners')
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
    const progressStats = queryRows(db, `
      SELECT learner_id,
             SUM(CASE WHEN step = 'complete' THEN 1 ELSE 0 END) AS completed,
             MAX(updated_at) AS last_progress_at
      FROM learner_progress
      WHERE learner_id <> 'anonymous'
      GROUP BY learner_id
    `)
    const currentRows = queryRows(db, `
      SELECT p.learner_id, p.sub_id, p.step, p.updated_at
      FROM learner_progress p
      WHERE p.learner_id <> 'anonymous' AND p.step <> 'complete'
        AND p.updated_at = (
          SELECT MAX(q.updated_at) FROM learner_progress q
          WHERE q.learner_id = p.learner_id AND q.step <> 'complete'
        )
      ORDER BY p.sub_id DESC
    `)

    const byId = new Map()
    const ensure = (id) => {
      if (!byId.has(id)) {
        byId.set(id, {
          learnerId: id, name: '', attemptCount: 0, correctCount: 0, errorCount: 0,
          lastSeenAt: null, lastAttemptAt: null,
          progressCompleted: 0, lastProgressAt: null, streakDays: 0, currentStudy: null,
        })
      }
      return byId.get(id)
    }
    learnerRows.forEach((r) => {
      if (r.learner_id === 'anonymous') return
      const s = ensure(r.learner_id)
      s.name = r.name || ''
      s.lastSeenAt = r.last_seen_at || null
      s.streakDays = Number(r.streak_days) || 0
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
    progressStats.forEach((r) => {
      const s = ensure(r.learner_id)
      s.progressCompleted = Number(r.completed) || 0
      s.lastProgressAt = r.last_progress_at || null
    })
    const { map: subMap } = getCatalog()
    const totalSubsections = subMap.size
    const seenCurrent = new Set()
    currentRows.forEach((r) => {
      if (seenCurrent.has(r.learner_id)) return
      seenCurrent.add(r.learner_id)
      const info = subMap.get(r.sub_id)
      ensure(r.learner_id).currentStudy = {
        subId: r.sub_id,
        title: info?.title || r.sub_id,
        unitTitle: info?.unitTitle || info?.unitId || r.sub_id,
        step: r.step,
        stepLabel: STEP_LABELS[r.step] || r.step,
        updatedAt: r.updated_at,
      }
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
        progressCompleted: s.progressCompleted,
        progressTotal: totalSubsections,
        progressPercent: totalSubsections > 0 ? Math.round((s.progressCompleted / totalSubsections) * 100) : 0,
        lastProgressAt: s.lastProgressAt,
        streakDays: s.streakDays,
        currentStudy: s.currentStudy,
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

const LEARNER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
// 运动系统内置单元不在 buildRegistry().byUnit 里，回退到中文标题
const LEGACY_UNIT_TITLES = new Map([['bone', '骨学'], ['muscle', '肌学']])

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
    const unitTitle = (unitId) => reg.byUnit[unitId]?.title || LEGACY_UNIT_TITLES.get(unitId) || unitId
    const lastSeen = learnerRows[0]?.last_seen_at || null
    const lastAttempt = recentRows[0]?.created_at || null
    const lastActiveAt = [lastSeen, lastAttempt].filter(Boolean).sort().pop() || null

    res.set('Cache-Control', 'no-store')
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

export default router
