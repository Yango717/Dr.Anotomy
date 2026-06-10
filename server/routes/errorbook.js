import { Router } from 'express'

const router = Router()

// GET /api/errorbook — 获取所有错题
router.get('/', (req, res) => {
  try {
    const db = req.db
    const rows = db.exec(`
      SELECT id, unit_id, question_id, question, user_answer, correct_answer, review_count, next_review, created_at
      FROM error_book
      ORDER BY created_at DESC
    `)

    const errors = []
    if (rows.length) {
      for (const row of rows[0].values) {
        errors.push({
          id: row[0],
          unitId: row[1],
          questionId: row[2],
          question: row[3],
          userAnswer: row[4],
          correctAnswer: row[5],
          reviewCount: row[6],
          nextReview: row[7],
          createdAt: row[8],
        })
      }
    }

    res.json(errors)
  } catch (err) {
    console.error('ErrorBook get error:', err)
    res.status(500).json({ message: '获取错题失败' })
  }
})

// PUT /api/errorbook/:errorId/review — 标记已复习
router.put('/:errorId/review', (req, res) => {
  try {
    const { errorId } = req.params
    const db = req.db

    // 简单间隔重复：复习次数+1，下次复习延后
    db.run(`
      UPDATE error_book
      SET review_count = review_count + 1,
          next_review = datetime('now', '+' || (review_count + 1) || ' days')
      WHERE id = ?
    `, [errorId])
    db.save()

    res.json({ success: true })
  } catch (err) {
    console.error('ErrorBook review error:', err)
    res.status(500).json({ message: '标记复习失败' })
  }
})

export default router
