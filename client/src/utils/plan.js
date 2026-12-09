/**
 * 每日学习计划：AI 失败/超时时的本地兜底。
 * 不依赖任何外部服务，保证首页始终有一份可执行的计划。
 */

export function localDateStr(date = new Date()) {
  const d = new Date(date)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * 计划排序：测验分低于 80 的薄弱小节优先，其余保持原顺序。
 */
export function prioritizeRemainingIds(remainingIds = [], subProgress = {}) {
  const ids = [...new Set(remainingIds.filter(Boolean))]
  const weak = ids.filter(id => {
    const score = subProgress?.[id]?.quizScore
    return typeof score === 'number' && score < 80
  })
  const weakSet = new Set(weak)
  return [...weak, ...ids.filter(id => !weakSet.has(id))]
}

/**
 * @param {string[]} remainingIds 未完成小节 ID
 * @param {Object} options { date, todayCount }
 * @returns {{date:string, dayNumber:number, totalDays:number, todayTarget:string[], planText:string, source:'local'}}
 */
export function buildLocalPlan(remainingIds = [], options = {}) {
  const date = options.date || localDateStr()
  const todayCount = Math.max(1, Number(options.todayCount) || 4)
  const ids = [...new Set(remainingIds.filter(Boolean))]
  const targetCount = Math.min(todayCount, ids.length)
  const totalDays = Math.max(1, Math.ceil(ids.length / todayCount))

  const planText = ids.length
    ? `今天先完成 ${targetCount} 个单元，按每天 ${todayCount} 个的节奏，约 ${totalDays} 天完成剩余内容。`
    : '所有学习内容已完成，今天可以复习错题或自由练习。'

  return {
    date,
    dayNumber: 1,
    totalDays,
    todayTarget: ids.slice(0, targetCount),
    planText,
    source: 'local',
  }
}
