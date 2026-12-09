/**
 * E2E 辅助：固定 learnerId，并为该 learner 造几条错题。
 */
export async function setLearner(page, learnerId) {
  await page.addInitScript((id) => {
    try { localStorage.setItem('anatomy-flashback-learner-id', id) } catch { /* 忽略 */ }
  }, learnerId)
}

export async function seedErrors(BASE, request, learnerId) {
  const headers = { 'X-Learner-Id': learnerId }
  const url = `${BASE}/api/quiz/digestive-overview?subsection=${encodeURIComponent('消化系统总论')}&subId=sub-dig-01`
  const quizRes = await request.get(url, { headers })
  if (!quizRes.ok()) throw new Error(`seed quiz failed: ${quizRes.status()}`)
  const quiz = await quizRes.json()
  const answers = {}
  for (const q of quiz.questions) answers[q.id] = 'WRONG_ANSWER'
  const submitRes = await request.post(`${BASE}/api/quiz/digestive-overview/submit`, {
    headers: { ...headers, 'Content-Type': 'application/json' },
    data: { answers, questionIds: quiz.questions.map(q => q.id) },
  })
  if (!submitRes.ok()) throw new Error(`seed submit failed: ${submitRes.status()}`)
}
