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
