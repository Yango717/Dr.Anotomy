import { Router } from 'express'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { buildRegistry, readJsonSafe } from '../services/contentRegistry.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CONTENT_DIR = path.join(__dirname, '../../content')

const router = Router()

// 缓存加载的测验数据
let quizCache = null
let cardMapCache = null

// 取某 unit 对应章节的题库（新系统按 registry 章节读取；运动系统走 legacy 缓存）
function poolForUnit(unitId) {
  const regUnit = buildRegistry().byUnit[unitId]
  if (regUnit) {
    const data = readJsonSafe(path.join(regUnit.chapterDir, 'quiz', 'practice-pool.json'), null)
    return data && Array.isArray(data.questions) ? data.questions : []
  }
  const data = loadQuizData()
  return data && Array.isArray(data.questions) ? data.questions : []
}

// 分层/随机抽样到上限
function sampleSimple(questions, MAX = 10) {
  const arr = [...questions]
  shuffleArray(arr)
  return arr.slice(0, MAX)
}

function loadQuizData() {
  if (quizCache) return quizCache
  const chapterDir = findChapterDir()
  if (!chapterDir) return null
  const poolPath = path.join(chapterDir, 'quiz', 'practice-pool.json')
  if (fs.existsSync(poolPath)) {
    quizCache = JSON.parse(fs.readFileSync(poolPath, 'utf-8'))
    // 加载 question_card_map
    const mapPath = path.join(chapterDir, 'quiz', 'question_card_map.json')
    if (fs.existsSync(mapPath)) {
      cardMapCache = JSON.parse(fs.readFileSync(mapPath, 'utf-8'))
    }
    return quizCache
  }
  return null
}

// GET /api/quiz/:unitId — 获取章节测验题（按 unitId + subId 过滤到小节）
router.get('/:unitId', (req, res) => {
  try {
    const { unitId } = req.params
    const { subId, subsection } = req.query  // 可选：精确到小节

    // 新系统：按 section/subsection 字段直接过滤（数据自带这两个字段）
    const regUnit = buildRegistry().byUnit[unitId]
    if (regUnit) {
      const pool = poolForUnit(unitId)
      let questions = Array.isArray(pool) ? pool.filter((q) => regUnit.sections.includes(q.section)) : []

      // 优先按 subsectionTags 精准过滤；不足 2 道时回退到共享池
      if (subId) {
        const tagged = questions.filter((q) => Array.isArray(q.subsectionTags) && q.subsectionTags.includes(subId))
        questions = tagged.length >= 2
          ? tagged
          : (subsection ? questions.filter((q) => q.subsection === subsection) : questions)
      } else if (subsection) {
        questions = questions.filter((q) => q.subsection === subsection)
      }
      const result = sampleSimple(questions).map((q) => ({
        id: q.id, type: mapType(q.type), stem: q.stem, options: q.options, answer: q.answer, blanks: q.blanks,
        explanation: q.explanation || '',
      }))
      return res.json({ unitId, questions: result, total: questions.length })
    }

    const data = loadQuizData()
    if (!data || !data.questions) {
      return res.json({ unitId, questions: [] })
    }

    const flashcardPath = findFlashcardPath()
    let flashcards = []
    if (flashcardPath) {
      flashcards = JSON.parse(fs.readFileSync(flashcardPath, 'utf-8'))
    }

    // 构建闪卡 id → { section, subsection } 映射
    const cardInfo = {}
    flashcards.forEach(c => { cardInfo[c.id] = { section: c.section, subsection: c.subsection } })

    let questions = data.questions

    // 将 question_card_map 按 q_type + q_num 匹配题目
    if (Array.isArray(cardMapCache) && cardMapCache.length > 0) {
      const typeIndex = {}
      data.questions.forEach((q) => {
        if (!typeIndex[q.type]) { typeIndex[q.type] = [] }
        typeIndex[q.type].push(q)
      })

      const questionRefs = new Map()
      const typeMap = { 'fill-blank': 'fill_blank', 'choice-A': 'multiple_choice', 'choice-X': 'multi_select' }
      cardMapCache.forEach(entry => {
        const poolType = typeMap[entry.q_type]
        if (!poolType || !entry.q_num) return
        const poolList = typeIndex[poolType]
        if (!poolList || entry.q_num < 1 || entry.q_num > poolList.length) return
        const q = poolList[entry.q_num - 1]
        if (q && entry.refs && entry.refs.length > 0) {
          questionRefs.set(q.id, entry.refs)
        }
      })

      if (questionRefs.size > 0) {
        // 确定筛选目标
        let targetSubsection = null
        if (subsection) {
          targetSubsection = subsection  // 前端直接传了 subsection 名
        } else if (subId) {
          // 从闪卡中反查 subId 对应的 subsection
          const subCard = flashcards.find(c => {
            // subId 格式: sub-01-01, 对应 meta.json 中的 id
            return true // 无法直接匹配
          })
          // subId 无法精确反查，使用章节级过滤
        }

        questions = data.questions.filter(q => {
          const refs = questionRefs.get(q.id)
          if (!refs) return false

          if (targetSubsection) {
            // 小节级过滤
            return refs.some(ref => cardInfo[ref]?.subsection === targetSubsection)
          }

          // 章节级过滤
          const targetSections = unitId === 'bone'
            ? ['骨学', '关节学']
            : unitId === 'muscle'
              ? ['肌学']
              : []
          if (targetSections.length > 0) {
            return refs.some(ref => targetSections.includes(cardInfo[ref]?.section))
          }
          return true
        })
      }
    }

    // 按题型分层抽样，确保每种题型都出现
    const MAX = 10
    const byType = {}
    questions.forEach(q => {
      const t = mapType(q.type)
      if (!byType[t]) byType[t] = []
      byType[t].push(q)
    })

    // 打乱各题型内部顺序
    Object.values(byType).forEach(arr => shuffleArray(arr))

    // 按优先级分配名额：选择 > 填空 > 其他
    const typePriority = ['choice', 'fill', 'multi', 'short', 'explain', 'essay']
    const selected = []
    const remaining = []

    typePriority.forEach(t => {
      if (byType[t]) {
        // 每种题型先取至少一定数量
        const pool = byType[t]
        if (t === 'choice' || t === 'multi') {
          // 选择题/多选题：取最多 5 道
          selected.push(...pool.slice(0, 5))
          remaining.push(...pool.slice(5))
        } else if (t === 'fill') {
          // 填空题：取最多 3 道
          selected.push(...pool.slice(0, 3))
          remaining.push(...pool.slice(3))
        } else {
          // 其他题型：取最多 2 道
          selected.push(...pool.slice(0, 2))
          remaining.push(...pool.slice(2))
        }
      }
    })

    // 补足到 MAX 道
    shuffleArray(remaining)
    while (selected.length < MAX && remaining.length > 0) {
      selected.push(remaining.shift())
    }

    // 截断并打乱最终顺序
    const finalQuestions = selected.slice(0, MAX)
    shuffleArray(finalQuestions)

    // 转换为前端友好格式
    const result = finalQuestions.map(q => ({
      id: q.id,
      type: mapType(q.type),
      stem: q.stem,
      options: q.options,
      answer: q.answer,
      blanks: q.blanks,
      explanation: q.explanation || '',
    }))

    res.json({ unitId, questions: result, total: questions.length })
  } catch (err) {
    console.error('Quiz get error:', err)
    res.status(500).json({ message: '获取测验题失败' })
  }
})

// POST /api/quiz/:unitId/submit — 提交测验答案，评分并记录错题
router.post('/:unitId/submit', (req, res) => {
  try {
    const { unitId } = req.params
    const { answers, questionIds } = req.body  // answers: { [qId]: userAnswer }；questionIds: 本次展示的全部题目ID
    const db = req.db

    if (!answers || typeof answers !== 'object') {
      return res.status(400).json({ message: '缺少答案数据' })
    }

    // 加载正确答案，构建 id → question 映射（按 unit 对应章节取题库）
    const questions = poolForUnit(unitId)
    const qMap = {}
    questions.forEach((q) => { qMap[q.id] = q })

    let correct = 0
    let scored = 0   // 客观题计数
    const wrong = []

    // 遍历"本次展示的全部题目"（而非仅已作答），未作答的客观题计入错题
    const idsToGrade = Array.isArray(questionIds) && questionIds.length
      ? questionIds
      : Object.keys(answers)

    idsToGrade.forEach((qId) => {
      const question = qMap[qId]
      if (!question) return

      const userAnswer = answers[qId]
      const checkResult = checkAnswer(question, userAnswer)

      // null = 主观题，跳过计分
      if (checkResult === null) return

      scored++
      if (checkResult) {
        correct++
      } else {
        const correctDisplay = formatAnswer(question)
        const userDisplay = formatUserAnswer(question, userAnswer)

        wrong.push({
          id: question.id,
          question: question.stem,
          userAnswer: userDisplay,
          correctAnswer: correctDisplay,
        })

        try {
          db.run(`
            INSERT INTO error_book (learner_id, unit_id, question_id, question, user_answer, correct_answer)
            VALUES (?, ?, ?, ?, ?, ?)
          `, [req.learnerId, unitId, question.id, question.stem, userDisplay, correctDisplay])
        } catch (dbErr) {
          console.error('Error book insert failed:', dbErr.message)
        }
      }

      try {
        db.run(`
          INSERT INTO quiz_attempts (learner_id, unit_id, question_id, user_answer, correct)
          VALUES (?, ?, ?, ?, ?)
        `, [req.learnerId, unitId, question.id, String(userAnswer || ''), checkResult ? 1 : 0])
      } catch (dbErr) {
        console.error('Quiz attempt insert failed:', dbErr.message)
      }
    })

    // 用客观题数计算得分
    const total = scored
    const score = total > 0 ? Math.round((correct / total) * 100) : 0
    try {
      db.run(`
        INSERT INTO unit_progress (unit_id, phase, quiz_score, error_count, updated_at)
        VALUES (?, 'quiz', ?, ?, datetime('now'))
        ON CONFLICT(unit_id) DO UPDATE SET
          quiz_score = ?,
          error_count = error_count + ?,
          updated_at = datetime('now')
      `, [unitId, score, wrong.length, score, wrong.length])
    } catch (dbErr) {
      console.error('Progress update failed:', dbErr.message)
    }

    db.save()

    res.json({
      unitId,
      total,
      correct,
      wrong,
      score: total > 0 ? Math.round((correct / total) * 100) : 0,
    })
  } catch (err) {
    console.error('Quiz submit error:', err)
    res.status(500).json({ message: '提交测验失败' })
  }
})

// — 答案比对 —
function checkAnswer(question, userAnswer) {
  if (!userAnswer && userAnswer !== 0) return false

  const type = question.type

  // 单选题：用户发来 key 字母（如 "B"），answer 也是字母
  if (type === 'multiple_choice') {
    const ua = String(userAnswer).trim().toUpperCase()
    const correct = String(question.answer || '').trim().toUpperCase()
    return ua === correct
  }

  // 多选题：用户发来数组如 ["A","C"]，answer 可能是 "AC" 或 "A,C"
  if (type === 'multi_select') {
    let userKeys = Array.isArray(userAnswer) ? userAnswer : String(userAnswer).split(',')
    userKeys = userKeys.map(k => String(k).trim().toUpperCase()).filter(Boolean).sort()
    const correctStr = String(question.answer || '').toUpperCase().replace(/[^A-Z]/g, '')
    const correctKeys = correctStr.split('').sort()
    return userKeys.join('') === correctKeys.join('')
  }

  // 填空题
  if (type === 'fill_blank') {
    const ua = String(userAnswer).trim()
    if (!ua) return false
    if (question.blanks && question.blanks.length > 0) {
      const userParts = ua.split(/[、,，\s]+/).map(s => s.trim()).filter(Boolean)
      const correctParts = question.blanks.map(b => b.answer.trim())
      let matchCount = 0
      correctParts.forEach((cp, i) => {
        const up = userParts[i] || ''
        if (up && (cp.includes(up) || up.includes(cp))) matchCount++
      })
      return matchCount >= Math.ceil(correctParts.length * 0.6)
    }
    // 无 blanks 字段的填空
    const correctAnswer = String(question.answer || '').trim()
    return correctAnswer.includes(ua) || ua.includes(correctAnswer)
  }

  // 主观题（explain, short, essay）：无法自动评分，返回 null 跳过计分
  return null
}

// — 格式化正确答案用于展示 —
function formatAnswer(question) {
  if (question.type === 'multiple_choice' || question.type === 'multi_select') {
    const answer = String(question.answer || '')
    // 尝试匹配选项文字
    const opts = question.options || []
    const matched = opts
      .filter(o => answer.includes(o.key))
      .map(o => `${o.key}. ${o.text}`)
    return matched.length > 0 ? matched.join('；') : answer
  }
  return String(question.answer || '')
}

// — 格式化用户答案用于展示 —
function formatUserAnswer(question, userAnswer) {
  if (!userAnswer) return '未作答'
  if (question.type === 'multiple_choice') {
    const key = String(userAnswer)
    const opt = (question.options || []).find(o => o.key === key)
    return opt ? `${key}. ${opt.text}` : key
  }
  if (question.type === 'multi_select') {
    const keys = Array.isArray(userAnswer) ? userAnswer : [userAnswer]
    return keys.map(k => {
      const opt = (question.options || []).find(o => o.key === k)
      return opt ? `${k}. ${opt.text}` : k
    }).join('；')
  }
  return String(userAnswer)
}

// — Helpers —
function findChapterDir() {
  if (!fs.existsSync(CONTENT_DIR)) return null
  const dirs = fs.readdirSync(CONTENT_DIR)
  const match = dirs.find(d => d.includes('运动系统'))
  return match ? path.join(CONTENT_DIR, match) : null
}

function findFlashcardPath() {
  const dir = findChapterDir()
  if (!dir) return null
  const p = path.join(dir, 'flashcards', 'flashcards.json')
  return fs.existsSync(p) ? p : null
}

function mapType(type) {
  const map = {
    'fill_blank': 'fill',
    'multiple_choice': 'choice',
    'multi_select': 'multi',
    'term_explanation': 'explain',
    'short_answer': 'short',
    'essay': 'essay',
  }
  return map[type] || type
}

function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
}

export default router
