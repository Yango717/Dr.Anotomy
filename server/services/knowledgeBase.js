/**
 * 解剖知识库检索（严格有据模式的基础设施）
 *
 * 数据来源：content/ 下的现有 JSON
 *   - 闪卡 flashcards.json
 *   - 习题 practice-pool.json（旧版通过 question_card_map 反查小节）
 *   - 图谱 atlas_cards.json（只索引有明确小节归属的卡）
 *   - 知识点 units.json 的 subsections
 *
 * 检索方式：中文分词 + 字符 bigram + BM25，进程内缓存；
 * 内容文件 mtime 变化时自动重建，无需重启服务。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildRegistry, legacyDir, readJsonSafe } from './contentRegistry.js'
import { legacyAtlasSubIds } from '../../client/src/utils/atlasSubsectionMap.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..', '..')
const CONTENT_DIR = path.join(ROOT, 'content')
const LEGACY_ATLAS_MAP_FILE = path.join(ROOT, 'client', 'src', 'utils', 'atlasSubsectionMap.js')

const BM25_K1 = 1.2
const BM25_B = 0.75
const MIN_SCORE = 0.8
const DEFAULT_LIMIT = 5

const STOPWORDS = new Set([
  '的', '了', '是', '在', '有', '和', '与', '及', '或', '而', '被', '把', '对', '从', '到', '为', '以',
  '吗', '呢', '吧', '啊', '呀', '哦', '啦', '嘛', '我', '你', '他', '她', '它', '我们', '你们', '他们',
  '这', '那', '个', '一', '不', '就', '都', '也', '很', '还', '要', '会', '能', '可以', '什么', '怎么',
  '为什么', '如何', '请问', '一下', '哪些', '哪个', '这个', '那个', '这些', '那些', '以及', '关于',
  '对于', '请', '帮', '帮我', '说说', '讲讲', '介绍', '解释', '题目', '答案', '正确', '错误', '选项',
  '这道题', '道题', '为什么错', '选什么', '是什么', '有多少', '哪些结构', '分别', '主要', '一般',
  '是什', '么是', '为什', '有哪', '哪里', '么办', '是否', '多少', '多长', '多大', '多久',
])

// bigram 里出现这些功能字时直接丢弃，避免「是什」「股的」这类噪声命中
const BIGRAM_STOP_CHARS = new Set([
  '的', '是', '什', '么', '吗', '呢', '吧', '啊', '呀', '哦', '啦', '嘛',
  '怎', '哪', '请', '帮', '我', '你', '他', '她', '它', '这', '那',
  '有', '个', '几', '多', '少',
])

const SUMMARY_QUERY_RE = /总结|概括|这节|本节|本单元|这个单元|复习一下|梳理/

// 太泛的词不作为“查询主语”
const GENERIC_TERMS = new Set([
  '结构', '功能', '分类', '组成', '位置', '特点', '作用', '意义', '区别', '关系',
  '类型', '概念', '定义', '概述', '总结', '构造', '形态', '分部', '分布', '特征',
])

const GENERIC_QUERY_PARTS = new Set(['区别', '不同', '比较', '关系', '联系', '异同', '特点', '作用', '功能'])

// 少量可靠同义词（只做扩展，不改变原词）
const SYNONYMS = new Map([
  ['食道', '食管'],
  ['肾脏', '肾'],
  ['心脏', '心'],
  ['大转子', '转子'],
  ['骺软骨', '骺线'],
])

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter
  ? new Intl.Segmenter('zh', { granularity: 'word' })
  : null

export function tokenize(text) {
  const source = String(text || '').toLowerCase()
  const tokens = []

  if (segmenter) {
    for (const { segment } of segmenter.segment(source)) {
      const t = segment.trim()
      if (!t || STOPWORDS.has(t)) continue
      if (/^[\p{Script=Han}]+$/u.test(t)) {
        tokens.push(t)
      } else if (/^[a-z0-9][a-z0-9._-]*$/.test(t)) {
        tokens.push(t)
      } else if (/[\p{Script=Han}]/u.test(t)) {
        tokens.push(t)
      }
    }
  }

  // 汉字 bigram：弥补分词对专业术语的切分误差
  for (const run of source.match(/[\p{Script=Han}]+/gu) || []) {
    for (let i = 0; i < run.length - 1; i++) {
      const bg = run.slice(i, i + 2)
      if (STOPWORDS.has(bg)) continue
      if (BIGRAM_STOP_CHARS.has(bg[0]) || BIGRAM_STOP_CHARS.has(bg[1])) continue
      tokens.push(bg)
    }
  }

  return tokens.filter(t => t.length >= 1 && t.length <= 16)
}

function expandTokens(tokens) {
  const out = [...tokens]
  for (const t of tokens) {
    const syn = SYNONYMS.get(t)
    if (syn) out.push(syn)
  }
  return out
}

function typeLabel(type) {
  return { flashcard: '闪卡', quiz: '习题', atlas: '图谱', knowledge: '知识点' }[type] || type
}

function joinOptions(options) {
  if (!Array.isArray(options)) return ''
  return options.map(o => `${o.key || ''}${o.key ? '.' : ''}${o.text || ''}`).join(' ')
}

function formatQuizSnippet(q) {
  const lines = [`题干：${q.stem || ''}`]
  if (Array.isArray(q.options) && q.options.length) {
    lines.push(`选项：${q.options.map(o => `${o.key}.${o.text}`).join('；')}`)
  }
  if (q.answer) lines.push(`正确答案：${q.answer}`)
  if (q.explanation) lines.push(`解析：${q.explanation}`)
  return lines.join('\n')
}

function formatAtlasSnippet(card) {
  const structs = (card.structures || [])
    .map(s => `${s.label}${s.desc ? `（${s.desc}）` : ''}`)
    .join('；')
  return `图谱：${card.title || ''}\n结构：${structs || '（暂无结构描述）'}`
}

function makeDoc(base) {
  const tags = Array.isArray(base.tags) ? base.tags : []
  return {
    ...base,
    tags,
    text: String(base.text || ''),
    snippet: String(base.snippet || base.text || '').slice(0, 800),
    quality: base.quality || 'full',
  }
}

// ——— 新系统（manifest 登记章节） ———
function buildNewSystemDocs(reg) {
  const docs = []
  const byChapter = new Map()
  for (const unit of reg.units) {
    if (!byChapter.has(unit.chapterDir)) byChapter.set(unit.chapterDir, [])
    byChapter.get(unit.chapterDir).push(unit)
  }

  function pickUnit(units, section, subsection) {
    return units.find(u => u.sections.includes(section) && u.subsections.some(s => s.subsection === subsection))
      || units.find(u => u.sections.includes(section))
      || null
  }

  for (const [chapterDir, units] of byChapter) {
    // 知识点
    for (const unit of units) {
      for (const sub of unit.subsections) {
        docs.push(makeDoc({
          type: 'knowledge',
          sourceId: sub.id,
          unitId: unit.unitId,
          subId: sub.id,
          section: unit.title,
          subsection: sub.subsection,
          title: sub.title,
          tags: [unit.title, sub.title, sub.subsection].filter(Boolean),
          text: `${unit.title} ${unit.subtitle || ''} ${sub.title} ${sub.subsection}`,
          snippet: `知识点：${unit.title} · ${sub.title}${sub.subsection ? `（${sub.subsection}）` : ''}`,
        }))
      }
    }

    // 闪卡
    const flashcards = readJsonSafe(path.join(chapterDir, 'flashcards', 'flashcards.json'), [])
    if (Array.isArray(flashcards)) {
      for (const card of flashcards) {
        if (!card || !card.id || !card.front) continue
        const unit = pickUnit(units, card.section, card.subsection)
        if (!unit) continue
        const sub = unit.subsections.find(s => s.subsection === card.subsection)
        const taggedSubId = Array.isArray(card.subsectionTags)
          ? card.subsectionTags.find(id => unit.subsections.some(s => s.id === id))
          : null
        docs.push(makeDoc({
          type: 'flashcard',
          sourceId: card.id,
          unitId: unit.unitId,
          subId: taggedSubId || sub?.id,
          section: card.section,
          subsection: card.subsection,
          title: card.front,
          tags: card.tags,
          text: `${card.front} ${card.back} ${(card.tags || []).join(' ')} ${card.section} ${card.subsection}`,
          snippet: `问题：${card.front}\n答案：${card.back}`,
        }))
      }
    }

    // 习题
    const pool = readJsonSafe(path.join(chapterDir, 'quiz', 'practice-pool.json'), null)
    const questions = Array.isArray(pool?.questions) ? pool.questions : []
    for (const q of questions) {
      if (!q || !q.id || !q.stem) continue
      const unit = pickUnit(units, q.section, q.subsection)
      if (!unit) continue
      const sub = unit.subsections.find(s => s.subsection === q.subsection)
      const taggedSubId = Array.isArray(q.subsectionTags)
        ? q.subsectionTags.find(id => unit.subsections.some(s => s.id === id))
        : null
      docs.push(makeDoc({
        type: 'quiz',
        sourceId: q.id,
        unitId: unit.unitId,
        subId: taggedSubId || sub?.id,
        section: q.section,
        subsection: q.subsection,
        data: q,
        title: q.stem,
        tags: [q.section, q.subsection, q.type].filter(Boolean),
        text: `${q.stem} ${joinOptions(q.options)} ${q.answer || ''} ${q.explanation || ''} ${q.section} ${q.subsection}`,
        snippet: formatQuizSnippet(q),
        quality: q.explanation ? 'full' : 'basic',
      }))
    }

    // 图谱：以 units.json 的 subsections[].atlas 为权威映射
    const atlas = readJsonSafe(path.join(chapterDir, 'atlas', 'atlas_cards.json'), [])
    const atlasMap = new Map()
    for (const unit of units) {
      for (const sub of unit.subsections) {
        for (const atlasId of sub.atlas || []) {
          if (!atlasMap.has(atlasId)) {
            atlasMap.set(atlasId, { unitId: unit.unitId, subId: sub.id, subsection: sub.subsection, subTitle: sub.title })
          }
        }
      }
    }
    if (Array.isArray(atlas)) {
      for (const card of atlas) {
        const mapped = atlasMap.get(card.id)
        if (!mapped) continue // 未归属任何知识点的图谱卡不进入检索
        const structs = (card.structures || []).map(s => s.label).filter(Boolean)
        docs.push(makeDoc({
          type: 'atlas',
          sourceId: card.id,
          atlasId: card.id,
          unitId: mapped.unitId,
          subId: mapped.subId,
          section: card.section,
          subsection: mapped.subsection,
          title: card.title,
          tags: card.tags,
          text: `${card.title} ${(card.tags || []).join(' ')} ${structs.join(' ')} ${mapped.subTitle} ${mapped.subsection}`,
          snippet: formatAtlasSnippet(card),
          quality: structs.length ? 'full' : 'title-only',
        }))
      }
    }
  }

  return docs
}

// ——— 运动系统（内置旧结构） ———
function buildLegacyDocs(reg) {
  const docs = []
  const dir = legacyDir()
  if (!dir) return docs

  const flashcards = readJsonSafe(path.join(dir, 'flashcards', 'flashcards.json'), [])
  const flashById = {}
  if (Array.isArray(flashcards)) {
    for (const card of flashcards) {
      if (!card || !card.id || !card.front) continue
      flashById[card.id] = card
      const unitId = card.section === '肌学' ? 'muscle' : 'bone'
      docs.push(makeDoc({
        type: 'flashcard',
        sourceId: card.id,
        unitId,
        section: card.section,
        subsection: card.subsection,
        title: card.front,
        tags: card.tags,
        text: `${card.front} ${card.back} ${(card.tags || []).join(' ')} ${card.section} ${card.subsection}`,
        snippet: `问题：${card.front}\n答案：${card.back}`,
      }))
    }
  }

  // 旧题库通过 question_card_map 反查闪卡，从而得到 section/subsection
  const pool = readJsonSafe(path.join(dir, 'quiz', 'practice-pool.json'), null)
  const questions = Array.isArray(pool?.questions) ? pool.questions : []
  const cardMap = readJsonSafe(path.join(dir, 'quiz', 'question_card_map.json'), [])

  if (questions.length && Array.isArray(cardMap) && cardMap.length) {
    const typeIndex = {}
    for (const q of questions) {
      if (!typeIndex[q.type]) typeIndex[q.type] = []
      typeIndex[q.type].push(q)
    }
    const typeMap = { 'fill-blank': 'fill_blank', 'choice-A': 'multiple_choice', 'choice-X': 'multi_select' }
    const refsByQid = new Map()
    for (const entry of cardMap) {
      const poolType = typeMap[entry.q_type]
      if (!poolType || !entry.q_num) continue
      const list = typeIndex[poolType]
      if (!list || entry.q_num < 1 || entry.q_num > list.length) continue
      const q = list[entry.q_num - 1]
      if (q && Array.isArray(entry.refs) && entry.refs.length) refsByQid.set(q.id, entry.refs)
    }

    for (const q of questions) {
      const refs = refsByQid.get(q.id)
      if (!refs) continue // 不可达题不进入检索
      const refCard = refs.map(id => flashById[id]).find(Boolean)
      if (!refCard) continue
      const unitId = refCard.section === '肌学' ? 'muscle' : 'bone'
      docs.push(makeDoc({
        type: 'quiz',
        sourceId: q.id,
        unitId,
        section: refCard.section,
        subsection: refCard.subsection,
        refs,
        data: q,
        title: q.stem,
        tags: [refCard.section, refCard.subsection, q.type].filter(Boolean),
        text: `${q.stem} ${joinOptions(q.options)} ${q.answer || ''} ${q.explanation || ''} ${refCard.section} ${refCard.subsection}`,
        snippet: formatQuizSnippet(q),
        quality: q.explanation ? 'full' : 'basic',
      }))
    }
  }

  // 旧版图谱：atlas_cards.json subsection 统一是「图谱」，
  // 用共享映射恢复它对应的小节；没有映射的卡不进入检索。
  const atlas = readJsonSafe(path.join(dir, 'atlas', 'atlas_cards.json'), [])
  if (Array.isArray(atlas)) {
    for (const card of atlas) {
      const subIds = legacyAtlasSubIds(card.id)
      if (!subIds.length) continue
      const subId = subIds[0]
      const unitId = subId.startsWith('sub-02-') ? 'muscle' : 'bone'
      const structs = (card.structures || []).map(s => s.label).filter(Boolean)
      docs.push(makeDoc({
        type: 'atlas',
        sourceId: card.id,
        atlasId: card.id,
        unitId,
        subId,
        section: card.section,
        subsection: undefined,
        title: card.title,
        tags: card.tags,
        text: `${card.title} ${(card.tags || []).join(' ')} ${structs.join(' ')} ${card.section || ''}`,
        snippet: formatAtlasSnippet(card),
        quality: structs.length ? 'full' : 'title-only',
      }))
    }
  }

  return docs
}

function collectContentFiles() {
  const files = []
  const manifest = readJsonSafe(path.join(CONTENT_DIR, 'manifest.json'), null)
  const dirs = []
  const lg = legacyDir()
  if (lg) dirs.push(path.basename(lg))
  if (Array.isArray(manifest?.chapters)) dirs.push(...manifest.chapters)

  for (const dirName of dirs) {
    const base = path.join(CONTENT_DIR, dirName)
    for (const rel of [
      'units.json',
      'flashcards/flashcards.json',
      'quiz/practice-pool.json',
      'quiz/question_card_map.json',
      'atlas/atlas_cards.json',
    ]) {
      const p = path.join(base, rel)
      if (fs.existsSync(p)) files.push(p)
    }
  }
  if (fs.existsSync(LEGACY_ATLAS_MAP_FILE)) files.push(LEGACY_ATLAS_MAP_FILE)
  return files
}

function contentSignature() {
  return collectContentFiles()
    .map(p => {
      try {
        const st = fs.statSync(p)
        return `${path.relative(ROOT, p)}:${st.mtimeMs}:${st.size}`
      } catch {
        return `${path.relative(ROOT, p)}:missing`
      }
    })
    .join('|')
}

function buildIndexData() {
  const reg = buildRegistry()
  const docs = [...buildNewSystemDocs(reg), ...buildLegacyDocs(reg)]

  // 同一数据可能因多 unit 被重复加入，按 type:sourceId 去重
  const seen = new Set()
  const uniqueDocs = []
  for (const doc of docs) {
    const key = `${doc.type}:${doc.sourceId}`
    if (seen.has(key)) continue
    seen.add(key)
    uniqueDocs.push(doc)
  }

  // 术语词典：闪卡/图谱标签 + 知识点/图谱标题 + 小节名。
  // 中文分词器可能把「黄骨髓」切成「黄/骨髓」，词典里的整词会作为精确 token 补回索引。
  const lexiconSet = new Set()
  const addTerm = (raw) => {
    const t = String(raw || '').trim().toLowerCase()
    if (t.length < 2 || t.length > 12) return
    if (STOPWORDS.has(t) || GENERIC_TERMS.has(t)) return
    if (/^\d+$/.test(t)) return
    lexiconSet.add(t)
  }
  for (const doc of uniqueDocs) {
    for (const tag of doc.tags || []) addTerm(tag)
    if (doc.type === 'knowledge' || doc.type === 'atlas') addTerm(doc.title)
    addTerm(doc.subsection)
  }
  const lexiconTerms = [...lexiconSet].sort((a, b) => b.length - a.length)

  const postings = new Map()
  const df = new Map()
  const docLen = new Array(uniqueDocs.length)
  let totalLen = 0

  uniqueDocs.forEach((doc, idx) => {
    const exactTags = (doc.tags || []).map(t => String(t || '').toLowerCase()).filter(Boolean)
    const weighted = [
      ...tokenize(doc.title), ...tokenize(doc.title), ...tokenize(doc.title),
      ...tokenize((doc.tags || []).join(' ')), ...tokenize((doc.tags || []).join(' ')),
      ...exactTags, ...exactTags,
      ...tokenize(doc.subsection || ''), ...tokenize(doc.subsection || ''),
      ...tokenize(doc.text),
    ]
    docLen[idx] = weighted.length
    totalLen += weighted.length
    const tf = new Map()
    for (const t of weighted) tf.set(t, (tf.get(t) || 0) + 1)
    for (const [t, count] of tf) {
      if (!postings.has(t)) postings.set(t, new Map())
      postings.get(t).set(idx, count)
      df.set(t, (df.get(t) || 0) + 1)
    }
  })

  return {
    docs: uniqueDocs,
    postings,
    df,
    docLen,
    avgdl: uniqueDocs.length ? totalLen / uniqueDocs.length : 0,
    lexiconTerms,
    byQuestionId: new Map(uniqueDocs.filter(d => d.type === 'quiz').map(d => [d.sourceId, d])),
    signature: contentSignature(),
    builtAt: Date.now(),
  }
}

let cache = null

export function getIndex() {
  const sig = contentSignature()
  if (!cache || cache.signature !== sig) {
    cache = buildIndexData()
    cache.signature = sig
  }
  return cache
}

/**
 * 检索知识库。
 * @param {string} query
 * @param {Object} options { unitId, subId, subsection, questionId, limit }
 * @returns {Array} docs（含 score）
 */
export function searchKnowledge(query, options = {}) {
  const index = getIndex()
  const { docs, postings, df, docLen, avgdl } = index
  const limit = Math.max(1, Math.min(Number(options.limit) || DEFAULT_LIMIT, 12))
  const qTokens = expandTokens(tokenize(query))
    .filter(t => t && !STOPWORDS.has(t))

  // 多主题问题（A 和 B 的区别）：拆成单主题分别检索后合并
  if (!options.questionId && /[和与及、或]/.test(String(query || '')) && !SUMMARY_QUERY_RE.test(String(query || ''))) {
    const parts = String(query)
      .split(/[和与及、或]/)
      .map(s => s.trim().replace(/(的)?(区别|不同|比较|关系|联系|异同|特点|作用|功能)$/u, '').trim())
      .filter(s => s.length >= 1 && !GENERIC_QUERY_PARTS.has(s))
    if (parts.length >= 2) {
      const merged = []
      const seen = new Set()
      for (const part of parts) {
        const sub = searchKnowledge(part, {
          ...options,
          limit: Math.max(2, Math.ceil(limit / parts.length) + 1),
        })
        for (const doc of sub) {
          const key = `${doc.type}:${doc.sourceId}`
          if (seen.has(key)) continue
          seen.add(key)
          merged.push(doc)
        }
      }
      if (merged.length) return merged.slice(0, limit)
    }
  }

  // 「总结这节」「梳理一下」这类没有具体检索词的请求：直接返回当前小节内容
  if (options.unitId && (qTokens.length === 0 || SUMMARY_QUERY_RE.test(String(query || '')))) {
    const typeRank = { knowledge: 0, flashcard: 1, quiz: 2, atlas: 3 }
    const pool = docs
      .map((doc, idx) => ({ doc, idx }))
      .filter(({ doc }) => {
        if (doc.unitId !== options.unitId) return false
        if (!options.subId) return true
        if (doc.subId) return doc.subId === options.subId
        // 旧数据没有 subId 时，用 subsection 兜底
        return Boolean(options.subsection && doc.subsection === options.subsection)
      })
      .sort((a, b) => (typeRank[a.doc.type] ?? 9) - (typeRank[b.doc.type] ?? 9))
      .slice(0, limit)
      .map(({ doc }) => doc)
    if (pool.length) return pool
  }

  const scores = new Float64Array(docs.length)
  const matched = new Uint8Array(docs.length)
  const queryText = String(query || '').trim()
  let rareDocSet = null
  let subjectDocSet = null
  let subjectWasFound = false

  if (qTokens.length > 0) {
    const queryCounts = new Map()
    for (const t of qTokens) queryCounts.set(t, (queryCounts.get(t) || 0) + 1)

    // 多字问题不能只靠「样」「的」这类单字命中，否则「今天天气怎么样」会命中「怎样」
    const multiCharTokens = [...queryCounts.keys()].filter(t => t.length >= 2)
    if (!options.questionId && multiCharTokens.length > 0 && !multiCharTokens.some(t => postings.has(t))) {
      return []
    }

    // 罕见词（专业术语）命中优先：避免「结构」「多少」这类泛词把结果带偏
    const rareTokens = [...queryCounts.keys()].filter(t => {
      const d = df.get(t) || 0
      return t.length >= 2 && d > 0 && d <= Math.max(5, docs.length * 0.02)
    })
    if (rareTokens.length) {
      rareDocSet = new Set()
      for (const t of rareTokens) {
        const posting = postings.get(t)
        if (!posting) continue
        for (const idx of posting.keys()) rareDocSet.add(idx)
      }
    }

    // 查询主语约束：
    // 1) 优先用术语词典里出现在 query 中的最长词（如「黄骨髓」「三叉神经」）；
    // 2) 没有词典命中时，退回第一个不常见的多字词。
    // 出现「和/与/及/、/或」时不启用，避免多主题问题被单主题过滤。
    const hasConjunction = /[和与及、或]/.test(String(query || ''))
    if (!hasConjunction) {
      const lowerQuery = String(query || '').toLowerCase()
      let subjectTerm = null
      for (const term of index.lexiconTerms) {
        if (term.length < 2 || !lowerQuery.includes(term)) continue
        const posting = postings.get(term)
        if (posting && posting.size > 0) {
          subjectTerm = term
          break
        }
      }

      if (subjectTerm) {
        subjectDocSet = new Set(postings.get(subjectTerm).keys())
        subjectWasFound = true
        queryCounts.set(subjectTerm, Math.max(queryCounts.get(subjectTerm) || 0, 4))
      } else {
        const subjectToken = qTokens.find(t => {
          const d = df.get(t) || 0
          return t.length >= 2 && d > 0 && d <= docs.length * 0.15 && !GENERIC_TERMS.has(t)
        })
        if (subjectToken) {
          const posting = postings.get(subjectToken)
          if (posting) {
            subjectDocSet = new Set(posting.keys())
            subjectWasFound = true
          }
        }
      }
    }

    for (const [token, qCount] of queryCounts) {
      const posting = postings.get(token)
      if (!posting) continue
      const tokenDf = df.get(token) || 1
      const idf = Math.log(1 + (docs.length - tokenDf + 0.5) / (tokenDf + 0.5))
      // 单字词（如「骨」「心」）区分度太低，只给很低的权重
      const tokenWeight = token.length === 1 ? 0.2 : 1
      for (const [idx, tf] of posting) {
        const dl = docLen[idx] || 1
        const norm = 1 - BM25_B + BM25_B * (dl / (avgdl || 1))
        scores[idx] += tokenWeight * qCount * idf * (tf * (BM25_K1 + 1)) / (tf + BM25_K1 * norm)
        matched[idx] = 1
      }
    }

    // 精确短语加权
    if (queryText.length >= 2) {
      const needle = queryText.toLowerCase()
      docs.forEach((doc, idx) => {
        if (!matched[idx]) return
        if (doc.title && doc.title.toLowerCase().includes(needle)) scores[idx] += 3.0
        if (doc.text && doc.text.toLowerCase().includes(needle)) scores[idx] += 1.5
      })
    }
  }

  // 当前学习位置加权
  docs.forEach((doc, idx) => {
    if (!matched[idx]) return
    if (options.unitId && doc.unitId === options.unitId) scores[idx] *= 1.25
    if (options.subId && doc.subId === options.subId) scores[idx] *= 1.4
    if (options.subsection && doc.subsection === options.subsection) scores[idx] *= 1.2
  })

  // 指定题目：强制置顶，并把证据收紧到「题目 + 直接引用闪卡 + 同小节资料」
  let focusIdx = -1
  let focusScope = null
  if (options.questionId && index.byQuestionId.has(options.questionId)) {
    const doc = index.byQuestionId.get(options.questionId)
    focusIdx = docs.indexOf(doc)
    if (focusIdx >= 0) {
      matched[focusIdx] = 1
      focusScope = new Set([focusIdx])
      const top = scores.reduce((m, v) => Math.max(m, v), 0)
      scores[focusIdx] = Math.max(scores[focusIdx], top + 10)
      const focusDoc = docs[focusIdx]
      const refIds = new Set(Array.isArray(focusDoc.refs) ? focusDoc.refs : [])
      docs.forEach((d, i) => {
        if (i === focusIdx) return
        // 旧题库：question_card_map 直接指向的闪卡最相关
        if (refIds.has(d.sourceId)) {
          matched[i] = 1
          scores[i] += 8
          focusScope.add(i)
          return
        }
        if (!focusDoc.subId && !focusDoc.subsection) return
        const sameSub = focusDoc.subId
          ? d.subId === focusDoc.subId
          : d.subsection === focusDoc.subsection
        if (sameSub && ['flashcard', 'knowledge', 'atlas'].includes(d.type)) {
          matched[i] = 1
          scores[i] += 4
          focusScope.add(i)
        }
      })
    }
  }

  // 没有查询词但给了学习位置：返回该小节内容（用于“总结这节”）
  if (qTokens.length === 0 && options.unitId) {
    docs.forEach((doc, idx) => {
      if (doc.unitId !== options.unitId) return
      if (options.subId && doc.subId && doc.subId !== options.subId) return
      matched[idx] = 1
      scores[idx] += 1
    })
  }

  const ranked = []
  docs.forEach((doc, idx) => {
    if (!matched[idx]) return
    if (idx !== focusIdx) {
      // 指定题目时只保留题目 + 引用闪卡 + 同小节资料
      if (focusScope) {
        if (!focusScope.has(idx)) return
      } else {
        if (scores[idx] < MIN_SCORE) return
        // 查询主语必须命中（单主题问题）；主语约束已经足够强时不再叠加罕见词约束
        if (subjectDocSet && subjectDocSet.size > 0 && !subjectDocSet.has(idx)) return
        // 没有主语约束时，用罕见专业词兜底过滤
        if (!subjectDocSet && rareDocSet && rareDocSet.size > 0 && !rareDocSet.has(idx)) return
      }
    }
    ranked.push({ doc, idx, score: scores[idx] })
  })
  ranked.sort((a, b) => b.score - a.score)

  // 单主题问题：主语已经确定，结果限定在主语的所属系统，避免跨系统串味
  const scoped = subjectWasFound && ranked[0]?.doc.unitId
    ? ranked.filter(item => item.doc.unitId === ranked[0].doc.unitId)
    : ranked

  // 每个小节最多 3 条，避免同一张卡/同一道题刷屏
  const perSub = new Map()
  const result = []
  for (const item of scoped) {
    const key = item.doc.subId || item.doc.subsection || item.doc.section || item.doc.type
    const count = perSub.get(key) || 0
    if (count >= 3) continue
    perSub.set(key, count + 1)
    result.push(item.doc)
    if (result.length >= limit) break
  }

  // 给第一条结果补充同小节的资料，让回答有更完整的上下文
  const topDoc = result[0]
  if (topDoc && result.length < limit) {
    const sameKey = topDoc.subId || topDoc.subsection
    if (sameKey) {
      for (const doc of docs) {
        if (result.length >= limit) break
        if (result.includes(doc)) continue
        const same = topDoc.subId ? doc.subId === topDoc.subId : doc.subsection === topDoc.subsection
        if (same && ['knowledge', 'atlas', 'flashcard'].includes(doc.type)) {
          result.push(doc)
        }
      }
    }
  }
  return result
}

export function getKnowledgeStats() {
  const { docs } = getIndex()
  const byType = {}
  for (const d of docs) byType[d.type] = (byType[d.type] || 0) + 1
  return { total: docs.length, byType, builtAt: cache?.builtAt }
}

export function getQuestionDoc(questionId) {
  return getIndex().byQuestionId.get(questionId) || null
}

/** 把检索结果转成前端可展示/可跳转的来源元数据 */
export function toSourceMeta(doc) {
  return {
    type: doc.type,
    typeLabel: typeLabel(doc.type),
    sourceId: doc.sourceId,
    title: String(doc.title || doc.snippet || '').slice(0, 80),
    unitId: doc.unitId,
    subId: doc.subId,
    section: doc.section,
    subsection: doc.subsection,
    atlasId: doc.atlasId,
    snippet: String(doc.snippet || '').slice(0, 300),
    quality: doc.quality,
  }
}

export { typeLabel }
