/**
 * 教师学情看板 API 封装
 * token 存在 sessionStorage（关浏览器即失效）；401 由页面捕获后回到口令界面。
 */
import { fetchWithTimeout } from './http'
import { getLearnerId } from './learner'

const BASE = (import.meta.env.VITE_API_BASE || '/api').replace(/\/+$/, '')
const TOKEN_KEY = 'anatomy-flashback-teacher-token'

// sessionStorage 不可用时的内存兜底，避免登录后立刻被当成未登录
let memoryToken = ''

export function getTeacherToken() {
  try { return sessionStorage.getItem(TOKEN_KEY) || memoryToken } catch { return memoryToken }
}

export function setTeacherToken(token) {
  memoryToken = token || ''
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token)
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch { /* 忽略 */ }
}

async function request(path, options = {}) {
  const token = getTeacherToken()
  const res = await fetchWithTimeout(`${BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Learner-Id': getLearnerId(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.message || `请求失败（${res.status}）`)
    err.status = res.status
    throw err
  }
  return data
}

export const teacherApi = {
  login: (password) =>
    request('/teacher/login', { method: 'POST', body: JSON.stringify({ password }) }),
  overview: () => request('/teacher/overview'),
  student: (learnerId) => request(`/teacher/students/${encodeURIComponent(learnerId)}`),
}
