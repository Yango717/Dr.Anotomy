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
