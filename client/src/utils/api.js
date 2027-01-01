/**
 * API 工具模块
 * 所有后端 API 调用统一走这里
 *
 * 每个请求都带超时：普通接口 15s，AI 接口按生成量给 30–60s。
 * 超时后抛出「请求超时」，由调用方展示降级文案，避免界面无限等待。
 */
import { fetchWithTimeout } from './http'
import { getLearnerId } from './learner'

// 本地开发用相对路径（Vite 代理到 3001）；
// Cloudflare Pages 若直连独立后端，可在构建时设置 VITE_API_BASE=https://xxx/api
const BASE = (import.meta.env.VITE_API_BASE || '/api').replace(/\/+$/, '')
const DEFAULT_TIMEOUT = 15000
const AI_TIMEOUT_CHAT = 50000
const AI_TIMEOUT_QUIZ = 60000
const AI_TIMEOUT_DIAGNOSE = 30000
const AI_TIMEOUT_ANALYSIS = 30000
const AI_TIMEOUT_BACKGROUND = 20000

async function request(path, options = {}) {
  const url = `${BASE}${path}`
  const { timeout = DEFAULT_TIMEOUT, ...fetchOptions } = options
  const res = await fetchWithTimeout(url, {
    ...fetchOptions,
    headers: {
      'Content-Type': 'application/json',
      'X-Learner-Id': getLearnerId(),
      ...(fetchOptions.headers || {}),
    },
  }, timeout)
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }))
    throw new Error(err.message || `API Error: ${res.status}`)
  }
  return res.json()
}

// — AI 导师 —
export const aiApi = {
  chat: (messages, userName, focus = {}) =>
    request('/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ messages, userName, ...focus }),
      timeout: AI_TIMEOUT_CHAT,
    }),
  getGreeting: (isFirstVisit, completedUnits, totalUnits, todayStats, userName) =>
    request('/ai/greeting', {
      method: 'POST',
      body: JSON.stringify({ isFirstVisit, completedUnits, totalUnits, todayStats, userName }),
      timeout: AI_TIMEOUT_BACKGROUND,
    }),
  getSuggestion: (unitId) =>
    request(`/ai/suggestion/${unitId}`, { timeout: AI_TIMEOUT_BACKGROUND }),
  analyzeErrors: (unitId, attempts) =>
    request('/ai/analyze-errors', {
      method: 'POST',
      body: JSON.stringify({ unitId, attempts }),
      timeout: AI_TIMEOUT_ANALYSIS,
    }),
  getStepGuide: (unitId, subId, step, subTitle) =>
    request('/ai/step-guide', {
      method: 'POST',
      body: JSON.stringify({ unitId, subId, step, subTitle }),
      timeout: AI_TIMEOUT_BACKGROUND,
    }),
  getDailyPlan: (totalUnits, completedUnits, remainingIds, dayNumber, weakPoints = []) =>
    request('/ai/daily-plan', {
      method: 'POST',
      body: JSON.stringify({ totalUnits, completedUnits, remainingIds, dayNumber, weakPoints }),
      timeout: AI_TIMEOUT_ANALYSIS,
    }),
  getStudyReview: (unitTitle, stats, remaining) =>
    request('/ai/study-review', {
      method: 'POST',
      body: JSON.stringify({ unitTitle, stats, remaining }),
      timeout: AI_TIMEOUT_BACKGROUND,
    }),
  diagnose: () =>
    request('/ai/diagnose', {
      method: 'POST',
      body: JSON.stringify({}),
      timeout: AI_TIMEOUT_DIAGNOSE,
    }),
  generateQuiz: (topic, weakPoints, count, unitId) =>
    request('/ai/generate-quiz', {
      method: 'POST',
      body: JSON.stringify({ topic, weakPoints, count, unitId }),
      timeout: AI_TIMEOUT_QUIZ,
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
  getQuizQuestions: (unitId, subsection, subId) => {
    const params = new URLSearchParams()
    if (subsection) params.set('subsection', subsection)
    if (subId) params.set('subId', subId)
    const query = params.toString()
    return request(`/quiz/${unitId}${query ? `?${query}` : ''}`).then(r => r.questions || [])
  },
}

// — 学生身份同步（教师看板用）—
export const learnerApi = {
  syncProfile: (name) =>
    request('/learner/profile', { method: 'PUT', body: JSON.stringify({ name }) }),
  ping: () =>
    request('/learner/ping', { method: 'POST' }),
  syncProgress: (payload) =>
    request('/learner/progress', { method: 'PUT', body: JSON.stringify(payload), keepalive: true }),
}

