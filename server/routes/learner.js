import { Router } from 'express'
import { VALID_STEPS } from '../services/subsectionCatalog.js'

const router = Router()

const PROGRESS_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

function clampInt(v, min, max) {
  const n = Number(v)
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

// YYYY-MM-DD 且为真实存在的日历日期（如 2027-99-99、2027-02-30 不合法）
function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

// 姓名整理：压缩空白、去首尾、最长 20 字符
function normalizeName(raw) {
  if (typeof raw !== 'string') return ''
  return Array.from(raw.replace(/\s+/g, ' ').trim()).slice(0, 20).join('')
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
    // 行存在且 1 分钟内刚更新过 → 不改；否则只更新 last_seen_at
    db.run(`
      UPDATE learners SET last_seen_at = datetime('now')
      WHERE learner_id = ? AND (last_seen_at IS NULL OR last_seen_at <= datetime('now', '-1 minute'))
    `, [req.learnerId])
    let modified = db.getRowsModified()
    if (modified === 0) {
      // 行不存在时插入；行已存在但刚更新过则什么都不做
      db.run(`INSERT OR IGNORE INTO learners (learner_id, name, last_seen_at) VALUES (?, '', datetime('now'))`, [req.learnerId])
      modified = db.getRowsModified()
    }
    if (modified > 0) db.save()
    res.json({ ok: true })
  } catch (err) {
    console.error('Learner ping error:', err)
    res.status(500).json({ message: '记录活跃失败' })
  }
})

// PUT /api/learner/progress — 全量进度快照（服务端只保存有进展的小节）
router.put('/progress', (req, res) => {
  try {
    if (req.learnerId === 'anonymous') return res.status(400).json({ message: '缺少 learnerId' })
    const body = req.body || {}
    if (!Array.isArray(body.items) || body.items.length > 500) {
      return res.status(400).json({ message: 'items 必须是数组且不超过 500 条' })
    }
    const db = req.db
    const learnerId = req.learnerId

    const existing = new Map()
    {
      const stmt = db.prepare('SELECT sub_id, step, flashcard_done, quiz_score FROM learner_progress WHERE learner_id = ?')
      try {
        stmt.bind([learnerId])
        while (stmt.step()) {
          const r = stmt.getAsObject()
          existing.set(r.sub_id, {
            step: r.step,
            flashcardDone: Number(r.flashcard_done) || 0,
            quizScore: r.quiz_score === null || r.quiz_score === undefined ? null : Number(r.quiz_score),
          })
        }
      } finally {
        stmt.free()
      }
    }

    let changed = 0
    const seen = new Set()
    for (const raw of body.items) {
      if (!raw || typeof raw !== 'object') continue
      if (typeof raw.id !== 'string') continue
      const id = raw.id
      if (!PROGRESS_ID_RE.test(id) || seen.has(id)) continue
      seen.add(id)

      const step = VALID_STEPS.has(raw.step) ? raw.step : 'flashcard'
      const flashcardDone = clampInt(raw.flashcardDone, 0, 9999)
      const quizScore = typeof raw.quizScore === 'number' && Number.isFinite(raw.quizScore)
        ? Math.min(100, Math.max(0, raw.quizScore))
        : null
      const isDefault = step === 'flashcard' && flashcardDone === 0 && quizScore === null
      const prev = existing.get(id)

      if (isDefault) {
        if (prev) {
          db.run('DELETE FROM learner_progress WHERE learner_id = ? AND sub_id = ?', [learnerId, id])
          changed += 1
        }
        continue
      }
      if (prev && prev.step === step && prev.flashcardDone === flashcardDone && prev.quizScore === quizScore) continue
      db.run(`
        INSERT INTO learner_progress (learner_id, sub_id, step, flashcard_done, quiz_score, updated_at)
        VALUES (?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(learner_id, sub_id) DO UPDATE SET
          step = excluded.step,
          flashcard_done = excluded.flashcard_done,
          quiz_score = excluded.quiz_score,
          updated_at = datetime('now')
      `, [learnerId, id, step, flashcardDone, quizScore])
      changed += 1
    }

    // 连续学习天数 / 最近学习日 / 积分
    db.run("INSERT OR IGNORE INTO learners (learner_id, name, last_seen_at) VALUES (?, '', datetime('now'))", [learnerId])
    const metaStmt = db.prepare('SELECT streak_days, last_study_date, points FROM learners WHERE learner_id = ?')
    let meta = null
    try {
      metaStmt.bind([learnerId])
      if (metaStmt.step()) meta = metaStmt.getAsObject()
    } finally {
      metaStmt.free()
    }
    // 部分上报（未携带某字段）保留已有元数据；lastStudyDate: null 显式清空
    const has = (k) => Object.prototype.hasOwnProperty.call(body, k)
    const nextStreak = has('streakDays') ? clampInt(body.streakDays, 0, 99999) : (Number(meta?.streak_days) || 0)
    const nextPoints = has('points') ? clampInt(body.points, 0, 10000000) : (Number(meta?.points) || 0)
    const nextDate = typeof body.lastStudyDate === 'string' && isValidDate(body.lastStudyDate)
      ? body.lastStudyDate
      : (body.lastStudyDate === null ? null : (meta?.last_study_date ?? null))
    const metaChanged = (Number(meta?.streak_days) || 0) !== nextStreak
      || (meta?.last_study_date ?? null) !== nextDate
      || (Number(meta?.points) || 0) !== nextPoints
    if (metaChanged) {
      db.run('UPDATE learners SET streak_days = ?, last_study_date = ?, points = ? WHERE learner_id = ?', [nextStreak, nextDate, nextPoints, learnerId])
      changed += 1
    }

    if (changed > 0) db.save()
    res.json({ ok: true, changed })
  } catch (err) {
    console.error('Learner progress error:', err)
    res.status(500).json({ message: '保存学习进度失败' })
  }
})

export default router
