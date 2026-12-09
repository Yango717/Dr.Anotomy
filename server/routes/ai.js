import { Router } from 'express'
import { chatWithAI, generateSuggestion, generateGreeting, analyzeErrors, diagnoseLearning, generateQuiz } from '../services/aiService.js'
import { searchKnowledge, toSourceMeta } from '../services/knowledgeBase.js'
import {
  formatEvidence,
  hasValidCitations,
  buildExtractiveAnswer,
  buildProfileSystemPrompt,
  isPersonalQuery,
  isRefusal,
  isSocialMessage,
} from '../services/grounding.js'

const UNIT_NAMES = {
  bone: '骨学', muscle: '肌学',
  digestive: '消化系统', respiratory: '呼吸系统',
  circulatory: '循环系统', urogenital: '泌尿生殖系统',
  nervous: '神经系统', sensory: '感觉器',
  'digestive-overview': '消化系统总论', 'digestive-esophagus-stomach': '食管与胃',
  'digestive-small-intestine': '小肠', 'digestive-large-intestine': '大肠', 'digestive-liver-pancreas': '肝与胰',
  'respiratory-overview': '呼吸系统总论', 'respiratory-larynx': '喉', 'respiratory-trachea-lung': '气管与肺', 'respiratory-pleura': '胸膜与纵隔',
  'circ-overview-heart': '心血管总论与心', 'circ-conduction-vessels': '心传导与心的血管', 'circ-arteries': '动脉', 'circ-veins': '静脉', 'circ-lymphatic': '淋巴系统',
  'urogen-urinary-kidney': '泌尿系统总论与肾', 'urogen-ureter-bladder': '输尿管与膀胱', 'urogen-male-repro': '男性生殖系统', 'urogen-female-repro': '女性生殖系统',
  'nerv-general-spinal': '神经系统总论与脊髓', 'nerv-brain': '脑', 'nerv-peripheral': '周围神经', 'nerv-autonomic': '内脏神经', 'nerv-pathways': '传导路',
  'sensory-eye': '视器', 'sensory-ear': '前庭蜗器',
  'endocrine-glands': '内分泌腺', 'endocrine-pituitary': '垂体与其他内分泌腺'
}

const router = Router()

// POST /api/ai/chat — 严格有据的 AI 对话
// 只把检索到的知识库资料交给模型；模型不引用 / 超时 / 挂了 → 退回知识库原文摘录
router.post('/chat', async (req, res) => {
  try {
    const {
      messages, userName,
      focusQuestionId, focusUnitId, focusSubId, focusSubsection,
      focusContext, focusQuestion, learnerProfileText,
    } = req.body

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ message: 'messages 参数必填' })
    }

    const lastUser = [...messages].reverse().find(m => m?.role === 'user')
    const text = String(lastUser?.content || '').trim()
    if (!text) return res.status(400).json({ message: '缺少用户问题' })

    // 社交寒暄不需要知识库
    if (isSocialMessage(text)) {
      return res.json({
        reply: `你好呀${userName ? `，${userName}` : ''}～我是妍学姐。你可以问我闪卡、习题或图谱里的解剖学问题，我只按知识库回答哦。`,
        sources: [],
        grounded: false,
        mode: 'social',
      })
    }

    const profileText = String(learnerProfileText || '').slice(0, 2000)

    // 学生问自己的学习状态/计划/薄弱点：用学习者档案回答，不强行检索解剖资料
    if (isPersonalQuery(text)) {
      if (!profileText) {
        return res.json({
          reply: '我还没有足够的学习数据。先学一个小节、做一次测验，我就能根据你的真实进度分析了。',
          sources: [],
          grounded: false,
          mode: 'profile-empty',
        })
      }
      const result = await chatWithAI(messages, {
        userName,
        system: buildProfileSystemPrompt(profileText),
      })
      return res.json({
        reply: result.ok
          ? result.reply
          : `我暂时没能整理出完整的学情，先按你的档案说：\n${profileText}`,
        sources: [],
        grounded: true,
        profileUsed: true,
        mode: 'profile',
      })
    }

    const contextText = Array.isArray(focusContext) ? focusContext.join(' ') : focusContext
    const query = [text, contextText, focusQuestion?.question, focusQuestion?.correctAnswer]
      .filter(Boolean)
      .join(' ')

    let evidence = searchKnowledge(query, {
      unitId: focusUnitId,
      subId: focusSubId,
      subsection: focusSubsection,
      questionId: focusQuestionId,
      limit: 5,
    })

    // 错题本里的题可能不在 content 中（例如 AI 生成的题），用错题记录本身作为证据
    const focusId = focusQuestion?.questionId || focusQuestionId
    if (focusQuestion && (!focusId || !evidence.some(d => d.sourceId === focusId))) {
      const synthetic = {
        type: 'quiz',
        sourceId: focusId || `errorbook-${Date.now()}`,
        unitId: focusUnitId,
        subId: focusSubId,
        section: '错题本',
        subsection: focusQuestion.subsection,
        title: focusQuestion.question || '错题',
        snippet: `题干：${focusQuestion.question || ''}\n你的答案：${focusQuestion.userAnswer || '未作答'}\n正确答案：${focusQuestion.correctAnswer || ''}`,
        text: `${focusQuestion.question || ''} ${focusQuestion.userAnswer || ''} ${focusQuestion.correctAnswer || ''}`,
        quality: 'basic',
      }
      evidence = [synthetic, ...evidence].slice(0, 5)
    }

    if (!evidence.length) {
      return res.json({
        reply: '知识库里没有找到能回答这个问题的内容。你可以换个问法，或者先学习相关小节，再来问我。',
        sources: [],
        grounded: false,
        mode: 'none',
      })
    }

    const result = await chatWithAI(messages, {
      userName,
      knowledgeText: formatEvidence(evidence),
      learnerProfileText: profileText,
    })

    let reply
    let mode
    if (!result.ok) {
      reply = buildExtractiveAnswer(evidence)
      mode = 'extractive'
    } else if (isRefusal(result.reply)) {
      reply = result.reply
      mode = 'llm-refusal'
    } else if (hasValidCitations(result.reply, evidence.length)) {
      reply = result.reply
      mode = 'llm'
    } else {
      // 模型没按规则引用 → 不用它的话，直接给知识库原文
      reply = buildExtractiveAnswer(evidence)
      mode = 'extractive'
    }

    res.json({
      reply,
      sources: evidence.map(toSourceMeta),
      grounded: true,
      mode,
    })
  } catch (err) {
    console.error('AI chat error:', err)
    res.status(500).json({ message: 'AI 对话失败' })
  }
})

// GET /api/ai/knowledge/search — 只做检索，不调用大模型（调试/评测用）
router.get('/knowledge/search', (req, res) => {
  try {
    const q = String(req.query.q || '').trim()
    if (!q) return res.status(400).json({ message: 'q 参数必填' })
    const docs = searchKnowledge(q, {
      unitId: req.query.unitId || undefined,
      subId: req.query.subId || undefined,
      subsection: req.query.subsection || undefined,
      questionId: req.query.questionId || undefined,
      limit: Number(req.query.limit) || 5,
    })
    res.json({ query: q, sources: docs.map(toSourceMeta) })
  } catch (err) {
    console.error('Knowledge search error:', err)
    res.status(500).json({ message: '知识库检索失败' })
  }
})

// POST /api/ai/greeting — 获取问候语（首次自我介绍 / 再次访问问候）
router.post('/greeting', async (req, res) => {
  try {
    const { isFirstVisit, completedUnits, totalUnits, todayStats, userName } = req.body
    const greeting = await generateGreeting({
      isFirstVisit: !!isFirstVisit,
      completedUnits: completedUnits || 0,
      totalUnits: totalUnits || 0,
      todayStats: todayStats || {},
      userName: userName || '',
    })
    res.json({ greeting })
  } catch (err) {
    console.error('AI greeting error:', err)
    res.json({ greeting: isFirstVisit ? '嗨～欢迎来到解剖智学！' : '欢迎回来～' })
  }
})

// GET /api/ai/suggestion/:unitId — 获取学习建议
router.get('/suggestion/:unitId', async (req, res) => {
  try {
    const { unitId } = req.params
    const db = req.db

    // 获取该章节所有答题记录
    // sql.js 的 exec() 不支持参数绑定，需用 prepare().bind()
    const stmt = db.prepare(`
      SELECT question_id, correct FROM quiz_attempts
      WHERE unit_id = ? AND learner_id = ?
      ORDER BY created_at DESC LIMIT 20
    `)
    stmt.bind([unitId, req.learnerId])
    const attemptRows = []
    while (stmt.step()) {
      attemptRows.push(stmt.getAsObject())
    }
    stmt.free()

    const totalAttempts = attemptRows.length
    const wrongCount = attemptRows.filter(r => !r.correct).length

    const chapterName = unitId === 'bone' ? '骨学与关节学' : (UNIT_NAMES[unitId] || '解剖学')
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

    const query = wrongAttempts.map(a => a.question || a.stem || '').join(' ')
    const evidence = searchKnowledge(query, { unitId, limit: 5 })
    if (!evidence.length) {
      return res.json({
        analysis: '知识库中没有找到这些错题对应的资料，建议先复习相关小节，再来做一次错因分析。',
        sources: [],
      })
    }

    const analysis = await analyzeErrors(unitId, wrongAttempts, {
      knowledgeText: formatEvidence(evidence),
      evidence,
    })
    res.json({ analysis, sources: evidence.map(toSourceMeta) })
  } catch (err) {
    console.error('AI analyze error:', err)
    res.status(500).json({ message: '错因分析失败' })
  }
})

// POST /api/ai/daily-plan — 生成每日学习计划
router.post('/daily-plan', async (req, res) => {
  try {
    const { totalUnits, completedUnits, remainingIds, dayNumber, weakPoints = [] } = req.body
    const weakHint = Array.isArray(weakPoints) && weakPoints.length
      ? `学生最近测验薄弱的小节：${weakPoints.join('、')}；今日计划请优先安排这些内容。`
      : ''

    if (!remainingIds || remainingIds.length === 0) {
      return res.json({
        plan: {
          text: '所有学习内容已完成！',
          planText: '所有学习内容已完成！',
          todayTarget: [],
          dayNumber,
          totalDays: dayNumber || 1,
        }
      })
    }

    // 计算每日分配：建议每天 3-5 个子单元
    const remaining = remainingIds.length
    const daysLeft = Math.ceil(remaining / 4)
    const todayCount = Math.min(4, remaining)

    const prompt = `你是解剖学AI导师"妍学姐"。学生正在学习人体解剖学课程，共${totalUnits}个子单元，已完成${completedUnits}个，剩余${remaining}个。
按每天约${todayCount}个子单元的节奏，大约还需${daysLeft}天完成全部学习。
${weakHint}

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
        planText: result.reply,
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

    const chapterName = unitId === 'bone' ? '骨学' : unitId === 'muscle' ? '肌学' : (UNIT_NAMES[unitId] || '解剖学')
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

// POST /api/ai/diagnose — 智能学习诊断（B1）
// 基于 quiz_attempts + error_book 实际答题数据生成结构化诊断
router.post('/diagnose', async (req, res) => {
  try {
    const db = req.db

    // 1) 按章节聚合答题正确率
    const units = []
    let totalAll = 0, correctAll = 0
    const aggStmt = db.prepare(`
      SELECT unit_id, COUNT(*) AS total, SUM(correct) AS correct
      FROM quiz_attempts
      WHERE learner_id = ?
      GROUP BY unit_id
    `)
    aggStmt.bind([req.learnerId])
    while (aggStmt.step()) {
      const row = aggStmt.getAsObject()
      const unitId = row.unit_id
      const total = row.total
      const correct = row.correct
      const acc = total > 0 ? Math.round((correct / total) * 100) : 0
      totalAll += total
      correctAll += correct || 0
      units.push({ id: unitId, name: UNIT_NAMES[unitId] || unitId, attempts: total, accuracy: acc })
    }
    aggStmt.free()
    const overallAccuracy = totalAll > 0 ? Math.round((correctAll / totalAll) * 100) : null

    // 2) 近期错题
    const recentWrong = []
    const wrongStmt = db.prepare(`
      SELECT question, user_answer, correct_answer
      FROM error_book
      WHERE learner_id = ?
      ORDER BY created_at DESC LIMIT 8
    `)
    wrongStmt.bind([req.learnerId])
    while (wrongStmt.step()) {
      const row = wrongStmt.getAsObject()
      recentWrong.push({ question: row.question, userAnswer: row.user_answer, correctAnswer: row.correct_answer })
    }
    wrongStmt.free()

    // 3) AI 诊断
    const diag = await diagnoseLearning({ units, overallAccuracy, recentWrong })

    // 4) 计算最薄弱章节（用于"去复习"按钮）
    let weakestUnit = null
    const withData = units.filter(u => u.attempts > 0)
    if (withData.length) {
      weakestUnit = withData.reduce((min, u) => (u.accuracy < min.accuracy ? u : min), withData[0]).id
    }

    res.json({
      ...diag,
      units,
      overallAccuracy,
      weakestUnit,
    })
  } catch (err) {
    console.error('AI diagnose error:', err)
    res.status(500).json({ message: '学习诊断失败' })
  }
})

// POST /api/ai/generate-quiz — AI 自主出题（B2，严格有据）
// 每题必须引用知识库原文；模型出不了有据的题时，退回知识库已有选择题。
router.post('/generate-quiz', async (req, res) => {
  try {
    const { topic, weakPoints, count, unitId } = req.body
    const t = topic || '运动系统'
    const wp = Array.isArray(weakPoints) ? weakPoints : []
    const n = Math.min(Math.max(Number(count) || 3, 1), 5)

    const evidence = searchKnowledge([t, ...wp].join(' '), { unitId, limit: 8 })
    if (!evidence.length) {
      return res.json({
        questions: [],
        topic: t,
        mode: 'none',
        message: '知识库里没有找到可出题的内容。',
      })
    }

    const questions = await generateQuiz({
      topic: t,
      weakPoints: wp,
      count: n,
      knowledgeText: formatEvidence(evidence),
      evidenceDocs: evidence,
    })

    if (questions.length) {
      return res.json({
        questions: questions.map(q => ({
          ...q,
          sources: q.sourceIndex ? [toSourceMeta(evidence[q.sourceIndex - 1])] : [],
        })),
        topic: t,
        mode: 'llm',
      })
    }

    // 回退：从知识库已有选择题里抽题（仍然有据可查）
    const existing = evidence
      .filter(d => d.type === 'quiz' && d.data && ['multiple_choice', 'multi_select'].includes(d.data.type))
      .slice(0, n)
    const fallback = existing.map(d => ({
      id: d.sourceId,
      type: d.data.type === 'multi_select' ? 'multi' : 'choice',
      stem: d.data.stem,
      options: d.data.options,
      answer: d.data.answer,
      explanation: d.data.explanation || '',
      sources: [toSourceMeta(d)],
      fromKnowledgeBase: true,
    }))

    if (fallback.length) {
      return res.json({ questions: fallback, topic: t, mode: 'kb' })
    }

    res.json({
      questions: [],
      topic: t,
      mode: 'none',
      message: '这次没有生成有据可查的题目，请换个主题再试。',
    })
  } catch (err) {
    console.error('AI generate-quiz error:', err)
    res.status(500).json({ message: '出题失败' })
  }
})

export default router
