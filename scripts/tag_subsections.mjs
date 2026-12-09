/**
 * 给新系统的闪卡/习题加 subsectionTags（可多选），用于按小节精准展示。
 *
 * 不移动、不删除原数据：原 subsection 字段保留；标签只用于过滤。
 * 某个小节标签命中的条目不足 2 条时，前端/服务端会回退到原共享池。
 *
 * 用法：
 *   node scripts/tag_subsections.mjs --dry
 *   node scripts/tag_subsections.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CONTENT = path.join(ROOT, 'content')
const MANIFEST = JSON.parse(fs.readFileSync(path.join(CONTENT, 'manifest.json'), 'utf-8'))
const DRY = process.argv.includes('--dry')

const STOP = new Set(['的', '与', '和', '及', '或', '在', '是', '有', '为', '对', '从', '到', '以', '中', '内', '外', '上', '下', '前', '后', '左', '右', '各', '其', '性', '型', '部', '位', '面', '体', '管', '口', '小', '大', '主', '一', '二', '三', '四', '五', '六'])
const GENERIC = new Set(['结构', '功能', '分类', '组成', '位置', '特点', '作用', '意义', '区别', '关系', '类型', '概念', '定义', '概述', '构造', '形态', '分部', '分布', '特征'])
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })

function keywords(title) {
  const out = new Set()
  for (const { segment } of segmenter.segment(String(title || ''))) {
    const t = segment.trim()
    if (!t) continue
    if (t.length === 1) {
      if (/[一-龥]/.test(t) && !STOP.has(t) && !GENERIC.has(t)) out.add(t)
    } else if (t.length >= 2 && !GENERIC.has(t) && !STOP.has(t)) {
      out.add(t)
    }
  }
  return out
}

function scoreFor(text, subKeywords, tags = []) {
  let score = 0
  for (const term of subKeywords) {
    if (term.length >= 2) {
      if (text.includes(term)) score += 3
    } else {
      // 单字术语按出现次数计分，避免「口腔卡里出现一次牙」就被归到牙单元
      const occurrences = text.split(term).length - 1
      if (occurrences > 0) score += Math.min(occurrences, 3)
    }
  }
  for (const tag of tags) {
    for (const term of subKeywords) {
      if (tag === term || tag.includes(term)) { score += 3; break }
    }
  }
  return score
}

function itemText(item) {
  if (Array.isArray(item.options)) {
    return `${item.stem || ''} ${item.options.map(o => `${o.key || ''}${o.text || ''}`).join(' ')} ${item.answer || ''} ${item.explanation || ''}`
  }
  return `${item.front || ''} ${item.back || ''} ${(item.tags || []).join(' ')}`
}

let taggedCards = 0
let taggedQuiz = 0
let untaggedShared = 0
const samples = []

for (const dirName of MANIFEST.chapters) {
  const dir = path.join(CONTENT, dirName)
  const unitsPath = path.join(dir, 'units.json')
  const fcPath = path.join(dir, 'flashcards', 'flashcards.json')
  const quizPath = path.join(dir, 'quiz', 'practice-pool.json')
  if (!fs.existsSync(unitsPath) || !fs.existsSync(fcPath) || !fs.existsSync(quizPath)) continue

  const unitsData = JSON.parse(fs.readFileSync(unitsPath, 'utf-8'))
  const flashcards = JSON.parse(fs.readFileSync(fcPath, 'utf-8'))
  const quizData = JSON.parse(fs.readFileSync(quizPath, 'utf-8'))

  let changed = false
  for (const unit of unitsData.units || []) {
    const groups = new Map()
    for (const sub of unit.subsections || []) {
      if (!groups.has(sub.subsection)) groups.set(sub.subsection, [])
      groups.get(sub.subsection).push(sub)
    }

    for (const [label, subs] of groups) {
      if (subs.length < 2) continue // 独占标签不需要过滤
      const subsWithKeywords = subs.map(s => ({ ...s, keywords: keywords(s.title) }))

      for (const card of flashcards) {
        if (!unit.sections.includes(card.section) || card.subsection !== label) continue
        const text = itemText(card)
        const tags = []
        for (const sub of subsWithKeywords) {
          if (scoreFor(text, sub.keywords, card.tags || []) >= 2) tags.push(sub.id)
        }
        if (tags.length) {
          // 一个 section 可能同时属于多个 unit（如“心”），标签要合并而不是覆盖
          const next = [...new Set([...(card.subsectionTags || []), ...tags])]
          if (JSON.stringify(card.subsectionTags) !== JSON.stringify(next)) {
            card.subsectionTags = next
            taggedCards++
            changed = true
          }
          if (samples.length < 8) samples.push({ type: 'card', id: card.id, label, text: (card.front || '').slice(0, 40), tags: next, titles: subs.filter(s => next.includes(s.id)).map(s => s.title) })
        } else {
          untaggedShared++
        }
      }

      for (const q of quizData.questions || []) {
        if (!unit.sections.includes(q.section) || q.subsection !== label) continue
        const text = itemText(q)
        const tags = []
        for (const sub of subsWithKeywords) {
          // 题干短，单字术语命中一次就视为相关，避免题目标签不足导致回退整组
          if (scoreFor(text, sub.keywords, []) >= 1) tags.push(sub.id)
        }
        if (tags.length) {
          const next = [...new Set([...(q.subsectionTags || []), ...tags])]
          if (JSON.stringify(q.subsectionTags) !== JSON.stringify(next)) {
            q.subsectionTags = next
            taggedQuiz++
            changed = true
          }
        } else {
          untaggedShared++
        }
      }
    }
  }

  if (changed && !DRY) {
    fs.writeFileSync(fcPath, JSON.stringify(flashcards, null, 2) + '\n', 'utf-8')
    fs.writeFileSync(quizPath, JSON.stringify(quizData, null, 2) + '\n', 'utf-8')
  }
}

if (DRY) {
  console.log(`DRY: 将标记 ${taggedCards} 张闪卡、${taggedQuiz} 道题；${untaggedShared} 条保持共享池回退\n`)
  for (const s of samples) console.log(`[${s.type}] ${s.id} (${s.label}) ${s.text}\n  → ${s.titles.join(' / ')}`)
} else {
  console.log(`✅ 已标记 ${taggedCards} 张闪卡、${taggedQuiz} 道题；${untaggedShared} 条保留共享池回退`)
}
