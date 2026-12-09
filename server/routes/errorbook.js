import { Router } from 'express'

const router = Router()

// GET /api/errorbook — 获取所有错题
router.get('/', (req, res) => {
  try {
    const db = req.db
    const stmt = db.prepare(`
      SELECT id, unit_id, question_id, question, user_answer, correct_answer, review_count, next_review, created_at
      FROM error_book
      WHERE learner_id = ?
      ORDER BY created_at DESC
    `)
    stmt.bind([req.learnerId])

    const errors = []
    while (stmt.step()) {
      const row = stmt.getAsObject()
      errors.push({
        id: row.id,
        unitId: row.unit_id,
        questionId: row.question_id,
        question: row.question,
        userAnswer: row.user_answer,
        correctAnswer: row.correct_answer,
        reviewCount: row.review_count,
        nextReview: row.next_review,
        createdAt: row.created_at,
      })
    }
    stmt.free()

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
      WHERE id = ? AND learner_id = ?
    `, [errorId, req.learnerId])
    db.save()

    res.json({ success: true })
  } catch (err) {
    console.error('ErrorBook review error:', err)
    res.status(500).json({ message: '标记复习失败' })
  }
})

export default router
