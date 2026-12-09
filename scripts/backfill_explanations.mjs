/**
 * 补全运动系统可达题的解析。
 *
 * 原则：不硬编、不臆测。
 * - 先按题干/答案与引用闪卡做相关性过滤；
 * - 只有真正重合的闪卡才作为“依据闪卡”写入；
 * - 没有相关闪卡时，只写正确答案，不编造理由。
 *
 * 用法：
 *   node scripts/backfill_explanations.mjs --dry   仅预览
 *   node scripts/backfill_explanations.mjs         写入
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIR = path.join(ROOT, 'content', 'chapter-01-运动系统')
const DRY = process.argv.includes('--dry')

const poolPath = path.join(DIR, 'quiz', 'practice-pool.json')
const mapPath = path.join(DIR, 'quiz', 'question_card_map.json')
const fcPath = path.join(DIR, 'flashcards', 'flashcards.json')

const pool = JSON.parse(fs.readFileSync(poolPath, 'utf-8'))
const cardMap = JSON.parse(fs.readFileSync(mapPath, 'utf-8'))
const flashcards = JSON.parse(fs.readFileSync(fcPath, 'utf-8'))
const byId = Object.fromEntries(flashcards.map(c => [c.id, c]))

const STOP = new Set(['的', '了', '是', '在', '有', '和', '与', '及', '或', '为', '对', '从', '到', '以', '中', '内', '外', '上', '下', '前', '后', '左', '右', '各', '其', '性', '型', '部', '位', '面', '体', '管', '口', '小', '大', '主', '一', '二', '三', '四', '五', '六', '的', '哪', '什么', '最', '称', '是', '由', '于', '和', '及', '等', '者'])
const GENERIC = new Set(['结构', '功能', '分类', '组成', '位置', '特点', '作用', '意义', '区别', '关系', '类型', '概念', '定义', '概述', '构造', '形态', '分部', '分布', '特征', '解剖', '系统', '器官', '主要', '一般', '临床'])

function terms(text) {
  const s = String(text || '')
  const out = new Set()
  for (const run of s.match(/[一-龥]+/g) || []) {
    for (let i = 0; i < run.length; i++) {
      const ch = run[i]
      if (!STOP.has(ch)) out.add(ch)
      if (i < run.length - 1) {
        const bg = run.slice(i, i + 2)
        if (!GENERIC.has(bg) && !STOP.has(bg)) out.add(bg)
      }
    }
  }
  for (const token of s.match(/[A-Za-z][A-Za-z0-9-]+/g) || []) out.add(token.toLowerCase())
  return out
}

function multiTerms(text) {
  return new Set([...terms(text)].filter(t => t.length >= 2))
}

function answerTermsOf(q) {
  const isChoice = q.type === 'multiple_choice' || q.type === 'multi_select'
  if (!isChoice) return multiTerms(q.answer)
  const keys = String(q.answer || '').toUpperCase().replace(/[^A-Z]/g, '')
  return multiTerms((q.options || []).filter(o => keys.includes(String(o.key).toUpperCase())).map(o => o.text).join(' '))
}

function relevance(question, card) {
  const answerTerms = answerTermsOf(question)
  const stemTerms = multiTerms(question.stem)
  const cardTerms = multiTerms(`${card.front || ''} ${card.back || ''} ${(card.tags || []).join(' ')}`)

  let answerMatches = 0
  for (const t of answerTerms) if (cardTerms.has(t)) answerMatches++
  let stemMatches = 0
  for (const t of stemTerms) if (cardTerms.has(t)) stemMatches++

  const relevant = answerMatches >= 2 || (answerMatches >= 1 && stemMatches >= 2)
  return { relevant, score: answerMatches * 3 + stemMatches, answerMatches, stemMatches }
}

function formatAnswer(q) {
  const isChoice = q.type === 'multiple_choice' || q.type === 'multi_select'
  if (!isChoice) return String(q.answer || '')
  const keys = String(q.answer || '').toUpperCase().replace(/[^A-Z]/g, '')
  const matched = (q.options || []).filter(o => keys.includes(String(o.key).toUpperCase()))
  return matched.length ? matched.map(o => `${o.key}. ${o.text}`).join('；') : String(q.answer || '')
}

function truncate(text, n) {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  return s.length > n ? s.slice(0, n) + '…' : s
}

// 构建 q_type + q_num → question
const typeIndex = {}
for (const q of pool.questions) {
  if (!typeIndex[q.type]) typeIndex[q.type] = []
  typeIndex[q.type].push(q)
}
const typeMap = { 'fill-blank': 'fill_blank', 'choice-A': 'multiple_choice', 'choice-X': 'multi_select' }

let filled = 0
let withBasis = 0
const samples = []

for (const entry of cardMap) {
  const poolType = typeMap[entry.q_type]
  if (!poolType) continue
  const list = typeIndex[poolType]
  if (!list || entry.q_num < 1 || entry.q_num > list.length) continue
  const q = list[entry.q_num - 1]
  if (!q || q.explanation) continue

  const refs = (entry.refs || []).map(id => byId[id]).filter(Boolean)
  const relevant = refs
    .map(card => ({ card, ...relevance(q, card) }))
    .filter(x => x.relevant)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map(x => x.card)

  const answerText = formatAnswer(q)
  let explanation = `正确答案：${answerText}。`
  if (relevant.length) {
    const basis = relevant.map(c => `${c.front}——${truncate(c.back, 120)}`).join('；')
    explanation += `依据闪卡：${basis}`
    withBasis++
  }

  if (samples.length < 8) samples.push({ id: q.id, stem: q.stem.slice(0, 40), explanation })
  q.explanation = explanation
  filled++
}

if (DRY) {
  console.log(`DRY: 将补全 ${filled} 道题，其中 ${withBasis} 道带相关闪卡依据\n`)
  for (const s of samples) console.log(`[${s.id}] ${s.stem}\n  ${s.explanation}\n`)
} else {
  fs.writeFileSync(poolPath, JSON.stringify(pool, null, 2) + '\n', 'utf-8')
  console.log(`✅ 已补全 ${filled} 道题的解析，其中 ${withBasis} 道带相关闪卡依据`)
}
