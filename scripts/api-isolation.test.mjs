/**
 * learnerId 数据隔离测试（node --test）
 * 前置：npm run dev 正在运行
 */
import test from 'node:test'
import assert from 'node:assert/strict'

const BASE = 'http://localhost:3001'

async function getQuiz(learnerId) {
  const url = `${BASE}/api/quiz/digestive-overview?subsection=${encodeURIComponent('消化系统总论')}&subId=sub-dig-01`
  const res = await fetch(url, { headers: { 'X-Learner-Id': learnerId } })
  assert.equal(res.status, 200)
  return res.json()
}

async function submitWrong(learnerId, questions) {
  const answers = {}
  for (const q of questions) answers[q.id] = 'WRONG_ANSWER'
  const res = await fetch(`${BASE}/api/quiz/digestive-overview/submit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Learner-Id': learnerId,
    },
    body: JSON.stringify({ answers, questionIds: questions.map(q => q.id) }),
  })
  assert.equal(res.status, 200)
  return res.json()
}

async function getErrors(learnerId) {
  const res = await fetch(`${BASE}/api/errorbook`, { headers: { 'X-Learner-Id': learnerId } })
  assert.equal(res.status, 200)
  return res.json()
}

test('A 的错题不会出现在 B 的错题本', async () => {
  const stamp = Date.now()
  const a = `test-a-${stamp}`
  const b = `test-b-${stamp}`

  const quiz = await getQuiz(a)
  assert.ok(quiz.questions.length > 0)
  const result = await submitWrong(a, quiz.questions)
  assert.ok(result.wrong.length > 0)

  const errorsA = await getErrors(a)
  const errorsB = await getErrors(b)
  assert.ok(errorsA.length > 0, 'A 应有错题')
  assert.equal(errorsB.length, 0, 'B 不应看到 A 的错题')
})
