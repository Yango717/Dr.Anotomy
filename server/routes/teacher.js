import { Router } from 'express'
import crypto from 'node:crypto'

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

export default router
