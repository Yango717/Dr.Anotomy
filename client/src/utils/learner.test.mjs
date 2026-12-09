/**
 * 匿名 learner ID 测试（node --test）
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createLearnerId } from './learner.js'

test('生成唯一、可安全放进请求头的 learnerId', () => {
  const a = createLearnerId()
  const b = createLearnerId()
  assert.notEqual(a, b)
  assert.match(a, /^[A-Za-z0-9_-]{8,64}$/)
})
