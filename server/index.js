import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { initDB } from './db/database.js'
import aiRoutes from './routes/ai.js'
import progressRoutes from './routes/progress.js'
import quizRoutes from './routes/quiz.js'
import errorBookRoutes from './routes/errorbook.js'
import contentRoutes from './routes/content.js'
import ttsRoutes from './routes/tts.js'
import sttRoutes from './routes/stt.js'

const app = express()
const PORT = process.env.PORT || 3001

// — Middleware —
app.use(cors())
app.use(express.json())

// — Init DB & attach to req —
const db = await initDB()
app.use((req, res, next) => {
  req.db = db
  next()
})

// — Routes —
app.use('/api/ai', aiRoutes)
app.use('/api/progress', progressRoutes)
app.use('/api/quiz', quizRoutes)
app.use('/api/errorbook', errorBookRoutes)
app.use('/api/content', contentRoutes)
app.use('/api/tts', ttsRoutes)
// STT 路由需要更大的 body 限制（音频 base64 可达数 MB），
// 用独立的 JSON parser 替换全局的 100kb 限制
app.use('/api/stt', (req, _res, next) => {
  // 跳过全局 parser 已解析的 body，让路由自己处理
  express.json({ limit: '5mb' })(req, _res, next)
}, sttRoutes)

// — Health —
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', version: '2.0.0' })
})

// — Start —
app.listen(PORT, () => {
  console.log(`🦴 解剖闪背 2.0 服务启动 → http://localhost:${PORT}`)
})

export default app
