/**
 * 内容补全：给偏薄的小节各补一组闪卡/选择题。
 *
 * - 只补“现有内容不足 2 条”的单元；
 * - 内容来自教材解剖学知识点，题干/答案均为标准表述；
 * - 交感/副交感原来共用「内脏神经」标签，这里拆成两个独立小节，避免互相串内容。
 *
 * 幂等：按 id 检查，重复运行不会重复添加。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CONTENT = path.join(ROOT, 'content')

const CHAPTERS = {
  digestive: 'chapter-02-消化系统',
  circulatory: 'chapter-04-循环系统',
  urogenital: 'chapter-05-泌尿生殖系统',
  nervous: 'chapter-06-神经系统',
  endocrine: 'chapter-08-内分泌系统',
}

const TARGETS = [
  {
    chapter: 'digestive', unitId: 'digestive-small-intestine', subId: 'sub-dig-11',
    card: { front: '空肠和回肠在黏膜环状襞和淋巴滤泡上有什么区别？', back: '空肠环状襞高而密，孤立淋巴滤泡少；回肠环状襞低而稀疏，集合淋巴滤泡（Peyer 斑）多。' },
    quiz: { stem: '与空肠相比，回肠的特点是（ ）', options: ['环状襞高而密', '集合淋巴滤泡多', '管径较粗', '血管弓少', '主要位于左上腹'], answer: 'B', explanation: '回肠环状襞低而稀疏、集合淋巴滤泡多；空肠环状襞高而密、血管弓少、主要位于左上腹。' },
  },
  {
    chapter: 'digestive', unitId: 'digestive-large-intestine', subId: 'sub-dig-12',
    card: { front: '盲肠的位置和形态特点是什么？', back: '盲肠位于右髂窝，是大肠起始部；回肠末端突入盲肠形成回盲瓣，盲肠下端附阑尾。' },
    quiz: { stem: '阑尾根部体表投影（McBurney 点）位于（ ）', options: ['脐与右髂前上棘连线中、外 1/3 交点', '脐与左髂前上棘连线中、外 1/3 交点', '右肋弓下缘', '剑突下', '耻骨联合上方'], answer: 'A', explanation: 'McBurney 点是脐与右髂前上棘连线中、外 1/3 的交点，为阑尾根部的体表投影。' },
  },
  {
    chapter: 'digestive', unitId: 'digestive-large-intestine', subId: 'sub-dig-13',
    card: { front: '结肠的特征性结构有哪些？', back: '结肠带、结肠袋和肠脂垂。结肠带由纵肌聚集形成；结肠袋由结肠带短于肠管形成；肠脂垂为浆膜下脂肪突起。' },
    quiz: { stem: '结肠的特征性结构不包括（ ）', options: ['结肠带', '结肠袋', '肠脂垂', '环状襞', '半月襞'], answer: 'D', explanation: '环状襞是小肠黏膜的结构，不是结肠的特征。' },
  },
  {
    chapter: 'circulatory', unitId: 'circ-overview-heart', subId: 'sub-circ-01',
    card: { front: '体循环和肺循环的起点、终点分别是什么？', back: '体循环：左心室→主动脉→全身→上下腔静脉→右心房；肺循环：右心室→肺动脉→肺→肺静脉→左心房。' },
    quiz: { stem: '体循环的起点和终点分别是（ ）', options: ['左心室、右心房', '右心室、左心房', '左心房、右心室', '右心房、左心室', '左心室、左心房'], answer: 'A', explanation: '体循环起自左心室，经主动脉到全身，最后由上下腔静脉回到右心房。' },
  },
  {
    chapter: 'urogenital', unitId: 'urogen-urinary-kidney', subId: 'sub-urog-01',
    card: { front: '泌尿系统由哪些器官组成？各有什么功能？', back: '由肾、输尿管、膀胱和尿道组成。肾形成尿液，输尿管输送尿液，膀胱储存尿液，尿道排出尿液。' },
    quiz: { stem: '泌尿系统的主要功能不包括（ ）', options: ['排泄代谢废物', '调节水和电解质平衡', '分泌胆汁', '调节酸碱平衡', '分泌促红细胞生成素'], answer: 'C', explanation: '分泌胆汁是肝的功能；肾还分泌促红细胞生成素等。' },
  },
  {
    chapter: 'nervous', unitId: 'nerv-autonomic', subId: 'sub-nerv-14', splitLabel: '交感神经',
    card: { front: '交感神经的低级中枢在哪里？分布有什么特点？', back: '节前神经元位于脊髓胸 1～腰 3 节段侧角；节前纤维短、节后纤维长，分布广泛，支配心肌、平滑肌和腺体等。' },
    quiz: { stem: '交感神经的低级中枢位于（ ）', options: ['脊髓胸 1～腰 3 节段侧角', '脑干副交感核', '脊髓骶 2～骶 4 节段', '下丘脑', '小脑'], answer: 'A', explanation: '交感神经节前神经元位于脊髓胸 1～腰 3 节段侧角；副交感位于脑干副交感核和骶 2～骶 4 节段。' },
  },
  {
    chapter: 'nervous', unitId: 'nerv-autonomic', subId: 'sub-nerv-15', splitLabel: '副交感神经',
    cards: [
      { front: '副交感神经的低级中枢和分布特点是什么？', back: '低级中枢位于脑干副交感核（III、VII、IX、X）和脊髓骶 2～骶 4 节段；节前纤维长、节后纤维短，分布较局限。' },
      { front: '副交感神经兴奋时对心脏、支气管和消化管有什么影响？', back: '心率减慢、支气管平滑肌收缩、消化管蠕动和腺体分泌增加；瞳孔缩小。' },
    ],
    quizzes: [
      { stem: '副交感神经的低级中枢不包括（ ）', options: ['动眼神经副核', '上泌涎核', '下泌涎核', '迷走神经背核', '脊髓胸 1～腰 3 节段侧角'], answer: 'E', explanation: '脊髓胸 1～腰 3 节段侧角是交感神经的低级中枢；其余为副交感核。' },
      { stem: '副交感神经兴奋时（ ）', options: ['心率加快', '瞳孔扩大', '支气管平滑肌收缩', '消化管蠕动减弱', '汗腺分泌减少'], answer: 'C', explanation: '副交感兴奋使心率减慢、瞳孔缩小、支气管平滑肌收缩、消化管蠕动和腺体分泌增加。' },
    ],
  },
  {
    chapter: 'nervous', unitId: 'nerv-pathways', subId: 'sub-nerv-18',
    card: { front: '锥体系损伤和锥体外系损伤的表现有什么不同？', back: '锥体系损伤出现上运动神经元瘫：痉挛性瘫痪、腱反射亢进、病理反射阳性；锥体外系损伤出现肌张力异常和运动增多或减少（如帕金森病）。' },
    quiz: { stem: '锥体系损伤后通常不出现（ ）', options: ['痉挛性瘫痪', '腱反射亢进', '病理反射阳性', '肌张力降低', '巴宾斯基征阳性'], answer: 'D', explanation: '锥体系损伤为痉挛性瘫，肌张力增高；肌张力降低多见于下运动神经元或某些锥体外系病变。' },
  },
  {
    chapter: 'endocrine', unitId: 'endocrine-glands', subId: 'sub-endo-01',
    card: { front: '内分泌腺在结构上有什么特点？', back: '无导管，分泌物（激素）直接进入血液或淋巴；腺细胞排列成索状、团状或滤泡状，毛细血管丰富。' },
    quiz: { stem: '内分泌腺的特点是（ ）', options: ['有导管，分泌物排入体表', '无导管，分泌物直接进入血液', '腺细胞排列成腺泡，导管开口于消化道', '只分泌消化酶', '不受神经系统调节'], answer: 'B', explanation: '内分泌腺无导管，激素直接进入血液或淋巴；外分泌腺才有导管。' },
  },
  {
    chapter: 'endocrine', unitId: 'endocrine-glands', subId: 'sub-endo-04',
    card: { front: '肾上腺皮质三带各分泌什么激素？', back: '球状带→盐皮质激素（醛固酮）；束状带→糖皮质激素（皮质醇）；网状带→少量性激素。髓质→肾上腺素和去甲肾上腺素。' },
    quiz: { stem: '肾上腺束状带主要分泌（ ）', options: ['醛固酮', '皮质醇', '肾上腺素', '去甲肾上腺素', '胰岛素'], answer: 'B', explanation: '球状带分泌醛固酮，束状带分泌皮质醇，网状带分泌少量性激素。' },
  },
  {
    chapter: 'endocrine', unitId: 'endocrine-pituitary', subId: 'sub-endo-07',
    card: { front: '胰岛 A、B、D 细胞各分泌什么激素？', back: 'A 细胞→胰高血糖素；B 细胞→胰岛素；D 细胞→生长抑素。' },
    quiz: { stem: '胰岛 B 细胞分泌的激素是（ ）', options: ['胰高血糖素', '胰岛素', '生长抑素', '胃泌素', '胰多肽'], answer: 'B', explanation: '胰岛 B 细胞分泌胰岛素，A 细胞分泌胰高血糖素，D 细胞分泌生长抑素。' },
  },
]

const data = {}
for (const [key, dir] of Object.entries(CHAPTERS)) {
  data[key] = {
    dir,
    unitsPath: path.join(CONTENT, dir, 'units.json'),
    fcPath: path.join(CONTENT, dir, 'flashcards', 'flashcards.json'),
    quizPath: path.join(CONTENT, dir, 'quiz', 'practice-pool.json'),
  }
  data[key].units = JSON.parse(fs.readFileSync(data[key].unitsPath, 'utf-8'))
  data[key].flashcards = JSON.parse(fs.readFileSync(data[key].fcPath, 'utf-8'))
  data[key].quiz = JSON.parse(fs.readFileSync(data[key].quizPath, 'utf-8'))
}

const touched = new Set()
let addedCards = 0
let addedQuiz = 0

for (const target of TARGETS) {
  const d = data[target.chapter]
  const unit = d.units.units.find(u => u.unitId === target.unitId)
  const sub = unit?.subsections.find(s => s.id === target.subId)
  if (!unit || !sub) {
    console.warn('跳过（找不到小节）:', target.subId)
    continue
  }

  // 交感/副交感拆标签；旧的共用内容归到交感
  if (target.splitLabel && sub.subsection !== target.splitLabel) {
    const oldLabel = sub.subsection
    sub.subsection = target.splitLabel
    if (target.subId === 'sub-nerv-14') {
      for (const c of d.flashcards) {
        if (c.section === unit.sections[0] && c.subsection === oldLabel) c.subsection = target.splitLabel
      }
      for (const q of d.quiz.questions) {
        if (q.section === unit.sections[0] && q.subsection === oldLabel) q.subsection = target.splitLabel
      }
    }
    touched.add(target.chapter)
  }

  const label = sub.subsection
  const section = d.flashcards.find(c => c.subsection === label && unit.sections.includes(c.section))?.section
    || d.quiz.questions.find(q => q.subsection === label && unit.sections.includes(q.section))?.section
    || unit.sections[0]

  const cards = target.cards || (target.card ? [target.card] : [])
  cards.forEach((card, i) => {
    const id = `thin-${target.subId}-fc${i + 1}`
    if (!d.flashcards.some(c => c.id === id)) {
      d.flashcards.push({
        id,
        front: card.front,
        back: card.back,
        tags: [label],
        section,
        subsection: label,
      })
      addedCards++
      touched.add(target.chapter)
    }
  })

  const quizzes = target.quizzes || (target.quiz ? [target.quiz] : [])
  quizzes.forEach((q, i) => {
    const id = `thin-${target.subId}-q${i + 1}`
    if (!d.quiz.questions.some(x => x.id === id)) {
      const options = q.options.map((text, idx) => ({ key: String.fromCharCode(65 + idx), text }))
      d.quiz.questions.push({
        id,
        type: 'multiple_choice',
        section,
        subsection: label,
        stem: q.stem,
        options,
        answer: q.answer,
        explanation: q.explanation,
      })
      addedQuiz++
      touched.add(target.chapter)
    }
  })
}

for (const key of touched) {
  const d = data[key]
  fs.writeFileSync(d.unitsPath, JSON.stringify(d.units, null, 2) + '\n', 'utf-8')
  fs.writeFileSync(d.fcPath, JSON.stringify(d.flashcards, null, 2) + '\n', 'utf-8')
  fs.writeFileSync(d.quizPath, JSON.stringify(d.quiz, null, 2) + '\n', 'utf-8')
}

console.log(`✅ 已补 ${addedCards} 张闪卡、${addedQuiz} 道题；更新章节：${[...touched].join(', ')}`)
