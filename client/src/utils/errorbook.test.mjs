/**
 * 错题本去重/分组测试（node --test）
 * 运行：node --test client/src/utils/errorbook.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { dedupeErrors, groupErrorsByUnit } from './errorbook.js'

const rows = [
  { id: 3, unitId: 'digestive-overview', questionId: 'dig-q-001', question: 'Q1', reviewCount: 0 },
  { id: 2, unitId: 'bone', questionId: 'YD-MC-001', question: 'Q2', reviewCount: 1 },
  { id: 1, unitId: 'digestive-overview', questionId: 'dig-q-001', question: 'Q1', reviewCount: 0 },
]

test('同一道题重复错只保留最新一条，并统计次数', () => {
  const out = dedupeErrors(rows)
  assert.equal(out.length, 2)
  assert.equal(out[0].id, 3)
  assert.equal(out[0].attempts, 2)
})

test('没有 questionId 时用题干+正确答案兜底去重', () => {
  const out = dedupeErrors([
    { id: 1, question: 'Q', correctAnswer: 'A' },
    { id: 2, question: 'Q', correctAnswer: 'A' },
    { id: 3, question: 'Q', correctAnswer: 'B' },
  ])
  assert.equal(out.length, 2)
})

test('按单元分组并使用章节标题，而不是全部归到“其他”', () => {
  const groups = groupErrorsByUnit(dedupeErrors(rows), {
    bone: '骨学',
    'digestive-overview': '消化系统总论',
  })
  const labels = groups.map(g => g.label)
  assert.ok(labels.includes('骨学'))
  assert.ok(labels.includes('消化系统总论'))
  assert.ok(!labels.includes('其他'))
})

test('未知单元仍归到“其他”', () => {
  const groups = groupErrorsByUnit([{ id: 1, unitId: 'unknown', questionId: 'x' }], {})
  assert.equal(groups[0].label, '其他')
})
