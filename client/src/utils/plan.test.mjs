/**
 * 每日计划本地兜底测试（node --test）
 * 运行：node --test client/src/utils/plan.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildLocalPlan, prioritizeRemainingIds } from './plan.js'

test('剩余 5 个单元：今天 4 个，共 2 天', () => {
  const plan = buildLocalPlan(['a', 'b', 'c', 'd', 'e'], { date: '2026-12-09' })
  assert.deepEqual(plan.todayTarget, ['a', 'b', 'c', 'd'])
  assert.equal(plan.totalDays, 2)
  assert.equal(plan.dayNumber, 1)
  assert.equal(plan.source, 'local')
  assert.equal(plan.date, '2026-12-09')
  assert.match(plan.planText, /今天先完成 4 个单元/)
})

test('剩余不足 4 个：今天全部完成', () => {
  const plan = buildLocalPlan(['a', 'b'], { date: '2026-12-09' })
  assert.deepEqual(plan.todayTarget, ['a', 'b'])
  assert.equal(plan.totalDays, 1)
})

test('全部完成：给出复习建议而不是空计划', () => {
  const plan = buildLocalPlan([], { date: '2026-12-09' })
  assert.deepEqual(plan.todayTarget, [])
  assert.match(plan.planText, /已完成/)
})

test('薄弱小节排到计划最前面', () => {
  const ordered = prioritizeRemainingIds(['a', 'b', 'c'], {
    a: { quizScore: 90 },
    b: { quizScore: 60 },
    c: { quizScore: 70 },
  })
  assert.deepEqual(ordered, ['b', 'c', 'a'])
})

test('没有分数时保持原顺序', () => {
  assert.deepEqual(prioritizeRemainingIds(['a', 'b', 'c'], {}), ['a', 'b', 'c'])
})
