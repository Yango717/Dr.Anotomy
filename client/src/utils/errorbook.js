/**
 * 错题本展示：同一道题重复错只显示一条，并按真实单元标题分组。
 */

/**
 * @param {Array} errors 服务端按 created_at DESC 返回
 * @returns {Array} 去重后的错题，attempts = 错误次数
 */
export function dedupeErrors(errors = []) {
  const seen = new Map()
  const out = []

  for (const err of errors) {
    const key = err.questionId != null
      ? `q:${err.questionId}`
      : `t:${err.question || ''}|${err.correctAnswer || ''}`

    if (seen.has(key)) {
      seen.get(key).attempts += 1
      continue
    }

    const item = { ...err, attempts: 1 }
    seen.set(key, item)
    out.push(item)
  }

  return out
}

/**
 * @param {Array} errors 去重后的错题
 * @param {Object} unitTitles { [unitId]: title }
 * @returns {Array<{unitId,label,items}>}
 */
export function groupErrorsByUnit(errors = [], unitTitles = {}) {
  const groups = new Map()

  for (const err of errors) {
    const unitId = err.unitId || 'other'
    if (!groups.has(unitId)) {
      groups.set(unitId, {
        unitId,
        label: unitTitles[unitId] || '其他',
        items: [],
      })
    }
    groups.get(unitId).items.push(err)
  }

  return [...groups.values()]
}
