/**
 * 内容硬错误校验：答案 key 不在选项里、填空数量不匹配、ID 重复。
 * 运行：node scripts/validate-content.mjs
 * 退出码：0 = 通过，1 = 有硬错误
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CONTENT = path.join(ROOT, 'content')
const SKIP = new Set(['chapter-02-_template'])

const issues = []

function add(file, q, message) {
  issues.push({ file: path.relative(ROOT, file), id: q?.id || '(no id)', message })
}

function checkPool(file) {
  let data
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf-8'))
  } catch (e) {
    issues.push({ file: path.relative(ROOT, file), id: '(file)', message: `JSON 解析失败: ${e.message}` })
    return
  }
  const questions = Array.isArray(data) ? data : data.questions
  if (!Array.isArray(questions)) {
    issues.push({ file: path.relative(ROOT, file), id: '(file)', message: '缺少 questions 数组' })
    return
  }

  const seen = new Set()
  for (const q of questions) {
    if (!q || !q.id) {
      add(file, q, '缺少 id')
      continue
    }
    if (seen.has(q.id)) add(file, q, `题目 id 重复: ${q.id}`)
    seen.add(q.id)

    const options = Array.isArray(q.options) ? q.options : []
    const keys = options.map(o => String(o?.key || '').toUpperCase())

    if (q.type === 'multiple_choice' || q.type === 'multi_select') {
      if (options.length < 2) add(file, q, '选择题选项少于 2 个')
      const answerLetters = String(q.answer || '').toUpperCase().replace(/[^A-Z]/g, '')
      if (!answerLetters) add(file, q, '选择题缺少答案字母')
      for (const letter of answerLetters) {
        if (!keys.includes(letter)) add(file, q, `答案 ${letter} 不在选项 [${keys.join(',')}] 中`)
      }
      if (q.type === 'multiple_choice' && answerLetters.length > 1) {
        add(file, q, `单选题答案含多个字母: ${q.answer}`)
      }
    }

    if (q.type === 'fill_blank') {
      const stemSlots = (String(q.stem || '').match(/_{2,}/g) || []).length
      const blanks = Array.isArray(q.blanks) ? q.blanks : []
      if (blanks.length > 0 && stemSlots !== blanks.length) {
        add(file, q, `填空位 ${stemSlots} 个，blanks ${blanks.length} 个`)
      }
      const answerParts = String(q.answer || '').split(/[、,，]/).filter(s => s.trim()).length
      if (blanks.length > 0 && answerParts !== blanks.length) {
        add(file, q, `answers 分段 ${answerParts} 个，blanks ${blanks.length} 个`)
      }
      if (blanks.some(b => !b || !String(b.answer || '').trim())) {
        add(file, q, '存在空填空答案')
      }
    }
  }
}

const chapterDirs = fs.readdirSync(CONTENT, { withFileTypes: true })
  .filter(d => d.isDirectory() && !SKIP.has(d.name))
  .map(d => d.name)

for (const dir of chapterDirs) {
  const pool = path.join(CONTENT, dir, 'quiz', 'practice-pool.json')
  if (fs.existsSync(pool)) checkPool(pool)
}

if (issues.length === 0) {
  console.log(`✅ 内容校验通过（${chapterDirs.length} 个章节）`)
  process.exit(0)
}

console.error(`❌ 发现 ${issues.length} 个硬错误：\n`)
for (const it of issues) {
  console.error(`  [${it.id}] ${it.file}\n    ${it.message}`)
}
process.exit(1)
