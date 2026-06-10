import { Router } from 'express'

const router = Router()

// GET /api/progress — 获取所有章节进度
router.get('/', (req, res) => {
  try {
    const db = req.db
    const rows = db.exec(`SELECT unit_id, phase, flashcard_done, atlas_done, quiz_score, error_count FROM unit_progress`)
    const result = {}
    if (rows.length) {
      for (const row of rows[0].values) {
        result[row[0]] = {
          phase: row[1],
          flashcardDone: row[2],
          atlasDone: row[3],
          quizScore: row[4],
          errorCount: row[5],
        }
      }
    }
    res.json(result)
  } catch (err) {
    console.error('Progress get error:', err)
    res.status(500).json({ message: '获取进度失败' })
  }
})

// PUT /api/progress/:unitId/phase — 更新章节阶段
router.put('/:unitId/phase', (req, res) => {
  try {
    const { unitId } = req.params
    const { phase } = req.body
    if (!phase) return res.status(400).json({ message: 'phase 参数必填' })

    const db = req.db
    db.run(`UPDATE unit_progress SET phase = ?, updated_at = datetime('now') WHERE unit_id = ?`, [phase, unitId])
    db.save()

    res.json({ success: true, unitId, phase })
  } catch (err) {
    console.error('Progress update error:', err)
    res.status(500).json({ message: '更新进度失败' })
  }
})

export default router
