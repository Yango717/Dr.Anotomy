// 演示数据种子脚本：多系统答题记录 + 代表性错题 + 单元进度
// 用法: cd server && node --input-type=module seed_demo.js
import initSqlJs from 'sql.js'
import fs from 'fs'
import path from 'path'

const SQL = await initSqlJs()
const DB_PATH = path.join(import.meta.dirname, 'db', 'anatomy.db')
const db = new SQL.Database(fs.readFileSync(DB_PATH))

function loadPool(p) {
  return JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'content', p, 'quiz', 'practice-pool.json'), 'utf-8')).questions
}
const pools = {
  digestive: loadPool('chapter-02-消化系统'),
  respiratory: loadPool('chapter-03-呼吸系统'),
  nervous: loadPool('chapter-06-神经系统'),
  endocrine: loadPool('chapter-08-内分泌系统'),
  urogen: loadPool('chapter-05-泌尿生殖系统'),
}
const byId = {}
for (const pool of Object.values(pools)) for (const q of pool) byId[q.id] = q

// 正确答案展示
function fmtCorrect(q) {
  if (q.type === 'multiple_choice' || q.type === 'multi_select') {
    const matched = (q.options || []).filter(o => String(q.answer).includes(o.key)).map(o => `${o.key}. ${o.text}`)
    return matched.length ? matched.join('；') : String(q.answer)
  }
  return String(q.answer)
}

// —— 各单元：题ID + 是否答对，时间从7/20起递增 ——
function day(offset) { return `2026-07-${String(20 + offset).padStart(2, '0')} 09:${String(10 + offset * 3).padStart(2, '0')}:00` }
let t = 0
const plans = [
  { unit: 'digestive-overview', qs: [['dig-q-001',1],['dig-q-002',0],['dig-q-003',1],['dig-q-004',1],['dig-q-005',0],['dig-q-006',1]] },
  { unit: 'digestive-esophagus-stomach', qs: [['dig-q-014',1],['dig-q-015',0],['dig-q-016',0],['dig-q-017',1],['dig-q-018',1]] },
  { unit: 'respiratory-larynx', qs: [['resp-q-009',1],['resp-q-010',0],['resp-q-011',1],['resp-q-012',1]] },
  { unit: 'nerv-brain', qs: [['nerv-q-006',0],['nerv-q-007',1],['nerv-q-008',0],['nerv-q-009',1],['nerv-q-010',1]] },
  { unit: 'endocrine-glands', qs: [['endo-q-001',1],['endo-q-002',0],['endo-q-003',1],['endo-q-004',1],['endo-q-005',1]] },
  { unit: 'urogen-male-repro', qs: [['urog-q-011',0],['urog-q-012',1],['urog-q-013',1]] },
]

const errorDescs = {} // 错误时填错的内容（展示用）
const chooseWrong = (q) => {
  const opts = q.options || []
  if (!opts.length) return '（未作答）'
  const correctKey = String(q.answer).trim().charAt(0).toUpperCase()
  const wrong = opts.find(o => o.key !== correctKey)
  return wrong ? wrong.text : '（未作答）'
}

for (const p of plans) {
  let correct = 0, total = 0, errCount = 0
  for (const [qid, ok] of p.qs) {
    const q = byId[qid]
    if (!q) { console.log('缺题', qid); continue }
    t++
    const ua = ok ? (q.type === 'multiple_choice' ? q.answer : '正确') : chooseWrong(q)
    db.run(`INSERT INTO quiz_attempts (unit_id, question_id, user_answer, correct) VALUES (?,?,?,?)`,
      [p.unit, qid, ua, ok ? 1 : 0])
    total++
    if (ok) correct++
    else {
      errCount++
      db.run(`INSERT INTO error_book (unit_id, question_id, question, user_answer, correct_answer) VALUES (?,?,?,?,?)`,
        [p.unit, qid, q.stem, ua, fmtCorrect(q)])
    }
  }
  db.run(`INSERT INTO unit_progress (unit_id, phase, quiz_score, error_count, updated_at) VALUES (?, 'quiz', ?, ?, datetime('now'))
          ON CONFLICT(unit_id) DO UPDATE SET quiz_score=?, error_count=?`,
    [p.unit, Math.round(correct / total * 100), errCount, Math.round(correct / total * 100), errCount])
  console.log(`${p.unit}: ${correct}/${total} 正确率${Math.round(correct/total*100)}%, 错题${errCount}`)
}

fs.writeFileSync(DB_PATH, Buffer.from(db.export()))
console.log('\n✅ 演示数据已写入 db/anatomy.db')
