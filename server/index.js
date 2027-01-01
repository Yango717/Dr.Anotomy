import './loadEnv.js'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import cors from 'cors'
import { initDB } from './db/database.js'
import aiRoutes from './routes/ai.js'
import progressRoutes from './routes/progress.js'
import quizRoutes from './routes/quiz.js'
import errorBookRoutes from './routes/errorbook.js'
import contentRoutes from './routes/content.js'
import learnerRoutes from './routes/learner.js'
import teacherRoutes from './routes/teacher.js'

const app = express()
const PORT = process.env.PORT || 3001

// — Middleware —
// 部署到公网时用 CORS_ORIGIN 限制来源（逗号分隔）；本地/代理模式不设置则放开
const corsOrigin = process.env.CORS_ORIGIN
app.use(cors(corsOrigin ? { origin: corsOrigin.split(',').map(s => s.trim()) } : {}))
// 教师登录限流按 req.ip 计数：除非端口已禁止直接公网访问，否则不要设置 trust proxy，
// 否则伪造的 X-Forwarded-For 可绕过按 IP 的登录限流；若前面只有本机单层反向代理，用 app.set('trust proxy', 'loopback')
// JSON body 上限 1mb（语音功能已移除）
app.use(express.json({ limit: '1mb' }))

// — Init DB & attach to req —
const db = await initDB()
app.use((req, res, next) => {
  req.db = db
  // 浏览器匿名学习 ID：隔离答题/错题/诊断数据
  const raw = String(req.get('x-learner-id') || '').trim()
  req.learnerId = /^[A-Za-z0-9_-]{1,64}$/.test(raw) ? raw : 'anonymous'
  next()
})

// — Routes —
app.use('/api/ai', aiRoutes)
app.use('/api/progress', progressRoutes)
app.use('/api/quiz', quizRoutes)
app.use('/api/errorbook', errorBookRoutes)
app.use('/api/learner', learnerRoutes)
app.use('/api/teacher', teacherRoutes)
app.use('/api/content', contentRoutes)

// — Health —
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', version: '2.0.0' })
})

// — 管理用重置：需要 RESET_TOKEN，避免公网任何人清库 ——
app.post('/api/reset', (req, res) => {
  try {
    const expected = process.env.RESET_TOKEN
    if (!expected || req.get('x-reset-token') !== expected) {
      return res.status(403).json({ ok: false, message: '重置未启用或令牌错误' })
    }
    const db = req.db
    db.run('DELETE FROM quiz_attempts WHERE learner_id = ?', [req.learnerId])
    db.run('DELETE FROM error_book WHERE learner_id = ?', [req.learnerId])
    db.run('DELETE FROM learner_progress WHERE learner_id = ?', [req.learnerId])
    db.run('DELETE FROM chat_history')
    db.run('DELETE FROM unit_progress')
    db.run("INSERT INTO unit_progress (unit_id, phase) VALUES ('bone', 'flashcard')")
    db.run("INSERT INTO unit_progress (unit_id, phase) VALUES ('muscle', 'locked')")
    db.save()
    res.json({ ok: true })
  } catch (err) {
    console.error('Reset error:', err)
    res.status(500).json({ ok: false })
  }
})

// — 单服务模式：同时托管前端构建产物 client/dist —
// 这样部署一个 Node 服务即可，前端和 API 同源，不需要 Cloudflare Pages/CORS。
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CLIENT_DIST = path.resolve(__dirname, '..', 'client', 'dist')
if (fs.existsSync(path.join(CLIENT_DIST, 'index.html'))) {
  app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }))
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next()
    res.sendFile(path.join(CLIENT_DIST, 'index.html'))
  })
  console.log(`🖥️ 单服务模式：前端静态文件 → ${CLIENT_DIST}`)
}

// — Start —
app.listen(PORT, () => {
  console.log(`🦴 解剖智学服务启动 → http://localhost:${PORT}`)
})

export default app
