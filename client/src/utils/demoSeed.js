/**
 * 演示数据种子（比赛演示用）
 * 把演示画像数据写入 localStorage，供首页/画像页/计划展示。
 */
const KEY = 'anatomy-flashback-progress-v2'

export function hasDemoData() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY))
    if (!d || !d.subProgress) return false
    // 用"已完成小节数"判断，避免 loadUnits 初始化的空进度误判
    const completed = Object.values(d.subProgress).filter(p => p && p.step === 'complete').length
    return completed >= 10 || (d.points || 0) >= 1000
  } catch { return false }
}

export function applyDemoData() {
  if (!localStorage.getItem('anatomy-flashback-username')) {
    localStorage.setItem('anatomy-flashback-username', '演示同学')
  }
  const prev = JSON.parse(localStorage.getItem(KEY) || '{}')
  const sp = prev.subProgress || {}
  const set = (id, score) => { sp[id] = { step: 'complete', flashcardDone: 3, quizScore: score, errors: [] } }
  set('sub-01-02', 90); set('sub-01-05', 85); set('sub-01-25', 95); set('sub-01-32', 88); set('sub-01-40', 82)
  set('sub-02-01', 78); set('sub-02-02', 70)
  set('sub-dig-01', 67); set('sub-dig-07', 60); set('sub-dig-08', 65)
  set('sub-resp-04', 75); set('sub-resp-05', 80)
  set('sub-nerv-05', 60); set('sub-nerv-06', 68)
  set('sub-endo-01', 88); set('sub-endo-02', 92)
  set('sub-urog-07', 67)
  sp['sub-dig-15'] = { step: 'quiz', flashcardDone: 2, quizScore: null, errors: [] }
  localStorage.setItem(KEY, JSON.stringify({
    ...prev,
    subProgress: sp,
    points: 1280,
    streakDays: 7,
    lastStudyDate: '2026-07-31',
    todayStats: { unitsCompleted: 2, quizzesTaken: 2, correctRate: 75, completedIds: ['sub-01-02', 'sub-dig-01'], scores: [80, 70] },
    awardedSteps: {},
  }))
  return true
}
