import { useState, useEffect, useMemo, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import useProgressStore, { STEPS, STEP_ORDER, STEP_LABELS, POINTS } from '../../stores/progressStore'
import useChatStore from '../../stores/chatStore'
import FlashCard from '../../components/FlashCard/FlashCard'
import ChatPanel from '../../components/ChatPanel/ChatPanel'
import { contentApi, quizApi, aiApi } from '../../utils/api'
import { LEGACY_ATLAS_SUBSECTION_MAP } from '../../utils/atlasSubsectionMap'
import { resolveSourceLink } from '../../utils/sourceLinks'
import { stripMarkdown } from '../../utils/text'
import './StudyPage.css'

/**
 * 统一学习页面 — 5步学习流程
 * ① 知识闪卡 → ② 图谱闪卡 → ③ 章节测验 → ④ 错题复测 → ⑤ 刷题巩固
 */
export default function StudyPage() {
  const { unitId, subId } = useParams()
  const navigate = useNavigate()
  const { chapters, getSubProgress, advanceSubStep, updateSubProgress, awardPoints } = useProgressStore()

  const subInfo = useMemo(() => {
    const ch = chapters[unitId]
    if (!ch) return null
    return ch.subsections.find(s => s.id === subId) || null
  }, [chapters, unitId, subId])

  const progress = getSubProgress(subId)
  const currentStep = progress.step

  // 各步骤数据
  const [flashcards, setFlashcards] = useState([])
  const [atlasCards, setAtlasCards] = useState([])
  const [quizQuestions, setQuizQuestions] = useState([])
  const [drillQuestions, setDrillQuestions] = useState([])
  const [loading, setLoading] = useState(true)

  // 闪卡状态
  const [fcIndex, setFcIndex] = useState(0)
  const [fcStudied, setFcStudied] = useState(new Set())

  // 占位系统判定（unitId 带占位标记或数据为空时）
  const isPlaceholder = !['bone', 'muscle'].includes(unitId)
  const hasNoData = flashcards.length === 0 && atlasCards.length === 0 && quizQuestions.length === 0

  // 测验状态（从已持久化的 subProgress 恢复，刷新不丢复测题）
  const [quizAnswers, setQuizAnswers] = useState({})
  const [quizSubmitted, setQuizSubmitted] = useState(!!progress.quizSubmitted)
  const [quizErrors, setQuizErrors] = useState(
    Array.isArray(progress.retestQuestions) ? progress.retestQuestions : []
  )
  const [quizStat, setQuizStat] = useState(
    progress.quizStat || { correct: 0, total: 0 }
  ) // 客观题得分（来自服务端）

  // 图谱浏览状态
  const [atlasCardIndex, setAtlasCardIndex] = useState(0)
  const [atlasImgIndex, setAtlasImgIndex] = useState(0)
  const [lightboxSrc, setLightboxSrc] = useState(null)

  // AI 错因分析（同样持久化，刷新后还能看到）
  const [errorAnalysis, setErrorAnalysis] = useState(progress.errorAnalysis || '')
  const [errorAnalysisSources, setErrorAnalysisSources] = useState(
    Array.isArray(progress.errorAnalysisSources) ? progress.errorAnalysisSources : []
  )
  const [analyzingErrors, setAnalyzingErrors] = useState(false)

  // AI 步骤引导
  const [stepGuide, setStepGuide] = useState('')

  // 加载数据
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([
      contentApi.getFlashcards(unitId).catch(() => []),
      contentApi.getAtlas(unitId).catch(() => []),
      contentApi.getQuizQuestions(unitId, subInfo?.subsection, subInfo?.id).catch(() => []),
      contentApi.getQuizQuestions(unitId, subInfo?.subsection, subInfo?.id).catch(() => []), // 刷题巩固用独立抽样
    ]).then(([fc, at, qq, drill]) => {
      if (cancelled) return

      // 按子单元过滤闪卡：
      // 优先用 subsectionTags（同一内容池里只取与本小节相关的内容）；
      // 标签命中不足 2 条时回退到原来的共享池，避免单元内容过少。
      const subName = subInfo?.subsection || ''
      const subTitle = subInfo?.title || ''
      const tagged = fc.filter(c => Array.isArray(c.subsectionTags) && c.subsectionTags.includes(subId))
      let filtered = tagged.length >= 2 ? tagged : fc.filter(c => c.subsection === subName)
      if (filtered.length === 0) {
        // 尝试标题匹配
        filtered = fc.filter(c =>
          c.front?.includes(subTitle) ||
          c.tags?.some(t => subTitle.includes(t)) ||
          c.subsection?.includes(subTitle)
        )
      }
      // 最终 fallback：取该章节前 8 张
      setFlashcards(filtered.length > 0 ? filtered : fc.slice(0, 8))

      // 图谱：新系统用 units.json 的 atlas 映射；运动系统用共享的旧版映射
      const mappedIds = LEGACY_ATLAS_SUBSECTION_MAP[subId]
        || (Array.isArray(subInfo?.atlas) && subInfo.atlas.length ? subInfo.atlas : null)
      let filteredAtlas = mappedIds
        ? at.filter(c => mappedIds.includes(c.id))
        : []  // 没有对应图谱的小节，显示空（可跳过）
      setAtlasCards(filteredAtlas)

      setQuizQuestions(qq)
      setDrillQuestions(Array.isArray(drill) ? drill : [])
      setLoading(false)

      // 请求 AI 学习建议
      aiApi.getSuggestion(unitId).then(res => {
        if (!cancelled && res.suggestion) {
          useProgressStore.getState().setAiSuggestion(res.suggestion)
        }
      }).catch(() => {})
    })
    return () => { cancelled = true }
  }, [unitId, subId, subInfo?.subsection, subInfo?.title])

  // ---- STEP 1: 知识闪卡 ----
  const handleFcNext = useCallback(() => {
    const card = flashcards[fcIndex]
    if (card) setFcStudied(prev => new Set([...prev, card.id]))
    if (fcIndex < flashcards.length - 1) {
      setFcIndex(fcIndex + 1)
    }
  }, [fcIndex, flashcards])

  // ---- AI 步骤引导：每次步骤切换时请求 ----
  useEffect(() => {
    if (!subId || !unitId || !subTitle || currentStep === STEPS.COMPLETE) return
    setStepGuide('') // 先清空，显示加载态
    const subT = subInfo?.title || ''
    let cancelled = false
    aiApi.getStepGuide(unitId, subId, currentStep, subT)
      .then(res => { if (!cancelled && res.guide) setStepGuide(res.guide) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [currentStep, unitId, subId])

  const handleFcComplete = useCallback(() => {
    updateSubProgress(subId, { flashcardDone: flashcards.length })
    awardPoints(subId, 'flashcard', POINTS.FLASHCARD) // A3 完成闪卡 +10
    advanceSubStep(subId)
  }, [subId, flashcards.length, updateSubProgress, advanceSubStep, awardPoints])

  // ---- STEP 2: 图谱闪卡 ----
  const handleAtlasComplete = useCallback(() => {
    advanceSubStep(subId)
  }, [subId, advanceSubStep])

  // ---- STEP 3: 测验 ----
  const handleQuizChoice = useCallback((qId, opt) => {
    if (quizSubmitted) return
    setQuizAnswers(prev => ({ ...prev, [qId]: opt }))
  }, [quizSubmitted])

  const handleQuizSubmit = useCallback(async () => {
    setQuizSubmitted(true)
    let noErrors = false // 是否全对，用于 A3 bonus

    // 如果有真实题库，提交到后端评分
    if (quizQuestions.length > 0) {
      try {
        // answers 以题目 ID 为 key；同时传本次展示的全部题目ID，未作答客观题计入错题
        const result = await quizApi.submitQuiz(unitId, quizAnswers, quizQuestions.map(q => q.id))
        const errorCards = quizQuestions.filter(q =>
          result.wrong?.some(w => w.id === q.id)
        )
        const stat = { correct: result.correct ?? 0, total: result.total ?? 0 }
        setQuizErrors(errorCards)
        setQuizStat(stat)
        noErrors = (result.total ?? 0) > 0 && (result.wrong?.length || 0) === 0
        // 把复测题与得分一起持久化：刷新/误导航后仍能继续第 4 步
        updateSubProgress(subId, {
          quizScore: result.score ?? result.correct,
          errors: result.wrong?.map(w => w.id) || [],
          quizSubmitted: true,
          retestQuestions: errorCards,
          quizStat: stat,
          errorAnalysis: '',
          errorAnalysisSources: [],
        })
        // 有错题时自动请求 AI 错因分析（严格有据，带来源）
        if (result.wrong?.length > 0) {
          setAnalyzingErrors(true)
          aiApi.analyzeErrors(unitId, result.wrong).then(res => {
            const analysis = res.analysis || ''
            const sources = Array.isArray(res.sources) ? res.sources : []
            setErrorAnalysis(analysis)
            setErrorAnalysisSources(sources)
            updateSubProgress(subId, { errorAnalysis: analysis, errorAnalysisSources: sources })
          }).catch(() => {
            setErrorAnalysis('')
            setErrorAnalysisSources([])
          }).finally(() => {
            setAnalyzingErrors(false)
          })
        }
      } catch {
        // 降级：本地简单判定（未作答即算错）
        const errors = quizQuestions.filter(q => !quizAnswers[q.id])
        const stat = { correct: quizQuestions.length - errors.length, total: quizQuestions.length }
        const scored = quizQuestions.length > 0
          ? Math.round(((quizQuestions.length - errors.length) / quizQuestions.length) * 100)
          : 0
        setQuizErrors(errors)
        setQuizStat(stat)
        noErrors = errors.length === 0
        updateSubProgress(subId, {
          quizScore: scored,
          errors: errors.map(e => e.id),
          quizSubmitted: true,
          retestQuestions: errors,
          quizStat: stat,
          errorAnalysis: '',
          errorAnalysisSources: [],
        })
      }
    } else {
      // 闪卡回问模式：本地判定
      const errors = []
      flashcards.slice(0, 5).forEach((card) => {
        const userAns = quizAnswers[card.id]
        if (!userAns) errors.push(card)
      })
      const fcTotal = flashcards.slice(0, 5).length
      const stat = { correct: fcTotal - errors.length, total: fcTotal }
      const scored = fcTotal > 0
        ? Math.round(((fcTotal - errors.length) / fcTotal) * 100)
        : 0
      setQuizErrors(errors)
      setQuizStat(stat)
      noErrors = errors.length === 0
      updateSubProgress(subId, {
        quizScore: scored,
        errors: errors.map(e => e.id),
        quizSubmitted: true,
        retestQuestions: errors,
        quizStat: stat,
        errorAnalysis: '',
        errorAnalysisSources: [],
      })
    }

    // A3 积分：完成测验 +20，全对额外 +15
    awardPoints(subId, 'quiz', POINTS.QUIZ)
    if (noErrors) awardPoints(subId, 'bonus', POINTS.QUIZ_BONUS)

    advanceSubStep(subId)
  }, [quizQuestions, flashcards, quizAnswers, unitId, subId, updateSubProgress, advanceSubStep, awardPoints])

  // ---- STEP 4: 错题复测 ----
  const [retestDone, setRetestDone] = useState(false)
  const handleRetestComplete = useCallback(() => {
    setRetestDone(true)
    // 复测完成，清掉持久化的复测上下文，避免下次进入时展示旧题
    updateSubProgress(subId, {
      quizSubmitted: false,
      retestQuestions: [],
      quizStat: null,
      errorAnalysis: '',
      errorAnalysisSources: [],
    })
    advanceSubStep(subId)
  }, [subId, updateSubProgress, advanceSubStep])

  // 旧版本遗留的 retest 状态：没有复测题，回到测验步骤重做
  const handleRestartQuiz = useCallback(() => {
    updateSubProgress(subId, {
      step: STEPS.QUIZ,
      quizSubmitted: false,
      retestQuestions: [],
      quizStat: null,
      errorAnalysis: '',
      errorAnalysisSources: [],
    })
    setQuizSubmitted(false)
    setQuizErrors([])
    setQuizStat({ correct: 0, total: 0 })
    setErrorAnalysis('')
    setErrorAnalysisSources([])
  }, [subId, updateSubProgress])

  // ---- STEP 5: 刷题 ----
  const [drillDone, setDrillDone] = useState(false)
  const handleDrillComplete = useCallback(() => {
    setDrillDone(true)
    advanceSubStep(subId)

    // 记录今日统计
    const progress = getSubProgress(subId)
    const score = progress.quizScore
    useProgressStore.getState().recordTodayComplete(subId, typeof score === 'number' ? score : null)

    // 计算剩余
    const state = useProgressStore.getState()
    const allSubs = []
    Object.values(state.chapters).forEach(ch => {
      ch.subsections.forEach(s => allSubs.push(s))
    })
    const remaining = allSubs.filter(s => {
      const p = state.subProgress[s.id]
      return !p || p.step !== STEPS.COMPLETE
    }).length

    // 请求 AI 学后点评
    const stats = useProgressStore.getState().todayStats
    aiApi.getStudyReview(subInfo?.title || '', stats, remaining)
      .then(res => {
        if (res.review) {
          const store = useChatStore.getState()
          store.addAssistantMessage(res.review)
          if (remaining > 0) {
            const next = useProgressStore.getState().getNextPlanItem()
            if (next) {
              store.addAssistantMessage(`下一个学习单元：「${next.title}」\n返回学习地图继续今日计划吧！`)
            }
          }
          store.openChat()
        }
      })
      .catch(() => {})
  }, [subId, advanceSubStep, subInfo])

  // 已完成小节：重新学习（保留历史积分，不重复加分）
  const handleRestartSub = useCallback(() => {
    updateSubProgress(subId, {
      step: STEPS.FLASHCARD,
      flashcardDone: 0,
      quizScore: null,
      errors: [],
      quizSubmitted: false,
      retestQuestions: [],
      quizStat: null,
      errorAnalysis: '',
      errorAnalysisSources: [],
    })
    setFcIndex(0)
    setQuizAnswers({})
    setQuizSubmitted(false)
    setQuizErrors([])
    setQuizStat({ correct: 0, total: 0 })
    setErrorAnalysis('')
    setErrorAnalysisSources([])
    setRetestDone(false)
    setDrillDone(false)
  }, [subId, updateSubProgress])

  // 路由跳到另一个小节时，恢复该小节自己的测验/复测上下文（组件可能被复用）
  useEffect(() => {
    const p = getSubProgress(subId)
    setQuizSubmitted(!!p.quizSubmitted)
    setQuizErrors(Array.isArray(p.retestQuestions) ? p.retestQuestions : [])
    setQuizStat(p.quizStat || { correct: 0, total: 0 })
    setErrorAnalysis(p.errorAnalysis || '')
    setErrorAnalysisSources(Array.isArray(p.errorAnalysisSources) ? p.errorAnalysisSources : [])
    setQuizAnswers({})
    setFcIndex(0)
    setAtlasCardIndex(0)
    setAtlasImgIndex(0)
    setRetestDone(false)
    setDrillDone(false)
  }, [subId, getSubProgress])

  // ---- 渲染 ----
  const stepIndex = STEP_ORDER.indexOf(currentStep)
  const totalSteps = STEP_ORDER.length - 1 // 不含 COMPLETE
  const chapterTitle = chapters[unitId]?.title || ''
  const subTitle = subInfo?.title || ''

  // 格式化选择题正确答案
  const formatCorrectOption = (q) => {
    const answer = q.answer || ''
    const opts = (q.options || []).map(o =>
      typeof o === 'string' ? { key: o.charAt(0), text: o } : o
    )
    const matched = opts
      .filter(o => answer.includes(o.key))
      .map(o => `${o.key}. ${o.text}`)
    return matched.length > 0 ? matched.join('；') : answer
  }

  if (loading) {
    return (
      <div className="study-page">
        <div className="study-loading">加载中...</div>
      </div>
    )
  }

  // 已完成
  if (currentStep === STEPS.COMPLETE) {
    return (
      <div className="study-page">
        <header className="study-header">
          <button className="study-back" onClick={() => navigate('/')}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
          </button>
          <h2 className="study-title">{chapterTitle} · {subTitle}</h2>
        </header>
        <div className="study-complete">
          <div className="study-complete__icon">✓</div>
          <h3>本单元学习完成！</h3>
          <p>你已完成「{subTitle}」的全部学习步骤</p>
          <button className="btn btn-primary" onClick={() => navigate('/')} style={{ width: '100%' }}>
            返回学习地图
          </button>
          <button className="btn btn-ghost" onClick={handleRestartSub} style={{ width: '100%', marginTop: 'var(--space-sm)' }}>
            重新学习本节
          </button>
        </div>
      </div>
    )
  }

  // 占位系统空数据友好页
  if (isPlaceholder && hasNoData) {
    return (
      <div className="study-page">
        <header className="study-header">
          <button className="study-back" onClick={() => navigate('/')}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <h2 className="study-title">{chapterTitle} · {subTitle}</h2>
        </header>
        <div className="study-empty-placeholder" style={{ padding: '32px 16px', textAlign: 'center' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>📚</div>
          <h3 style={{ marginBottom: '8px', color: 'var(--color-text-primary)' }}>内容准备中</h3>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '14px', lineHeight: '1.6' }}>
            本系统正在紧张整理中，敬请期待！<br />
            目前可体验「骨学」与「肌学」完整学习流程。
          </p>
        </div>
        <ChatPanel />
      </div>
    )
  }

  return (
    <div className="study-page">
      {/* 顶栏 */}
      <header className="study-header">
        <button className="study-back" onClick={() => navigate('/')}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <h2 className="study-title">{chapterTitle} · {subTitle}</h2>
        <button className="study-ai-btn" onClick={() => useChatStore.getState().openChat()} title="问妍学姐">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </button>
      </header>

      {/* 步骤指示器 */}
      <div className="study-stepper">
        {STEP_ORDER.slice(0, totalSteps).map((step, i) => (
          <div key={step} className={`study-step${i < stepIndex ? ' study-step--done' : ''}${i === stepIndex ? ' study-step--active' : ''}`}>
            <div className="study-step__dot">
              {i < stepIndex ? (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
              ) : (
                <span>{i + 1}</span>
              )}
            </div>
            <span className="study-step__label">{STEP_LABELS[step]}</span>
          </div>
        ))}
      </div>

      {/* 妍学姐引导 */}
      {stepGuide ? (
        <div className="study-guide">
          <div className="study-guide__avatar">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" strokeWidth="2">
              <circle cx="12" cy="8" r="5" /><path d="M3 21v-1a6 6 0 0 1 12 0v1" />
            </svg>
          </div>
          <p className="study-guide__text">{stepGuide}</p>
        </div>
      ) : currentStep !== STEPS.COMPLETE ? (
        <div className="study-guide study-guide--loading">
          <div className="study-guide__avatar">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" strokeWidth="2">
              <circle cx="12" cy="8" r="5" /><path d="M3 21v-1a6 6 0 0 1 12 0v1" />
            </svg>
          </div>
          <div className="study-guide__loading">
            <span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" />
          </div>
        </div>
      ) : null}

      {/* 步骤内容 */}
      <div className="study-content">
        {/* ① 知识闪卡 */}
        {currentStep === STEPS.FLASHCARD && (
          flashcards.length > 0 ? (
            <div className="study-flashcards">
              <FlashCard
                front={flashcards[fcIndex].front}
                back={flashcards[fcIndex].back}
                frontLabel="问题"
                backLabel="答案"
              />
              <div className="study-flashcards__nav">
                <button className="btn btn-ghost" onClick={() => setFcIndex(Math.max(0, fcIndex - 1))} disabled={fcIndex === 0}>
                  上一张
                </button>
                <span className="study-flashcards__counter">
                  {fcIndex + 1} / {flashcards.length}
                </span>
                {fcIndex < flashcards.length - 1 ? (
                  <button className="btn btn-primary" onClick={handleFcNext}>下一张</button>
                ) : (
                  <button className="btn btn-primary" onClick={handleFcComplete}>
                    完成闪卡
                  </button>
                )}
              </div>
              <div className="study-progress-bar">
                <div className="study-progress-fill" style={{ width: `${((fcIndex + 1) / flashcards.length) * 100}%` }} />
              </div>
            </div>
          ) : (
            <div className="study-atlas__empty">
              <p>本单元暂无闪卡内容，跳过此步骤</p>
              <button className="btn btn-primary" onClick={handleFcComplete} style={{ width: '100%' }}>
                继续
              </button>
            </div>
          )
        )}

        {/* ② 图谱闪卡 */}
        {currentStep === STEPS.ATLAS && (
          <div className="study-atlas">
            {atlasCards.length > 0 ? (
              (() => {
                const card = atlasCards[atlasCardIndex]
                const imgs = card.imageUrls || []
                const structs = card.structures || []
                return (
                  <>
                    {/* 图谱导航标题 */}
                    <div className="study-atlas__nav-title">
                      <span className="study-atlas__counter">{atlasCardIndex + 1} / {atlasCards.length}</span>
                      <h4 className="study-atlas-item__title">{card.title}</h4>
                    </div>

                    {/* 进度条 */}
                    <div className="study-progress-bar" style={{ marginBottom: 'var(--space-md)' }}>
                      <div className="study-progress-fill" style={{ width: `${((atlasCardIndex + 1) / atlasCards.length) * 100}%` }} />
                    </div>

                    {/* 图片展示区 — 多图切换 */}
                    <div className="study-atlas-item">
                      {imgs.length > 0 ? (
                        <div
                          className="study-atlas-item__image"
                          onClick={() => setLightboxSrc(imgs[atlasImgIndex] || imgs[0])}
                        >
                          <img
                            src={imgs[atlasImgIndex] || imgs[0]}
                            alt={`${card.title} - 图${atlasImgIndex + 1}`}
                            loading="lazy"
                            draggable={false}
                          />
                          {/* 点击放大提示 */}
                          <div className="study-atlas-item__zoom-hint">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                              <line x1="11" y1="8" x2="11" y2="14" /><line x1="8" y1="11" x2="14" y2="11" />
                            </svg>
                            <span>点击查看大图</span>
                          </div>
                        </div>
                      ) : (
                        <div className="study-atlas-item__placeholder">
                          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--color-text-secondary)" strokeWidth="1.5">
                            <rect x="3" y="3" width="18" height="18" rx="2" />
                            <circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" />
                          </svg>
                          <p>暂无图片</p>
                        </div>
                      )}

                      {/* 多图切换指示器 */}
                      {imgs.length > 1 && (
                        <div className="study-atlas-item__dots">
                          {imgs.map((_, di) => (
                            <button
                              key={di}
                              className={`study-atlas-item__dot${di === atlasImgIndex ? ' study-atlas-item__dot--active' : ''}`}
                              onClick={() => setAtlasImgIndex(di)}
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 标签 */}
                    {(card.tags || []).length > 0 && (
                      <div className="study-atlas-item__tags" style={{ marginTop: 'var(--space-sm)' }}>
                        {card.tags.map(t => (
                          <span key={t} className="study-atlas-item__tag">{t}</span>
                        ))}
                      </div>
                    )}

                    {/* 重点识记结构 — 带编号 */}
                    {structs.length > 0 && (
                      <div className="study-atlas-item__structures">
                        <h5 className="study-atlas-item__struct-label">重点识记结构（{structs.length}个）</h5>
                        <div className="study-atlas-item__struct-list">
                          {structs.map((s, i) => (
                            <div key={i} className="study-atlas-item__struct">
                              <div className="study-atlas-item__struct-head">
                                <span className="study-atlas-item__struct-num">{i + 1}</span>
                                <span className="study-atlas-item__struct-name">{s.label}</span>
                              </div>
                              {s.desc && <span className="study-atlas-item__struct-desc">{s.desc}</span>}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 图谱导航按钮 */}
                    <div className="study-atlas__controls">
                      <button
                        className="btn btn-ghost"
                        disabled={atlasCardIndex === 0}
                        onClick={() => { setAtlasCardIndex(atlasCardIndex - 1); setAtlasImgIndex(0) }}
                      >
                        上一张
                      </button>
                      {atlasCardIndex < atlasCards.length - 1 ? (
                        <button
                          className="btn btn-primary"
                          onClick={() => { setAtlasCardIndex(atlasCardIndex + 1); setAtlasImgIndex(0) }}
                        >
                          下一张
                        </button>
                      ) : (
                        <button className="btn btn-primary" onClick={handleAtlasComplete}>
                          完成图谱识记
                        </button>
                      )}
                    </div>
                  </>
                )
              })()
            ) : (
              <div className="study-atlas__empty">
                <p>本单元暂无图谱内容</p>
                <button className="btn btn-primary" onClick={handleAtlasComplete} style={{ width: '100%' }}>
                  跳过，进入测验
                </button>
              </div>
            )}
          </div>
        )}

        {/* ③ 章节测验 */}
        {currentStep === STEPS.QUIZ && !quizSubmitted && (
          <div className="study-quiz">
            {quizQuestions.length > 0 ? (
              <>
                <p className="study-quiz__intro">共 {quizQuestions.length} 道题，认真作答：</p>
                {quizQuestions.map((q, qi) => {
                  // 统一选项格式：支持 {key, text} 对象数组和纯字符串数组
                  const opts = (q.options || []).map(o =>
                    typeof o === 'string' ? { key: o.charAt(0), text: o } : o
                  )
                  const isMulti = q.type === 'multi'
                  const selected = quizAnswers[q.id]
                  // 多选题的已选集合
                  const selectedSet = isMulti ? (selected || []) : []

                  return (
                    <div key={q.id} className="study-quiz-item card">
                      {/* 题型标签 */}
                      <span className="study-quiz-item__type-badge">
                        {q.type === 'choice' ? '单选题' : q.type === 'multi' ? '多选题' : q.type === 'fill' ? '填空题' : q.type === 'explain' ? '名词解释' : '简答题'}
                      </span>
                      <p className="study-quiz-item__q">
                        <span className="study-quiz-item__num">{qi + 1}.</span>
                        {q.type === 'fill' ? q.stem.replace(/_+/g, '______') : q.stem}
                      </p>

                      {/* 单选题 */}
                      {q.type === 'choice' && opts.length > 0 && (
                        <div className="study-quiz-item__options">
                          {opts.map((opt, oi) => (
                            <button
                              key={oi}
                              className={`study-quiz-option${selected === opt.key ? ' study-quiz-option--selected' : ''}`}
                              onClick={() => handleQuizChoice(q.id, opt.key)}
                            >
                              <span className="study-quiz-option__marker">{opt.key || String.fromCharCode(65 + oi)}</span>
                              <span className="study-quiz-option__text">{opt.text || opt}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* 多选题 */}
                      {isMulti && opts.length > 0 && (
                        <div className="study-quiz-item__options">
                          {opts.map((opt, oi) => {
                            const isChecked = selectedSet.includes(opt.key)
                            return (
                              <button
                                key={oi}
                                className={`study-quiz-option study-quiz-option--checkable${isChecked ? ' study-quiz-option--selected' : ''}`}
                                onClick={() => {
                                  const next = isChecked
                                    ? selectedSet.filter(k => k !== opt.key)
                                    : [...selectedSet, opt.key]
                                  handleQuizChoice(q.id, next)
                                }}
                              >
                                <span className={`study-quiz-option__check${isChecked ? ' study-quiz-option__check--on' : ''}`}>
                                  {isChecked ? '✓' : ''}
                                </span>
                                <span className="study-quiz-option__marker">{opt.key || String.fromCharCode(65 + oi)}</span>
                                <span className="study-quiz-option__text">{opt.text || opt}</span>
                              </button>
                            )
                          })}
                        </div>
                      )}

                      {/* 填空题 */}
                      {(q.type === 'fill' || q.type === 'fill_blank') && (
                        <input
                          className="study-quiz-item__input"
                          placeholder="输入你的答案..."
                          value={quizAnswers[q.id] || ''}
                          onChange={e => handleQuizChoice(q.id, e.target.value)}
                        />
                      )}

                      {/* 解释/简答 */}
                      {(q.type === 'explain' || q.type === 'short' || q.type === 'essay') && (
                        <textarea
                          className="study-quiz-item__textarea"
                          placeholder="请写出你的理解..."
                          value={quizAnswers[q.id] || ''}
                          onChange={e => handleQuizChoice(q.id, e.target.value)}
                          rows={3}
                        />
                      )}
                    </div>
                  )
                })}
                <button className="btn btn-primary" onClick={handleQuizSubmit} style={{ width: '100%' }}>
                  提交答案
                </button>
              </>
            ) : (
              <>
                <p className="study-quiz__intro">根据闪卡内容，回答以下问题：</p>
                {flashcards.slice(0, 5).map((card, qi) => (
                  <div key={card.id} className="study-quiz-item card">
                    <p className="study-quiz-item__q">{qi + 1}. {card.front}</p>
                    <input
                      className="study-quiz-item__input"
                      placeholder="输入你的答案..."
                      value={quizAnswers[card.id] || ''}
                      onChange={e => handleQuizChoice(card.id, e.target.value)}
                    />
                  </div>
                ))}
                <button className="btn btn-primary" onClick={handleQuizSubmit} style={{ width: '100%' }}>
                  提交答案
                </button>
              </>
            )}
          </div>
        )}

        {/* 测验结果 + ④ 错题复测（可交互重做） */}
        {currentStep === STEPS.RETEST && (
          quizSubmitted ? (
          <div className="study-quiz-result">
            <div className="study-quiz-result__header">
              <h3>测验结果</h3>
              <p>答对 {quizStat.total > 0 ? `${quizStat.correct} / ${quizStat.total}` : '—'}（客观题）</p>
            </div>
            {quizErrors.length > 0 ? (
              <>
                {/* AI 错因分析 */}
                {analyzingErrors && (
                  <div className="study-quiz-result__analysis card">
                    <div className="study-quiz-result__analysis-header">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" strokeWidth="2">
                        <circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" />
                      </svg>
                      <span>妍学姐正在分析错因...</span>
                    </div>
                    <div className="study-quiz-result__analysis-loading">
                      <span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" />
                    </div>
                  </div>
                )}
                {errorAnalysis && !analyzingErrors && (
                  <div className="study-quiz-result__analysis card">
                    <div className="study-quiz-result__analysis-header">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" strokeWidth="2">
                        <path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 14h.01" /><path d="M12 8v4" />
                      </svg>
                      <span>妍学姐的错因分析</span>
                    </div>
                    <div className="study-quiz-result__analysis-content">
                      {errorAnalysis.split('\n').map((line, i) => (
                        <p key={i}>{stripMarkdown(line)}</p>
                      ))}
                    </div>
                    {errorAnalysisSources.length > 0 && (
                      <div className="study-analysis-sources">
                        <span className="study-analysis-sources__label">依据</span>
                        {errorAnalysisSources.map((s, i) => {
                          const link = resolveSourceLink(s, chapters)
                          const label = `${s.typeLabel || '资料'}·${s.title || s.sourceId}`
                          return link ? (
                            <button
                              key={i}
                              type="button"
                              className="study-analysis-source"
                              onClick={() => navigate(link)}
                              title={s.snippet || ''}
                            >
                              {label}
                            </button>
                          ) : (
                            <span key={i} className="study-analysis-source" title={s.snippet || ''}>
                              {label}
                            </span>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* 错题重做 */}
                <p className="study-quiz-result__errors">订正一下错题，重新做一遍：</p>
                <PracticeRunner
                  questions={quizErrors}
                  completeLabel="完成复测，进入刷题"
                  onComplete={handleRetestComplete}
                />
              </>
            ) : (
              <div className="study-quiz-result__perfect">
                <p>全部正确！跳过错题复测。</p>
                <button className="btn btn-primary" onClick={handleRetestComplete} style={{ width: '100%' }}>
                  进入刷题巩固
                </button>
              </div>
            )}
          </div>
          ) : (
            <div className="study-quiz-result">
              <div className="study-quiz-result__recover">
                <h3>复测数据已过期</h3>
                <p>这一节的复测题是旧版本保存的，重新做一次测验就能继续。</p>
                <button className="btn btn-primary" onClick={handleRestartQuiz} style={{ width: '100%' }}>
                  重新做本节测验
                </button>
              </div>
            </div>
          )
        )}

        {/* ⑤ 刷题巩固 — 一组练习题，做完即完成本单元 */}
        {currentStep === STEPS.DRILL && (
          <div className="study-drill">
            {drillQuestions.length > 0 ? (
              <>
                <p className="study-drill__intro">最后一步！做一组练习题巩固一下：</p>
                <PracticeRunner
                  questions={drillQuestions}
                  completeLabel="完成本单元学习"
                  onComplete={handleDrillComplete}
                />
              </>
            ) : (
              <>
                <p className="study-drill__intro">本单元暂无练习题，再过一遍闪卡巩固记忆：</p>
                {flashcards.slice(0, 3).map((card) => (
                  <div key={card.id} className="study-drill-card">
                    <FlashCard front={card.front} back={card.back} frontLabel="问题" backLabel="答案" />
                  </div>
                ))}
                <button className="btn btn-primary" onClick={handleDrillComplete} style={{ width: '100%' }}>
                  完成本单元学习
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* 全屏大图查看 */}
      {lightboxSrc && (
        <div className="study-lightbox" onClick={() => setLightboxSrc(null)}>
          <div className="study-lightbox__close">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </div>
          <img
            className="study-lightbox__img"
            src={lightboxSrc}
            alt="全屏查看"
            onClick={e => e.stopPropagation()}
            draggable={false}
          />
        </div>
      )}

      {/* AI 对话面板 */}
      <ChatPanel />
    </div>
  )
}

/* ─────────── 通用交互练习组件（错题复测 / 刷题巩固共用） ───────────
   - 单选：点选项即时判分
   - 多选：勾选后点"确认"判分
   - 填空/主观：作答后点"对照参考答案"自评
   做完全部题目才解锁完成按钮，避免直接跳过。 */
function normalizeKeys(answer) {
  return String(answer || '').toUpperCase().replace(/[^A-Z]/g, '').split('').sort()
}

function PracticeRunner({ questions, onComplete, completeLabel = '完成' }) {
  if (!questions || questions.length === 0) {
    return <p style={{ color: 'var(--color-text-secondary)', textAlign: 'center', padding: '32px' }}>暂无可复测的题目</p>
  }
  // 每题状态：{ picked, multiSel:[], revealed:true/false, correct:true/false/null }
  const [st, setSt] = useState({})

  // 兜底：兼容闪卡回退对象（用 front/back 代替 stem/answer）
  const stemOf = (q) => q.stem || q.front || ''
  const answerOf = (q) => q.answer || q.back || ''
  const isObjective = (q) => q.type === 'choice' || q.type === 'multi'

  const setQ = (qi, patch) => setSt(prev => ({ ...prev, [qi]: { ...prev[qi], ...patch } }))

  const chooseSingle = (qi, q, key) => {
    if (st[qi]?.revealed) return
    const correct = key.toUpperCase() === normalizeKeys(answerOf(q))[0]
    setQ(qi, { picked: key, revealed: true, correct })
  }

  const toggleMulti = (qi, key) => {
    if (st[qi]?.revealed) return
    const cur = st[qi]?.multiSel || []
    const next = cur.includes(key) ? cur.filter(k => k !== key) : [...cur, key]
    setQ(qi, { multiSel: next })
  }

  const confirmMulti = (qi, q) => {
    const sel = (st[qi]?.multiSel || []).map(k => k.toUpperCase()).sort()
    const correct = sel.join('') === normalizeKeys(answerOf(q)).join('') && sel.length > 0
    setQ(qi, { revealed: true, correct })
  }

  const reveal = (qi) => setQ(qi, { revealed: true, correct: null })

  const doneCount = questions.filter((_, qi) => st[qi]?.revealed).length
  const allDone = doneCount === questions.length

  const fmtCorrect = (q) => {
    if (q.options && q.options.length > 0) {
      const keys = normalizeKeys(answerOf(q))
      const matched = q.options.filter(o => keys.includes(String(o.key).toUpperCase()))
      if (matched.length) return matched.map(o => `${o.key}. ${o.text}`).join('；')
    }
    return answerOf(q)
  }

  return (
    <div className="practice-runner">
      <div className="practice-runner__progress">已完成 {doneCount} / {questions.length}</div>

      {questions.map((q, qi) => {
        const s = st[qi] || {}
        const opts = (q.options || []).map(o => typeof o === 'string' ? { key: o.charAt(0), text: o } : o)
        const objective = isObjective(q)
        return (
          <div key={q.id || qi} className="practice-q card">
            <p className="practice-q__stem">
              <span className="practice-q__num">{qi + 1}.</span>
              {stemOf(q).replace(/_+/g, '______')}
            </p>

            {/* 单选 */}
            {q.type === 'choice' && opts.map(o => {
              let cls = 'practice-opt'
              if (s.revealed) {
                if (normalizeKeys(answerOf(q))[0] === String(o.key).toUpperCase()) cls += ' practice-opt--correct'
                else if (s.picked === o.key) cls += ' practice-opt--wrong'
                else cls += ' practice-opt--dim'
              }
              return (
                <button key={o.key} className={cls} disabled={s.revealed} onClick={() => chooseSingle(qi, q, o.key)}>
                  <span className="practice-opt__key">{o.key}</span>
                  <span className="practice-opt__text">{o.text}</span>
                </button>
              )
            })}

            {/* 多选 */}
            {q.type === 'multi' && (
              <>
                {opts.map(o => {
                  const sel = (s.multiSel || []).includes(o.key)
                  let cls = 'practice-opt'
                  if (sel) cls += ' practice-opt--sel'
                  if (s.revealed) {
                    if (normalizeKeys(answerOf(q)).includes(String(o.key).toUpperCase())) cls += ' practice-opt--correct'
                    else if (sel) cls += ' practice-opt--wrong'
                    else cls += ' practice-opt--dim'
                  }
                  return (
                    <button key={o.key} className={cls} disabled={s.revealed} onClick={() => toggleMulti(qi, o.key)}>
                      <span className="practice-opt__key">{o.key}</span>
                      <span className="practice-opt__text">{o.text}</span>
                    </button>
                  )
                })}
                {!s.revealed && (
                  <button className="btn btn-ghost practice-q__confirm" onClick={() => confirmMulti(qi, q)} disabled={!(s.multiSel || []).length}>
                    确认作答
                  </button>
                )}
              </>
            )}

            {/* 填空 / 主观 */}
            {!objective && (
              <>
                <textarea
                  className="practice-q__input"
                  placeholder="写下你的答案..."
                  value={s.input || ''}
                  onChange={e => setQ(qi, { input: e.target.value })}
                  disabled={s.revealed}
                  rows={2}
                />
                {!s.revealed && (
                  <button className="btn btn-ghost practice-q__confirm" onClick={() => reveal(qi)}>
                    对照参考答案
                  </button>
                )}
              </>
            )}

            {/* 判定反馈 */}
            {s.revealed && (
              <div className={`practice-q__fb${s.correct === true ? ' practice-q__fb--ok' : s.correct === false ? ' practice-q__fb--no' : ' practice-q__fb--ref'}`}>
                {s.correct === true && <strong>答对啦～</strong>}
                {s.correct === false && <strong>正确答案：{fmtCorrect(q)}</strong>}
                {s.correct === null && <strong>参考答案：{fmtCorrect(q)}</strong>}
                {q.explanation && <span className="practice-q__exp"> {q.explanation}</span>}
              </div>
            )}
          </div>
        )
      })}

      <button className="btn btn-primary" style={{ width: '100%' }} disabled={!allDone} onClick={onComplete}>
        {allDone ? completeLabel : `还有 ${questions.length - doneCount} 题未作答`}
      </button>
    </div>
  )
}

