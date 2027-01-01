/**
 * 学生学习进度快照构造（教师看板用）
 * 学生端每次进度变化后后台自动上报，学生无感。
 */
const VALID_STEPS = new Set(['flashcard', 'atlas', 'quiz', 'retest', 'drill', 'complete'])

function toSafeInt(v, min, max) {
  const n = Number(v)
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

export function buildProgressSnapshot(state = {}) {
  const subProgress = state.subProgress && typeof state.subProgress === 'object' ? state.subProgress : {}
  const items = Object.entries(subProgress).map(([id, raw]) => {
    const p = raw || {}
    return {
      id,
      step: VALID_STEPS.has(p.step) ? p.step : 'flashcard',
      flashcardDone: toSafeInt(p.flashcardDone, 0, 9999),
      quizScore: typeof p.quizScore === 'number' && Number.isFinite(p.quizScore)
        ? Math.min(100, Math.max(0, p.quizScore))
        : null,
    }
  })
  return {
    items,
    streakDays: toSafeInt(state.streakDays, 0, 99999),
    lastStudyDate: typeof state.lastStudyDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(state.lastStudyDate)
      ? state.lastStudyDate
      : null,
    points: toSafeInt(state.points, 0, 10000000),
  }
}
