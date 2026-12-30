/**
 * 每个浏览器一个匿名 learnerId，用于隔离服务端的答题/错题/诊断数据。
 * 不收集任何个人信息，只是一个随机 ID。
 */
const LEARNER_KEY = 'anatomy-flashback-learner-id'

export function createLearnerId() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  } catch { /* 某些环境没有 crypto */ }
  return `learner-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function getLearnerId() {
  try {
    let id = localStorage.getItem(LEARNER_KEY)
    if (!id) {
      id = createLearnerId()
      localStorage.setItem(LEARNER_KEY, id)
    }
    return id
  } catch {
    return 'anonymous'
  }
}

// — 学生姓名同步缓存（App 启动时避免每次打开都重复 PUT）—
const PROFILE_SYNC_KEY = 'anatomy-flashback-profile-synced'
const PROFILE_SYNC_TTL_MS = 10 * 60 * 1000

export function isProfileSynced(name, maxAgeMs = PROFILE_SYNC_TTL_MS) {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_SYNC_KEY) || 'null')
    return !!(saved && saved.name === name && saved.learnerId === getLearnerId() && Date.now() - saved.at < maxAgeMs)
  } catch {
    return false
  }
}

export function markProfileSynced(name) {
  try {
    localStorage.setItem(PROFILE_SYNC_KEY, JSON.stringify({ name, learnerId: getLearnerId(), at: Date.now() }))
  } catch { /* 忽略 */ }
}
