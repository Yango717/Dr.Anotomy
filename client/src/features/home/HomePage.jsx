import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import AIAvatar from '../../components/AIAvatar/AIAvatar'
import ProgressRing from '../../components/ProgressRing/ProgressRing'
import ChatPanel from '../../components/ChatPanel/ChatPanel'
import useProgressStore, { STEPS, STEP_LABELS } from '../../stores/progressStore'
import { aiApi } from '../../utils/api'
import './HomePage.css'

export default function HomePage() {
  const navigate = useNavigate()
  const {
    chapters, subProgress, overallProgress, aiSuggestion,
    dailyPlan, setDailyPlan, setAiSuggestion, getNextPlanItem
  } = useProgressStore()
  const [expandedChapter, setExpandedChapter] = useState(null)
  const [planLoading, setPlanLoading] = useState(false)

  const toggleChapter = (chId) => {
    setExpandedChapter(prev => prev === chId ? null : chId)
  }

  // 收集所有子单元信息
  const allSubs = []
  Object.entries(chapters).forEach(([chId, ch]) => {
    ch.subsections.forEach(sub => allSubs.push({ ...sub, chapterId: chId }))
  })
  const totalUnits = allSubs.length
  const completedUnits = allSubs.filter(s => subProgress[s.id]?.step === STEPS.COMPLETE).length
  const remainingIds = allSubs
    .filter(s => !subProgress[s.id] || subProgress[s.id].step !== STEPS.COMPLETE)
    .map(s => s.id)

  // 首次加载：请求 AI 生成每日计划
  useEffect(() => {
    if (dailyPlan || remainingIds.length === 0) return
    setPlanLoading(true)
    aiApi.getDailyPlan(totalUnits, completedUnits, remainingIds, 1)
      .then(res => {
        if (res.plan) {
          setDailyPlan(res.plan)
          // 同步更新 AI 气泡建议
          const next = remainingIds[0]
          let nextInfo = null
          Object.values(chapters).forEach(ch => {
            const sub = ch.subsections.find(s => s.id === next)
            if (sub) nextInfo = sub
          })
          const hint = nextInfo
            ? `今日计划：${res.plan.todayTarget?.length || 0}个单元。先从「${nextInfo.title}」开始吧！`
            : '今日学习计划已就绪，点击上方头像查看详情。'
          setAiSuggestion(hint)
        }
      })
      .catch(() => {
        setAiSuggestion('准备好了吗？点击下方章节开始学习吧！')
      })
      .finally(() => setPlanLoading(false))
  }, []) // 只在首次加载执行

  // 获取下一个计划项用于快捷跳转
  const nextPlanItem = getNextPlanItem()

  // 计算章节完成度
  const getChapterStats = (chId) => {
    const ch = chapters[chId]
    if (!ch) return { done: 0, total: 0, percent: 0 }
    const subs = ch.subsections
    const total = subs.length
    const done = subs.filter(s => subProgress[s.id]?.step === STEPS.COMPLETE).length
    const inProgress = subs.filter(s => {
      const step = subProgress[s.id]?.step
      return step && step !== STEPS.FLASHCARD && step !== STEPS.COMPLETE
    }).length
    return { done, total, inProgress, percent: total > 0 ? Math.round((done / total) * 100) : 0 }
  }

  const chapterIds = Object.keys(chapters)

  // 计划中今日目标的完成情况
  const todayDone = (dailyPlan?.todayTarget || []).filter(id =>
    subProgress[id]?.step === STEPS.COMPLETE
  ).length
  const todayTotal = dailyPlan?.todayTarget?.length || 0

  return (
    <div className="home-page">
      {/* 顶栏 */}
      <header className="home-header">
        <div className="home-logo">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <circle cx="14" cy="14" r="13" stroke="var(--color-primary)" strokeWidth="2" />
            <path d="M9 14h10M14 9v10" stroke="var(--color-primary)" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <h1 className="home-logo__text">解剖闪背</h1>
        </div>
      </header>

      {/* AI 智能体 */}
      <AIAvatar />

      {/* 整体进度 */}
      <section className="home-progress">
        <h2 className="home-section-title">学习进度</h2>
        <ProgressRing progress={overallProgress} size={100} strokeWidth={6} />
        <p className="home-progress__detail">{completedUnits}/{totalUnits} 单元已完成</p>
      </section>

      {/* 妍学姐的今日计划 */}
      {dailyPlan && (
        <section className="home-plan card">
          <div className="home-plan__header">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" strokeWidth="2">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
            </svg>
            <span className="home-plan__title">今日学习计划</span>
            <span className="home-plan__badge">
              {todayDone}/{todayTotal} 完成
            </span>
          </div>

          {/* 今日进度条 */}
          <div className="home-plan__bar">
            <div className="home-plan__bar-fill" style={{ width: `${todayTotal > 0 ? (todayDone / todayTotal) * 100 : 0}%` }} />
          </div>

          {/* AI 计划文字 */}
          {dailyPlan.planText && (
            <p className="home-plan__text">{dailyPlan.planText}</p>
          )}

          {/* 快捷跳转按钮 */}
          {nextPlanItem ? (
            <button
              className="home-plan__start btn btn-primary"
              onClick={() => navigate(`/study/${nextPlanItem.chapterId}/${nextPlanItem.id}`)}
            >
              继续学习「{nextPlanItem.title}」→
            </button>
          ) : remainingIds.length > 0 ? (
            <button
              className="home-plan__start btn btn-primary"
              onClick={() => {
                // fallback: 跳到任意未完成的
                const first = remainingIds[0]
                let chId = 'bone'
                Object.entries(chapters).forEach(([c, ch]) => {
                  if (ch.subsections.find(s => s.id === first)) chId = c
                })
                navigate(`/study/${chId}/${first}`)
              }}
            >
              开始今日学习 →
            </button>
          ) : (
            <div className="home-plan__done">
              <span>🎉 全部学习内容已完成！</span>
            </div>
          )}
        </section>
      )}

      {/* 加载中占位 */}
      {planLoading && !dailyPlan && (
        <section className="home-plan card">
          <div className="home-plan__header">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" strokeWidth="2">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
            </svg>
            <span className="home-plan__title">妍学姐正在制定今日计划...</span>
          </div>
          <div className="home-plan__loading">
            <span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" />
          </div>
        </section>
      )}

      {/* 章节列表 */}
      <section className="home-chapters">
        <h2 className="home-section-title">运动系统</h2>
        {chapterIds.map(chId => {
          const ch = chapters[chId]
          const stats = getChapterStats(chId)
          const isExpanded = expandedChapter === chId

          return (
            <div key={chId} className="home-chapter">
              <div className="chapter-head card" onClick={() => toggleChapter(chId)}>
                <div className="chapter-head__info">
                  <h3 className="chapter-head__title">{ch.title}</h3>
                  <p className="chapter-head__sub">{ch.subtitle}</p>
                </div>
                <div className="chapter-head__right">
                  <div className="chapter-head__progress-mini">
                    <span className="chapter-head__percent">{stats.percent}%</span>
                    <span className="chapter-head__count">{stats.done}/{stats.total} 单元</span>
                  </div>
                  <svg
                    className={`chapter-head__chevron${isExpanded ? ' chapter-head__chevron--open' : ''}`}
                    width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </div>
              </div>

              <div className="chapter-progress-bar">
                <div className="chapter-progress-fill" style={{ width: `${stats.percent}%` }} />
              </div>

              {isExpanded && (
                <div className="chapter-subs">
                  {ch.subsections.map(sub => {
                    const p = subProgress[sub.id] || { step: STEPS.FLASHCARD }
                    const isComplete = p.step === STEPS.COMPLETE
                    const isStarted = p.step !== STEPS.FLASHCARD || p.flashcardDone > 0
                    const isToday = dailyPlan?.todayTarget?.includes(sub.id)

                    return (
                      <button
                        key={sub.id}
                        className={`chapter-sub${isComplete ? ' chapter-sub--done' : ''}${!isStarted && !isComplete ? ' chapter-sub--new' : ''}${isToday && !isComplete ? ' chapter-sub--today' : ''}`}
                        onClick={() => navigate(`/study/${chId}/${sub.id}`)}
                      >
                        <div className="chapter-sub__dot">
                          {isComplete ? (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                          ) : isToday ? (
                            <span className="chapter-sub__dot-today">★</span>
                          ) : (
                            <span>{isStarted ? '▸' : ''}</span>
                          )}
                        </div>
                        <div className="chapter-sub__info">
                          <span className="chapter-sub__title">{sub.title}</span>
                          <span className="chapter-sub__step">{isComplete ? '已完成' : isToday ? '今日计划' : STEP_LABELS[p.step]}</span>
                        </div>
                        <svg className="chapter-sub__arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <polyline points="9 18 15 12 9 6" />
                        </svg>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </section>

      <ChatPanel />
    </div>
  )
}
