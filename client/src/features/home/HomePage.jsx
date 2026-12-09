import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import AIAvatar from '../../components/AIAvatar/AIAvatar'
import ProgressRing from '../../components/ProgressRing/ProgressRing'
import ChatPanel from '../../components/ChatPanel/ChatPanel'
import useProgressStore, { STEPS, STEP_LABELS } from '../../stores/progressStore'
import useChatStore from '../../stores/chatStore'
import useUserStore from '../../stores/userStore'
import { aiApi } from '../../utils/api'
import { buildLocalPlan, localDateStr, prioritizeRemainingIds } from '../../utils/plan'
import './HomePage.css'

export default function HomePage() {
  const navigate = useNavigate()
  const {
    chapters, subProgress, overallProgress, aiSuggestion,
    dailyPlan, setDailyPlan, setAiSuggestion, getNextPlanItem, todayStats,
    streakDays, points, unitsLoaded,
  } = useProgressStore()
  const { hasIntroduced, markIntroduced, addAssistantMessage, openChat } = useChatStore()
  const { name, hasName, setName } = useUserStore()
  const [expandedChapter, setExpandedChapter] = useState(null)
  const [planLoading, setPlanLoading] = useState(false)
  const [planExpanded, setPlanExpanded] = useState(false)

  // A1 名字弹窗
  const [showNameModal, setShowNameModal] = useState(!hasName)
  const [nameInput, setNameInput] = useState('')
  const [nameResolved, setNameResolved] = useState(hasName)

  // 桥接 state：避免在 StrictMode 下 async effect 中直接调 Zustand action
  const [greetingText, setGreetingText] = useState(null)
  const initDone = useRef(false)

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

  // 计划优先安排测验分 <80 的薄弱小节
  const orderedRemainingIds = prioritizeRemainingIds(remainingIds, subProgress)
  const weakTitles = orderedRemainingIds
    .filter(id => {
      const score = subProgress[id]?.quizScore
      return typeof score === 'number' && score < 80
    })
    .map(id => allSubs.find(s => s.id === id)?.title)
    .filter(Boolean)
    .slice(0, 5)

  // === Effect 1: 获取问候语 + 每日计划（纯数据获取，不操作 Zustand/聊天） ===
  useEffect(() => {
    if (!nameResolved || !unitsLoaded) return // 等名字 + 全部单元加载完，确保总数/进度准确
    let cancelled = false
    const uName = useUserStore.getState().name
    const today = localDateStr()

    // 计划过期 / 没有计划 / 只有本地兜底计划 → 先立即给一份本地计划，再尝试用 AI 升级
    const needPlan = !dailyPlan || dailyPlan.date !== today || dailyPlan.source === 'local'
    if (needPlan) {
      setDailyPlan(buildLocalPlan(orderedRemainingIds, { date: today }))
    }

    const applyAiPlan = (plan) => setDailyPlan({
      ...plan,
      planText: plan.planText || plan.text || '',
      date: today,
      source: 'ai',
    })

    const init = async () => {
      if (!hasIntroduced) {
        // 首次访问：获取 AI 自我介绍
        let text = uName
          ? `嗨～${uName}！我是妍学姐呀！欢迎来到解剖智学～让我来陪你一起学习吧！`
          : '嗨～我是妍学姐呀！欢迎来到解剖智学～让我来陪你一起学习吧！'
        try {
          const res = await aiApi.getGreeting(true, completedUnits, totalUnits, todayStats, uName)
          if (!cancelled && res.greeting) text = res.greeting
        } catch { /* 用 fallback 文案 */ }

        if (!cancelled) setGreetingText(text)

        // 同时请求每日计划（失败时保留上面的本地计划）
        if (needPlan && remainingIds.length > 0) {
          setPlanLoading(true)
          try {
            const planRes = await aiApi.getDailyPlan(totalUnits, completedUnits, orderedRemainingIds, 1, weakTitles)
            if (!cancelled && planRes.plan) applyAiPlan(planRes.plan)
          } catch { /* 静默失败，保留本地计划 */ }
          if (!cancelled) setPlanLoading(false)
        }
      } else {
        // 再次访问：进度感知问候 → 气泡显示
        try {
          const res = await aiApi.getGreeting(false, completedUnits, totalUnits, todayStats, uName)
          if (!cancelled && res.greeting) setAiSuggestion(res.greeting)
        } catch {
          if (!cancelled) setAiSuggestion('欢迎回来～继续学习吧！')
        }

        // 首次请求每日计划（失败时保留本地计划）
        if (needPlan && remainingIds.length > 0) {
          setPlanLoading(true)
          try {
            const planRes = await aiApi.getDailyPlan(totalUnits, completedUnits, orderedRemainingIds, 1, weakTitles)
            if (!cancelled && planRes.plan) {
              applyAiPlan(planRes.plan)
              const next = orderedRemainingIds[0]
              let nextInfo = null
              Object.values(chapters).forEach(ch => {
                const sub = ch.subsections.find(s => s.id === next)
                if (sub) nextInfo = sub
              })
              if (nextInfo) {
                setAiSuggestion(`今日计划：${planRes.plan.todayTarget?.length || 0}个单元。先从「${nextInfo.title}」开始吧！`)
              }
            }
          } catch {
            if (!cancelled) setAiSuggestion('准备好了吗？点击下方章节开始学习吧！')
          }
          if (!cancelled) setPlanLoading(false)
        }
      }
    }

    init()
    return () => { cancelled = true }
  }, [nameResolved, unitsLoaded]) // 名字确定 + 单元加载完成后执行一次

  // === Effect 2: 收到问候语后，打开聊天面板并展示 ===
  useEffect(() => {
    if (greetingText && !initDone.current) {
      initDone.current = true
      addAssistantMessage(greetingText)
      markIntroduced()
      // 用 microtask 延迟 openChat，确保 addAssistantMessage 的渲染先完成
      queueMicrotask(() => openChat())
    }
  }, [greetingText])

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

  // 完整计划清单：把今日目标 subId 解析为 {章节, 小节, 完成状态}
  const todayPlanItems = useMemo(() => {
    const list = []
    const targets = dailyPlan?.todayTarget || []
    Object.entries(chapters).forEach(([chId, ch]) => {
      ch.subsections.forEach(sub => {
        if (targets.includes(sub.id)) {
          list.push({
            id: sub.id,
            title: sub.title,
            chapterTitle: ch.title,
            done: subProgress[sub.id]?.step === STEPS.COMPLETE,
          })
        }
      })
    })
    // 若个别目标没解析到，按 id 兜底显示
    targets.forEach(id => {
      if (!list.some(i => i.id === id)) list.push({ id, title: id, chapterTitle: '', done: subProgress[id]?.step === STEPS.COMPLETE })
    })
    return list
  }, [dailyPlan, chapters, subProgress])

  // A1 名字处理
  const submitName = () => {
    const n = nameInput.trim()
    if (n) setName(n)
    setShowNameModal(false)
    setNameResolved(true)
  }
  const skipName = () => {
    setShowNameModal(false)
    setNameResolved(true)
  }

  return (
    <div className="home-page">
      {/* A1 首次访问·名字弹窗 */}
      {showNameModal && (
        <div className="name-modal__overlay">
          <div className="name-modal card">
            <div className="name-modal__avatar">
              <img src="/yan-avatar.png" alt="妍学姐" />
            </div>
            <h3 className="name-modal__title">你好呀～我是妍学姐！</h3>
            <p className="name-modal__sub">先告诉我你的名字吧，方便我以后这样称呼你～</p>
            <input
              className="name-modal__input"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') submitName() }}
              placeholder="输入你的名字 / 昵称"
              maxLength={12}
              autoFocus
            />
            <div className="name-modal__actions">
              <button className="btn btn-ghost" onClick={skipName}>先跳过</button>
              <button className="btn btn-primary" onClick={submitName} disabled={!nameInput.trim()}>
                就这么叫我～
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 顶栏 */}
      <header className="home-header">
        <div className="home-logo">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <circle cx="14" cy="14" r="13" stroke="var(--color-primary)" strokeWidth="2" />
            <path d="M9 14h10M14 9v10" stroke="var(--color-primary)" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <h1 className="home-logo__text">解剖智学</h1>
        </div>
      </header>

      {/* AI 智能体 */}
      <AIAvatar />

      {/* 整体进度 */}
      <section className="home-progress">
        <h2 className="home-section-title">{name ? `${name}的学习进度` : '学习进度'}</h2>
        <ProgressRing progress={overallProgress} size={100} strokeWidth={6} />
        <p className="home-progress__detail">{completedUnits}/{totalUnits} 单元已完成</p>

        {/* A2 打卡 + A3 积分 */}
        <div className="home-stats">
          <div className="home-stat">
            <span className="home-stat__icon">🔥</span>
            <span className="home-stat__value">{streakDays || 0}</span>
            <span className="home-stat__label">连续学习(天)</span>
          </div>
          <div className="home-stat">
            <span className="home-stat__icon">⭐</span>
            <span className="home-stat__value">{points || 0}</span>
            <span className="home-stat__label">学习积分</span>
          </div>
        </div>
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

          <div className="home-plan__bar">
            <div className="home-plan__bar-fill" style={{ width: `${todayTotal > 0 ? (todayDone / todayTotal) * 100 : 0}%` }} />
          </div>

          {dailyPlan.planText && (
            <p className="home-plan__text">{dailyPlan.planText}</p>
          )}

          {/* 完整计划展开栏 */}
          <button
            className="home-plan__toggle"
            onClick={() => setPlanExpanded(v => !v)}
            aria-expanded={planExpanded}
          >
            {planExpanded ? '收起完整计划 ▲' : '查看完整计划 ▼'}
          </button>

          {planExpanded && (
            <div className="home-plan__detail">
              <div className="home-plan__days">
                第 {dailyPlan.dayNumber || 1} 天 / 共 {dailyPlan.totalDays || 1} 天
              </div>
              {dailyPlan.planText && (
                <p className="home-plan__fulltext">{dailyPlan.planText}</p>
              )}
              <div className="home-plan__target">
                <h4 className="home-plan__target-title">今日目标 · {todayPlanItems.length} 个小节</h4>
                <ul className="home-plan__target-list">
                  {todayPlanItems.map(item => (
                    <li key={item.id} className={`home-plan__target-item${item.done ? ' home-plan__target-item--done' : ''}`}>
                      <span className="home-plan__target-status">{item.done ? '✓' : '○'}</span>
                      <span className="home-plan__target-text">
                        {item.chapterTitle ? `${item.chapterTitle} · ` : ''}{item.title}
                      </span>
                      {item.done && <span className="home-plan__target-flag">已完成</span>}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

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
                const first = orderedRemainingIds[0]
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
        <h2 className="home-section-title">学习章节</h2>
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
