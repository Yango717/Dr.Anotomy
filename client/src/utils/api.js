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
  chat: (messages, userName) =>
    request('/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ messages, userName }),
    }),
  getGreeting: (isFirstVisit, completedUnits, totalUnits, todayStats, userName) =>
    request('/ai/greeting', {
      method: 'POST',
      body: JSON.stringify({ isFirstVisit, completedUnits, totalUnits, todayStats, userName }),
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
  diagnose: () =>
    request('/ai/diagnose', { method: 'POST', body: JSON.stringify({}) }),
  generateQuiz: (topic, weakPoints, count) =>
    request('/ai/generate-quiz', {
      method: 'POST',
      body: JSON.stringify({ topic, weakPoints, count }),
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
  submitQuiz: (unitId, answers, questionIds) =>
    request(`/quiz/${unitId}/submit`, {
      method: 'POST',
      body: JSON.stringify({ answers, questionIds }),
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
  getQuizQuestions: (unitId, subsection) => {
    const params = subsection ? `?subsection=${encodeURIComponent(subsection)}` : ''
    return request(`/quiz/${unitId}${params}`).then(r => r.questions || [])
  },
}

// — TTS 语音合成 —
export const ttsApi = {
  synthesize: (text, speaker, speed, volume) =>
    request('/tts/synthesize', {
      method: 'POST',
      body: JSON.stringify({ text, speaker, speed, volume }),
    }),
}

// — STT 语音识别 —
export const sttApi = {
  recognize: (audioBase64, format) =>
    request('/stt/recognize', {
      method: 'POST',
      body: JSON.stringify({ audio: audioBase64, format }),
    }),
}
