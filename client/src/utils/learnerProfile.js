/**
 * 学习者档案：给 AI 一份“我最近学得怎么样”的上下文。
 * 只使用本地已有的进度/计划/诊断/错题，不额外请求后端。
 */

function findSub(chapters, id) {
  for (const ch of Object.values(chapters || {})) {
    const sub = ch.subsections?.find(s => s.id === id)
    if (sub) return { ...sub, chapterTitle: ch.title }
  }
  return null
}

export function buildLearnerProfile({
  name,
  chapters,
  subProgress,
  points,
  streakDays,
  dailyPlan,
  lastDiagnosis,
  messages,
  recentErrors,
}) {
  const allSubs = []
  for (const ch of Object.values(chapters || {})) {
    for (const sub of ch.subsections || []) allSubs.push({ ...sub, chapterTitle: ch.title })
  }
  const completed = allSubs.filter(s => subProgress[s.id]?.step === 'complete').length
  const total = allSubs.length

  const scored = allSubs
    .map(s => ({ ...s, score: subProgress[s.id]?.quizScore }))
    .filter(s => typeof s.score === 'number')
  const weakSubs = scored
    .filter(s => s.score < 80)
    .sort((a, b) => a.score - b.score)
    .slice(0, 5)

  const latestDiagnosis = lastDiagnosis || [...(messages || [])]
    .reverse()
    .find(m => m.type === 'diagnosis')?.data || null

  const plan = dailyPlan
    ? {
        planText: dailyPlan.planText || dailyPlan.text || '',
        todayTarget: dailyPlan.todayTarget || [],
        todayTargetTitles: (dailyPlan.todayTarget || [])
          .map(id => findSub(chapters, id)?.title)
          .filter(Boolean),
        dayNumber: dailyPlan.dayNumber || 1,
        totalDays: dailyPlan.totalDays || 1,
      }
    : null

  return {
    name: name || '',
    completed,
    total,
    percent: total ? Math.round((completed / total) * 100) : 0,
    points: points || 0,
    streakDays: streakDays || 0,
    weakSubs: weakSubs.map(s => ({ id: s.id, title: s.title, chapterTitle: s.chapterTitle, score: s.score })),
    plan,
    latestDiagnosis: latestDiagnosis
      ? {
          summary: latestDiagnosis.summary || '',
          weakPoints: (latestDiagnosis.weakPoints || []).map(w => w.topic).filter(Boolean).slice(0, 5),
          overallAccuracy: latestDiagnosis.overallAccuracy,
        }
      : null,
    recentErrors: (recentErrors || []).slice(0, 3).map(e => String(e.question || '').slice(0, 80)),
  }
}

export function formatLearnerProfileText(profile) {
  if (!profile) return ''
  const lines = ['【学习者档案】']
  if (profile.name) lines.push(`姓名：${profile.name}`)
  lines.push(`进度：完成 ${profile.completed}/${profile.total} 个单元（${profile.percent}%）；连续学习 ${profile.streakDays} 天；积分 ${profile.points}。`)
  if (profile.weakSubs?.length) {
    lines.push(`薄弱小节：${profile.weakSubs.map(s => `${s.title}（${s.score}分）`).join('、')}。`)
  }
  if (profile.plan) {
    lines.push(`今日计划：${profile.plan.planText || '暂无计划文本'}（第 ${profile.plan.dayNumber}/${profile.plan.totalDays} 天，目标 ${profile.plan.todayTarget.length} 个单元）。`)
    if (profile.plan.todayTargetTitles?.length) {
      lines.push(`今日目标单元：${profile.plan.todayTargetTitles.join('、')}。`)
    }
  }
  if (profile.latestDiagnosis?.summary) {
    lines.push(`最近诊断：${profile.latestDiagnosis.summary}${profile.latestDiagnosis.weakPoints?.length ? ` 薄弱点：${profile.latestDiagnosis.weakPoints.join('、')}` : ''}。`)
  }
  if (profile.recentErrors?.length) {
    lines.push(`最近错题：${profile.recentErrors.join('；')}。`)
  }
  return lines.join('\n')
}
