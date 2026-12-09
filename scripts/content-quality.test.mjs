/**
 * 内容完整性回归测试（node --test）
 * 运行：node --test scripts/content-quality.test.mjs
 *
 * 目标：
 * - 每个可见小节至少 1 张闪卡、1 道题（按 App 实际过滤逻辑）
 * - 运动系统可达旧题都有解析
 * - 题库无重复题干
 * - subsectionTags 不引用不存在的小节
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CONTENT = path.join(ROOT, 'content')
const manifest = JSON.parse(fs.readFileSync(path.join(CONTENT, 'manifest.json'), 'utf-8'))

function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf-8')) } catch { return fallback }
}

function legacyVisibleSubsections() {
  const s = fs.readFileSync(path.join(ROOT, 'client', 'src', 'stores', 'progressStore.js'), 'utf-8')
  const parse = (name) => {
    const m = s.match(new RegExp(`const ${name} = \\[(.*?)\\n\\]`, 's'))
    if (!m) return []
    return [...m[1].matchAll(/\{ id: '([^']+)', title: '([^']+)', subsection: '([^']+)' \}/g)]
      .map(x => ({ id: x[1], title: x[2], subsection: x[3] }))
  }
  return [...parse('BONE_SUBSECTIONS'), ...parse('MUSCLE_SUBSECTIONS')]
}

test('新系统每个可见小节都有至少 1 张闪卡、1 道题', () => {
  for (const dirName of manifest.chapters) {
    const units = readJson(path.join(CONTENT, dirName, 'units.json'), { units: [] }).units
    const flashcards = readJson(path.join(CONTENT, dirName, 'flashcards', 'flashcards.json'), [])
    const quiz = readJson(path.join(CONTENT, dirName, 'quiz', 'practice-pool.json'), { questions: [] }).questions
    for (const unit of units) {
      const unitCards = flashcards.filter(c => unit.sections.includes(c.section))
      const unitQuiz = quiz.filter(q => unit.sections.includes(q.section))
      for (const sub of unit.subsections) {
        const taggedCards = unitCards.filter(c => Array.isArray(c.subsectionTags) && c.subsectionTags.includes(sub.id)).length
        const groupCards = unitCards.filter(c => c.subsection === sub.subsection).length
        const cards = taggedCards >= 2 ? taggedCards : groupCards
        assert.ok(cards >= 1, `${unit.unitId}/${sub.id} 闪卡为空`)

        const taggedQuiz = unitQuiz.filter(q => Array.isArray(q.subsectionTags) && q.subsectionTags.includes(sub.id)).length
        const groupQuiz = unitQuiz.filter(q => q.subsection === sub.subsection).length
        const quizCount = taggedQuiz >= 2 ? taggedQuiz : groupQuiz
        assert.ok(quizCount >= 1, `${unit.unitId}/${sub.id} 题目为空`)
        assert.ok((sub.atlas || []).length >= 1, `${unit.unitId}/${sub.id} 图谱为空`)
      }
    }
  }
})

test('运动系统每个可见小节都有至少 1 张闪卡、1 道题', () => {
  const dirName = fs.readdirSync(CONTENT).find(d => d.includes('运动系统'))
  const dir = path.join(CONTENT, dirName)
  const flashcards = readJson(path.join(dir, 'flashcards', 'flashcards.json'), [])
  const pool = readJson(path.join(dir, 'quiz', 'practice-pool.json'), { questions: [] })
  const cardMap = readJson(path.join(dir, 'quiz', 'question_card_map.json'), [])
  const byId = Object.fromEntries(flashcards.map(c => [c.id, c]))

  const typeIndex = {}
  for (const q of pool.questions) (typeIndex[q.type] ||= []).push(q)
  const typeMap = { 'fill-blank': 'fill_blank', 'choice-A': 'multiple_choice', 'choice-X': 'multi_select' }
  const mapped = []
  for (const entry of cardMap) {
    const q = (typeIndex[typeMap[entry.q_type]] || [])[entry.q_num - 1]
    if (q && entry.refs?.length) mapped.push({ q, refs: entry.refs })
  }

  for (const sub of legacyVisibleSubsections()) {
    const cards = flashcards.filter(c => c.subsection === sub.subsection).length
    assert.ok(cards >= 1, `${sub.id} 闪卡为空`)
    const quizCount = mapped.filter(({ refs }) => {
      const rc = refs.map(id => byId[id]).find(Boolean)
      return rc && rc.subsection === sub.subsection
    }).length
    assert.ok(quizCount >= 1, `${sub.id} 题目为空`)
  }
})

test('运动系统可达旧题都有解析', () => {
  const dirName = fs.readdirSync(CONTENT).find(d => d.includes('运动系统'))
  const dir = path.join(CONTENT, dirName)
  const pool = readJson(path.join(dir, 'quiz', 'practice-pool.json'), { questions: [] })
  const cardMap = readJson(path.join(dir, 'quiz', 'question_card_map.json'), [])
  const typeIndex = {}
  for (const q of pool.questions) (typeIndex[q.type] ||= []).push(q)
  const typeMap = { 'fill-blank': 'fill_blank', 'choice-A': 'multiple_choice', 'choice-X': 'multi_select' }

  const missing = []
  for (const entry of cardMap) {
    const q = (typeIndex[typeMap[entry.q_type]] || [])[entry.q_num - 1]
    if (q && !String(q.explanation || '').trim()) missing.push(q.id)
  }
  assert.deepEqual(missing, [], `以下可达题缺解析: ${missing.join(', ')}`)
})

test('运动系统题库没有重复题干', () => {
  const dirName = fs.readdirSync(CONTENT).find(d => d.includes('运动系统'))
  const pool = readJson(path.join(CONTENT, dirName, 'quiz', 'practice-pool.json'), { questions: [] })
  const seen = new Map()
  for (const q of pool.questions) {
    const key = String(q.stem || '').replace(/\s+/g, '')
    if (seen.has(key)) {
      assert.fail(`重复题干: ${seen.get(key)} / ${q.id} — ${q.stem}`)
    }
    seen.set(key, q.id)
  }
})

test('subsectionTags 不引用不存在的小节', () => {
  for (const dirName of manifest.chapters) {
    const units = readJson(path.join(CONTENT, dirName, 'units.json'), { units: [] }).units
    const flashcards = readJson(path.join(CONTENT, dirName, 'flashcards', 'flashcards.json'), [])
    const quiz = readJson(path.join(CONTENT, dirName, 'quiz', 'practice-pool.json'), { questions: [] }).questions
    const subIdsBySection = new Map()
    for (const unit of units) {
      for (const section of unit.sections) {
        if (!subIdsBySection.has(section)) subIdsBySection.set(section, new Set())
        for (const sub of unit.subsections) subIdsBySection.get(section).add(sub.id)
      }
    }
    for (const item of [...flashcards, ...quiz]) {
      for (const tag of item.subsectionTags || []) {
        const allowed = subIdsBySection.get(item.section)
        assert.ok(allowed && allowed.has(tag), `${item.id} 的标签 ${tag} 不在 section「${item.section}」的小节中`)
      }
    }
  }
})
