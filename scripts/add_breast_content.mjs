/**
 * 内容补全：女性生殖系统增加「乳房」小节，解决 urog-atlas-031/032 两张孤儿图谱卡。
 * 题目/闪卡内容来自教材题库（_splanchnology_raw.txt 填空题 53、选择题 25、名词解释 66）。
 * 幂等：重复运行不会重复添加。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIR = path.join(ROOT, 'content', 'chapter-05-泌尿生殖系统')

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf-8')) }
function writeJson(p, data) { fs.writeFileSync(p, JSON.stringify(data, null, 2) + '\n', 'utf-8') }

const unitsPath = path.join(DIR, 'units.json')
const fcPath = path.join(DIR, 'flashcards', 'flashcards.json')
const quizPath = path.join(DIR, 'quiz', 'practice-pool.json')

const unitsData = readJson(unitsPath)
const unit = unitsData.units.find(u => u.unitId === 'urogen-female-repro')
if (!unit) throw new Error('找不到 urogen-female-repro')

unit.subtitle = '卵巢、输卵管、子宫、阴道与乳房'
if (!unit.sections.includes('乳房')) unit.sections.push('乳房')
if (!unit.subsections.some(s => s.id === 'sub-urog-15')) {
  unit.subsections.push({
    id: 'sub-urog-15',
    title: '乳房的位置与结构',
    subsection: '乳房',
    atlas: ['urog-atlas-031', 'urog-atlas-032'],
  })
}
writeJson(unitsPath, unitsData)

const flashcards = readJson(fcPath)
const newCards = [
  {
    id: 'urog-046',
    front: '乳房由哪些结构组成？',
    back: '由皮肤、乳腺（腺体）和脂肪组织构成。乳腺被结缔组织分隔为乳腺叶，乳腺叶和输乳管以乳头为中心呈放射状排列。',
    tags: ['乳房', '组成', '乳腺'],
    section: '乳房',
    subsection: '乳房',
  },
  {
    id: 'urog-047',
    front: '乳房悬韧带（Cooper 韧带）的位置和作用是什么？',
    back: '位于乳腺内，连结乳腺表面皮肤与胸肌筋膜，对乳腺起支持、固定作用。乳腺癌时韧带被拉紧，皮肤可出现凹陷和橘皮样改变。',
    tags: ['乳房', '乳房悬韧带', 'Cooper韧带'],
    section: '乳房',
    subsection: '乳房',
  },
  {
    id: 'urog-048',
    front: '乳腺手术切口为什么常取放射状？',
    back: '因为乳腺叶和输乳管以乳头为中心呈放射状排列；放射状切口与输乳管平行，可减少对输乳管的损伤。',
    tags: ['乳房', '乳腺', '手术切口'],
    section: '乳房',
    subsection: '乳房',
  },
]
for (const card of newCards) {
  if (!flashcards.some(c => c.id === card.id)) flashcards.push(card)
}
writeJson(fcPath, flashcards)

const quizData = readJson(quizPath)
const newQuestions = [
  {
    id: 'urog-q-041',
    type: 'multiple_choice',
    section: '乳房',
    subsection: '乳房',
    stem: '乳房位于（ ）',
    options: [
      { key: 'A', text: '浅筋膜内' },
      { key: 'B', text: '深筋膜深面' },
      { key: 'C', text: '胸肌内' },
      { key: 'D', text: '肋间隙内' },
      { key: 'E', text: '腹膜后' },
    ],
    answer: 'A',
    explanation: '乳房位于胸前部浅筋膜内，由皮肤、纤维组织、脂肪组织和乳腺构成。',
  },
  {
    id: 'urog-q-042',
    type: 'multi_select',
    section: '乳房',
    subsection: '乳房',
    stem: '关于乳房的描述，正确的是（ ）',
    options: [
      { key: 'A', text: '位于浅筋膜内，由皮肤、纤维组织、脂肪组织及乳腺构成' },
      { key: 'B', text: '乳头位于锁骨中线第4肋间或第5肋水平' },
      { key: 'C', text: '乳腺叶及输乳管以乳头为中心呈放射状排列' },
      { key: 'D', text: '乳腺手术取放射状切口完全是为了避免损伤乳腺叶' },
      { key: 'E', text: '乳腺癌晚期可致乳房皮肤凹陷和橘皮样改变' },
    ],
    answer: 'ABCE',
    explanation: 'D 错：放射状切口主要是为了减少输乳管损伤；A、B、C、E 均正确。',
  },
  {
    id: 'urog-q-043',
    type: 'fill_blank',
    section: '乳房',
    subsection: '乳房',
    stem: '乳房由___、___和___组成，深筋膜与乳腺表面皮肤之间有___（Cooper 韧带），对乳腺起支持固定作用。',
    answer: '皮肤、乳腺、脂肪组织、乳房悬韧带',
    blanks: [
      { index: 0, answer: '皮肤' },
      { index: 1, answer: '乳腺' },
      { index: 2, answer: '脂肪组织' },
      { index: 3, answer: '乳房悬韧带' },
    ],
    explanation: '乳房悬韧带又称 Cooper 韧带，连结皮肤与胸肌筋膜；乳腺癌时可致皮肤橘皮样改变。',
  },
]
for (const q of newQuestions) {
  if (!quizData.questions.some(x => x.id === q.id)) quizData.questions.push(q)
}
writeJson(quizPath, quizData)

console.log('✅ 已补全乳房小节：3 张闪卡、3 道题，并绑定 urog-atlas-031/032')
