/**
 * 口腔单元内容校正：
 * 1. 给口腔共享池的闪卡/题目打上精确 subsectionTags；
 * 2. 补 1 张唾液腺闪卡 + 1 道唾液腺题；
 * 3. 补 2 道咽的题目（原先咽小节没有自己的题）。
 *
 * 幂等：按 id 检查，重复运行不会重复添加。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIR = path.join(ROOT, 'content', 'chapter-02-消化系统')

const fcPath = path.join(DIR, 'flashcards', 'flashcards.json')
const quizPath = path.join(DIR, 'quiz', 'practice-pool.json')
const flashcards = JSON.parse(fs.readFileSync(fcPath, 'utf-8'))
const quizData = JSON.parse(fs.readFileSync(quizPath, 'utf-8'))
const byCard = Object.fromEntries(flashcards.map(c => [c.id, c]))
const byQuiz = Object.fromEntries(quizData.questions.map(q => [q.id, q]))

// 精确标签（人工核对内容）
const cardTags = {
  'dig-003': ['sub-dig-02'],
  'dig-004': ['sub-dig-02'],
  'dig-005': ['sub-dig-02'],
  'dig-006': ['sub-dig-03'],
  'dig-007': ['sub-dig-03'],
  'dig-008': ['sub-dig-03'],
  'dig-009': ['sub-dig-04'],
  'dig-010': ['sub-dig-04'],
  'dig-011': ['sub-dig-05'],
  'thin-sub-dig-05-fc1': ['sub-dig-05'],
}
for (const [id, tags] of Object.entries(cardTags)) {
  if (byCard[id]) byCard[id].subsectionTags = tags
}

const quizTags = {
  'dig-q-003': ['sub-dig-02'],
  'dig-q-004': ['sub-dig-02'],
  'dig-q-005': ['sub-dig-03'],
  'dig-q-006': ['sub-dig-03'],
  'dig-q-007': ['sub-dig-04'],
  'dig-q-009': ['sub-dig-04'],
  'dig-q-008': ['sub-dig-05'],
  'dig-q-010': ['sub-dig-04', 'sub-dig-05'],
  'thin-sub-dig-05-q1': ['sub-dig-05'],
}
for (const [id, tags] of Object.entries(quizTags)) {
  if (byQuiz[id]) byQuiz[id].subsectionTags = tags
}

// 补唾液腺闪卡
if (!byCard['thin-sub-dig-05-fc1']) {
  flashcards.push({
    id: 'thin-sub-dig-05-fc1',
    front: '腮腺的位置和腮腺导管开口在哪里？',
    back: '腮腺位于耳郭前下方、咬肌表面；腮腺导管开口于上颌第二磨牙相对的颊黏膜处（腮腺管乳头）。',
    tags: ['唾液腺', '腮腺'],
    section: '口腔',
    subsection: '口腔',
    subsectionTags: ['sub-dig-05'],
  })
}

// 补唾液腺题
if (!byQuiz['thin-sub-dig-05-q1']) {
  quizData.questions.push({
    id: 'thin-sub-dig-05-q1',
    type: 'multiple_choice',
    section: '口腔',
    subsection: '口腔',
    subsectionTags: ['sub-dig-05'],
    stem: '腮腺导管开口于（ ）',
    options: [
      { key: 'A', text: '舌下阜' },
      { key: 'B', text: '舌下襞' },
      { key: 'C', text: '上颌第二磨牙相对的颊黏膜' },
      { key: 'D', text: '下颌第二磨牙相对的颊黏膜' },
      { key: 'E', text: '软腭' },
    ],
    answer: 'C',
    explanation: '腮腺导管开口于上颌第二磨牙相对的颊黏膜处，形成腮腺管乳头。',
  })
}

// 补咽的题目
const pharynxQuestions = [
  {
    id: 'thin-sub-dig-06-q1',
    type: 'fill_blank',
    section: '咽',
    subsection: '咽',
    stem: '咽位于___前方，上端附着于___，下端在___下缘续于食管。咽分___、___和___三部。',
    answer: '第1～6颈椎、颅底、第6颈椎、鼻咽、口咽、喉咽',
    blanks: [
      { index: 0, answer: '第1～6颈椎' },
      { index: 1, answer: '颅底' },
      { index: 2, answer: '第6颈椎' },
      { index: 3, answer: '鼻咽' },
      { index: 4, answer: '口咽' },
      { index: 5, answer: '喉咽' },
    ],
    explanation: '咽位于第1～6颈椎前方，上端附于颅底，下端平第6颈椎下缘续于食管；分为鼻咽、口咽和喉咽。',
  },
  {
    id: 'thin-sub-dig-06-q2',
    type: 'multiple_choice',
    section: '咽',
    subsection: '咽',
    stem: '咽淋巴环（Waldeyer 环）不包括（ ）',
    options: [
      { key: 'A', text: '咽扁桃体' },
      { key: 'B', text: '咽鼓管扁桃体' },
      { key: 'C', text: '腭扁桃体' },
      { key: 'D', text: '舌扁桃体' },
      { key: 'E', text: '甲状旁腺' },
    ],
    answer: 'E',
    explanation: '咽淋巴环由咽扁桃体、咽鼓管扁桃体、腭扁桃体和舌扁桃体共同组成，有防御功能。',
  },
]
for (const q of pharynxQuestions) {
  if (!byQuiz[q.id]) {
    quizData.questions.push(q)
    byQuiz[q.id] = q
  }
}

fs.writeFileSync(fcPath, JSON.stringify(flashcards, null, 2) + '\n', 'utf-8')
fs.writeFileSync(quizPath, JSON.stringify(quizData, null, 2) + '\n', 'utf-8')
console.log('✅ 口腔内容校正完成：精确标签 + 唾液腺/咽补题')
