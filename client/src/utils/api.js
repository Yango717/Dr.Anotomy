/**
 * API 工具模块
 * 所有后端 API 调用统一走这里
 */

const BASE = '/api'

async function request(path, options = {}) {
  const url = `${BASE}${path}`
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }))
    throw new Error(err.message || `API Error: ${res.status}`)
  }
  return res.json()
}

// — AI 导师 —
export const aiApi = {
  chat: (messages) =>
    request('/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ messages }),
    }),
  getSuggestion: (unitId) =>
    request(`/ai/suggestion/${unitId}`),
  analyzeErrors: (unitId, attempts) =>
    request('/ai/analyze-errors', {
      method: 'POST',
      body: JSON.stringify({ unitId, attempts }),
    }),
  getStepGuide: (unitId, subId, step, subTitle) =>
    request('/ai/step-guide', {
      method: 'POST',
      body: JSON.stringify({ unitId, subId, step, subTitle }),
    }),
  getDailyPlan: (totalUnits, completedUnits, remainingIds, dayNumber) =>
    request('/ai/daily-plan', {
      method: 'POST',
      body: JSON.stringify({ totalUnits, completedUnits, remainingIds, dayNumber }),
    }),
  getStudyReview: (unitTitle, stats, remaining) =>
    request('/ai/study-review', {
      method: 'POST',
      body: JSON.stringify({ unitTitle, stats, remaining }),
    }),
}

// — 进度 —
export const progressApi = {
  getProgress: () => request('/progress'),
  updatePhase: (unitId, phase) =>
    request(`/progress/${unitId}/phase`, {
      method: 'PUT',
      body: JSON.stringify({ phase }),
    }),
}

// — 测验 —
export const quizApi = {
  getQuiz: (unitId) => request(`/quiz/${unitId}`),
  submitQuiz: (unitId, answers) =>
    request(`/quiz/${unitId}/submit`, {
      method: 'POST',
      body: JSON.stringify({ answers }),
    }),
}

// — 错题本 —
export const errorBookApi = {
  getErrors: () => request('/errorbook'),
  markReviewed: (errorId) =>
    request(`/errorbook/${errorId}/review`, { method: 'PUT' }),
}

// — 内容 —
export const contentApi = {
  getFlashcards: (unitId) => request(`/content/${unitId}/flashcards`),
  getAtlas: (unitId) => request(`/content/${unitId}/atlas`),
  getQuizQuestions: (unitId) => request(`/quiz/${unitId}`).then(r => r.questions || []),
}
