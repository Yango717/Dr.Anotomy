import { Router } from 'express'
import { chatWithAI, generateSuggestion, analyzeErrors } from '../services/aiService.js'

const router = Router()

// POST /api/ai/chat — AI 对话
router.post('/chat', async (req, res) => {
  try {
    const { messages } = req.body
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ message: 'messages 参数必填' })
    }
    const result = await chatWithAI(messages)
    res.json(result)
  } catch (err) {
    console.error('AI chat error:', err)
    res.status(500).json({ message: 'AI 对话失败' })
  }
})

// GET /api/ai/suggestion/:unitId — 获取学习建议
router.get('/suggestion/:unitId', async (req, res) => {
  try {
    const { unitId } = req.params
    const db = req.db

    // 获取该章节所有答题记录
    const attempts = db.exec(`
      SELECT question_id, correct FROM quiz_attempts
      WHERE unit_id = ?
      ORDER BY created_at DESC LIMIT 20
    `, [unitId])

    const totalAttempts = attempts.length > 0 ? attempts[0].values.length : 0
    const wrongCount = attempts.length > 0
      ? attempts[0].values.filter(r => r[1] === 0).length
      : 0

    const chapterName = unitId === 'bone' ? '骨学与关节学' : '肌学'
    const accuracy = totalAttempts > 0 ? Math.round(((totalAttempts - wrongCount) / totalAttempts) * 100) : null

    let contextHint = ''
    if (accuracy !== null) {
      if (accuracy >= 80) contextHint = `学生答题正确率${accuracy}%，表现不错，建议鼓励并引导挑战更难内容。`
      else if (accuracy >= 50) contextHint = `学生答题正确率${accuracy}%，有进步空间，建议重点复习错题涉及的解剖结构。`
      else contextHint = `学生答题正确率${accuracy}%，需要加强基础，建议回到闪卡巩固核心概念。`
    } else {
      contextHint = '学生刚开始学习，还没有答题记录。'
    }

    const suggestion = await generateSuggestion(chapterName, contextHint)
    res.json({ suggestion })
  } catch (err) {
    console.error('AI suggestion error:', err)
    res.status(500).json({ message: '获取建议失败' })
  }
})

// POST /api/ai/analyze-errors — 错因分析
router.post('/analyze-errors', async (req, res) => {
  try {
    const { unitId, attempts } = req.body
    if (!unitId || !attempts) {
      return res.status(400).json({ message: 'unitId 和 attempts 参数必填' })
    }

    const wrongAttempts = attempts.filter(a => !a.correct)
    if (wrongAttempts.length === 0) {
      return res.json({ analysis: '本次测验全部正确，没有需要分析的错题！' })
    }

    const analysis = await analyzeErrors(unitId, wrongAttempts)
    res.json({ analysis })
  } catch (err) {
    console.error('AI analyze error:', err)
    res.status(500).json({ message: '错因分析失败' })
  }
})

// POST /api/ai/daily-plan — 生成每日学习计划
router.post('/daily-plan', async (req, res) => {
  try {
    const { totalUnits, completedUnits, remainingIds, dayNumber } = req.body

    if (!remainingIds || remainingIds.length === 0) {
      return res.json({
        plan: { text: '所有学习内容已完成！', todayTarget: [], dayNumber, totalDays: dayNumber || 1 }
      })
    }

    // 计算每日分配：建议每天 3-5 个子单元
    const remaining = remainingIds.length
    const daysLeft = Math.ceil(remaining / 4)
    const todayCount = Math.min(4, remaining)

    const prompt = `你是解剖学AI导师"妍学姐"。学生正在学习运动系统（骨学+肌学），共${totalUnits}个子单元，已完成${completedUnits}个，剩余${remaining}个。
按每天约${todayCount}个子单元的节奏，大约还需${daysLeft}天完成全部学习。

请用以下格式制定今日学习计划（不超过150字）：
1. 开头用一句话鼓励
2. 列出今日学习重点（概括性描述，不用逐条列出子单元名）
3. 结尾给一个学习小贴士

保持专业、简洁、有目标感。`

    const result = await chatWithAI(
      [{ role: 'user', content: prompt }],
      { maxTokens: 200, temperature: 0.7 }
    )

    res.json({
      plan: {
        text: result.reply,
        todayTarget: remainingIds.slice(0, todayCount),
        dayNumber: dayNumber || 1,
        totalDays: (dayNumber || 1) + daysLeft - 1,
      }
    })
  } catch (err) {
    console.error('AI daily plan error:', err)
    res.status(500).json({ message: '生成学习计划失败' })
  }
})

// POST /api/ai/study-review — 学后点评
router.post('/study-review', async (req, res) => {
  try {
    const { unitTitle, stats, remaining } = req.body

    const correctStr = stats.correctRate != null ? `测验正确率${stats.correctRate}%` : '暂无测验数据'
    const prompt = `你是解剖学AI导师"妍学姐"。学生刚完成了「${unitTitle}」的学习。
今日学习数据：完成了${stats.unitsCompleted}个子单元，${correctStr}。
全部进度：还剩${remaining}个子单元未完成。

请用3-4句话进行学习点评：
1. 肯定今日的学习表现（根据正确率给予不同程度的鼓励）
2. 指出可以改进的地方（如果有测验数据的话）
3. 告知剩余学习量和建议节奏
4. 结尾给予鼓励

保持专业、简洁、有目标感。不超过120字。`

    const result = await chatWithAI(
      [{ role: 'user', content: prompt }],
      { maxTokens: 180, temperature: 0.7 }
    )

    res.json({ review: result.reply })
  } catch (err) {
    console.error('AI study review error:', err)
    res.json({ review: '本次学习已完成，继续加油！' })
  }
})

// POST /api/ai/step-guide — 获取当前步骤的学习引导
router.post('/step-guide', async (req, res) => {
  try {
    const { unitId, subId, step, subTitle } = req.body
    if (!step || !subTitle) {
      return res.status(400).json({ message: '缺少参数' })
    }

    const chapterName = unitId === 'bone' ? '骨学' : unitId === 'muscle' ? '肌学' : '运动系统'
    const stepGuideMap = {
      flashcard: `学生正在学习「${chapterName}·${subTitle}」的知识闪卡步骤。请用1-2句话引导：告诉学生看闪卡时重点记什么，怎么高效记忆（不超过60字）。`,
      atlas: `学生正在看「${subTitle}」的解剖图谱。请用1句话引导：告诉学生看图时注意哪些结构标注（不超过50字）。`,
      quiz: `学生即将开始「${subTitle}」的测验。请用1句话鼓励并提示答题注意事项（不超过40字）。`,
      retest: `学生正在复习「${subTitle}」的错题。请用1句话鼓励学生认真复习错题（不超过40字）。`,
      drill: `学生进入「${subTitle}」的刷题巩固阶段，这是最后一步。请用1句话鼓励（不超过40字）。`,
    }

    const prompt = stepGuideMap[step]
    if (!prompt) {
      return res.json({ guide: '' })
    }

    const result = await chatWithAI(
      [{ role: 'user', content: prompt }],
      { maxTokens: 80, temperature: 0.7 }
    )
    res.json({ guide: result.reply })
  } catch (err) {
    console.error('AI step guide error:', err)
    res.json({ guide: '' })
  }
})

export default router
