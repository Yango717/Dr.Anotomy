/**
 * 运行中服务的接口完整性测试（node --test）
 * 前置：npm run dev 已启动（3001）
 * 运行：node --test scripts/api-integrity.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'

const BASE = 'http://localhost:3001'

test('测验接口下发 explanation 字段', async () => {
  const url = `${BASE}/api/quiz/respiratory-larynx?subsection=${encodeURIComponent('喉')}`
  const res = await fetch(url)
  assert.equal(res.status, 200)
  const data = await res.json()
  const q = (data.questions || []).find(x => x.id === 'resp-q-012')
  assert.ok(q, '应抽到 resp-q-012')
  assert.ok('explanation' in q, '响应中应包含 explanation 字段')
  assert.match(q.explanation || '', /环杓后肌/)
})

test('图谱图片接口拒绝路径穿越', async () => {
  const payload = '..%2F..%2F..%2Fserver%2Findex.js'
  const res = await fetch(`${BASE}/api/content/atlas-images/${payload}`)
  assert.notEqual(res.status, 200, `路径穿越不应返回 200（实际 ${res.status}）`)
})

test('知识库检索接口返回可跳转来源', async () => {
  const q = encodeURIComponent('食管有几个生理性狭窄')
  const res = await fetch(`${BASE}/api/ai/knowledge/search?q=${q}&limit=5`)
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.ok(data.sources.length > 0)
  assert.ok(data.sources.some(s => s.sourceId === 'dig-015'))
  assert.ok(data.sources.every(s => s.unitId && s.typeLabel))
})

test('个人学习问题没有档案时直接提示，不调用模型', async () => {
  const res = await fetch(`${BASE}/api/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: '我学得怎么样？' }] }),
  })
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.mode, 'profile-empty')
  assert.match(data.reply, /学习数据/)
})

test('严格有据：知识库外问题直接拒答，不硬凑', async () => {
  const res = await fetch(`${BASE}/api/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: '量子纠缠是什么' }] }),
  })
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.mode, 'none')
  assert.equal(data.grounded, false)
  assert.deepEqual(data.sources, [])
  assert.match(data.reply, /知识库/)
})

test('出题：知识库外主题不调用模型，返回 no-evidence', async () => {
  const res = await fetch(`${BASE}/api/ai/generate-quiz`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic: '量子纠缠', count: 2 }),
  })
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.mode, 'none')
  assert.deepEqual(data.questions, [])
})
