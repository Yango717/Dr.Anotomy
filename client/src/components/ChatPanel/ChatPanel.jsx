import { useState, useRef, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import './ChatPanel.css'
import useChatStore from '../../stores/chatStore'
import useProgressStore, { STEPS, STEP_LABELS } from '../../stores/progressStore'
import useUserStore from '../../stores/userStore'
import { aiApi, errorBookApi } from '../../utils/api'
import { resolveSourceLink } from '../../utils/sourceLinks'
import { stripMarkdown } from '../../utils/text'
import { buildLearnerProfile, formatLearnerProfileText } from '../../utils/learnerProfile'
import { localDateStr } from '../../utils/plan'

/**
 * AI 对话面板
 * 从底部滑出，不跳转路由
 * 自动注入当前学习上下文（正在学哪个小节、进度到哪一步）
 * 支持文字输入
 *
 * 妍学姐智能体升级（B组）：
 * B1 智能诊断卡片 · B2 AI自主出题 · B3 一键启动学习 · B4 主动错题提醒
 */
export default function ChatPanel() {
  const {
    isOpen, messages, isGenerating, closeChat,
    addUserMessage, addAssistantMessage, addRichMessage, setGenerating,
    pendingAsk, clearPendingAsk,
  } = useChatStore()
  const [input, setInput] = useState('')
  const messagesEndRef = useRef(null)
  const navigate = useNavigate()

  // 获取当前学习上下文
  const params = useParams()
  const { chapters, subProgress, points, streakDays, dailyPlan, lastDiagnosis, setLastDiagnosis } = useProgressStore()
  const userName = useUserStore(s => s.name)
  const [errorSnapshot, setErrorSnapshot] = useState({ count: 0, recent: [] })
  const unitId = params.unitId
  const subId = params.subId
  const subInfo = unitId && subId
    ? chapters[unitId]?.subsections.find(s => s.id === subId)
    : null
  const chapterTitle = unitId ? chapters[unitId]?.title : ''

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // === B4 主动错题提醒：打开面板时检查未复习错题，自动推送提醒（每次打开仅一次） ===
  const remindedRef = useRef(false)
  useEffect(() => {
    if (!isOpen) {
      remindedRef.current = false
      return
    }
    if (remindedRef.current) return
    remindedRef.current = true

    let cancelled = false
    ;(async () => {
      try {
        const errors = await errorBookApi.getErrors()
        if (cancelled || !Array.isArray(errors)) return
        // 未复习（review_count === 0）的错题
        const unreviewed = errors.filter(e => !e.reviewCount)
        setErrorSnapshot({ count: unreviewed.length, recent: unreviewed.slice(0, 3) })
        if (unreviewed.length > 0) {
          // 同一天、同样数量只提醒一次，避免每次打开面板都重复推送
          const today = localDateStr()
          try {
            const key = 'anatomy-flashback-last-reminder'
            const last = JSON.parse(localStorage.getItem(key) || 'null')
            if (last?.date === today && last?.count === unreviewed.length) return
            localStorage.setItem(key, JSON.stringify({ date: today, count: unreviewed.length }))
          } catch { /* 忽略 */ }
          addRichMessage('reminder', {
            count: unreviewed.length,
            text: `我看到你还有 ${unreviewed.length} 道错题没复习哦～趁热打铁，现在去攻克它们吧！`,
          })
        }
      } catch { /* 静默 */ }
    })()
    return () => { cancelled = true }
  }, [isOpen, addRichMessage])

  // 构建上下文提示
  const buildContextMessage = () => {
    if (!unitId) return null
    const chapterTitle = chapters[unitId]?.title || unitId
    let context = `[系统上下文：学生当前正在学习「${chapterTitle}」`

    if (subId) {
      const ch = chapters[unitId]
      const sub = ch?.subsections.find(s => s.id === subId)
      if (sub) {
        const p = subProgress[subId]
        const stepLabel = p ? STEP_LABELS[p.step] : '刚开始'
        context += `，具体小节「${sub.title}」，当前进度：${stepLabel}`
      }
    }
    context += '。请基于此上下文回答问题。]'
    return context
  }

  const buildProfileText = () => formatLearnerProfileText(buildLearnerProfile({
    name: userName,
    chapters,
    subProgress,
    points,
    streakDays,
    dailyPlan,
    lastDiagnosis,
    messages,
    recentErrors: errorSnapshot.recent,
  }))

  const handleSend = async () => {
    const text = input.trim()
    if (!text || isGenerating) return

    setInput('')
    addUserMessage(text)

    try {
      const contextMsg = buildContextMessage()
      const history = []
      if (contextMsg) {
        history.push({ role: 'user', content: contextMsg })
        history.push({ role: 'assistant', content: '好的，我了解了你当前的学习情况，请问吧！' })
      }
      history.push(
        ...messages
          .filter(m => !m.type && m.content)
          .slice(-20)
          .map(m => ({ role: m.role, content: m.content }))
      )
      history.push({ role: 'user', content: text })

      const res = await aiApi.chat(history, userName, {
        focusUnitId: unitId,
        focusSubId: subId,
        focusSubsection: subInfo?.subsection,
        focusContext: [chapterTitle, subInfo?.title].filter(Boolean),
        learnerProfileText: buildProfileText(),
      })
      addAssistantMessage(res.reply, res.sources)
    } catch {
      addAssistantMessage('抱歉，我暂时无法回答，请稍后再试。')
    }
  }

  // 错题本「问这道题」：打开面板后自动带着题目上下文发问
  const askRef = useRef(null)
  useEffect(() => {
    if (!pendingAsk || askRef.current === pendingAsk) return
    askRef.current = pendingAsk
    const ask = pendingAsk
    clearPendingAsk()

    const userText = `这道题怎么理解：「${ask.question || ''}」${ask.userAnswer ? `\n我的答案：${ask.userAnswer}` : ''}`
    addUserMessage(userText)

    aiApi.chat([{ role: 'user', content: userText }], userName, {
      focusQuestionId: ask.questionId,
      focusUnitId: ask.unitId,
      focusQuestion: ask,
      learnerProfileText: buildProfileText(),
    })
      .then(res => addAssistantMessage(res.reply, res.sources))
      .catch(() => addAssistantMessage('抱歉，这道题的知识库解释暂时取不到，请稍后再试。'))
  }, [pendingAsk, clearPendingAsk, addUserMessage, addAssistantMessage, userName])

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  // === B3 一键导航 ===
  const goTo = (path) => {
    closeChat()
    navigate(path)
  }

  const sourceLink = (source) => resolveSourceLink(source, chapters)
  const openSource = (source) => {
    const link = sourceLink(source)
    if (link) goTo(link)
  }

  // 找到某章节内第一个未完成的小节
  const findNextInUnit = (uId) => {
    const ch = chapters[uId]
    if (!ch) return null
    const sub = ch.subsections.find(s => (subProgress[s.id]?.step || STEPS.FLASHCARD) !== STEPS.COMPLETE)
    return sub ? { chapterId: uId, subId: sub.id } : { chapterId: uId, subId: ch.subsections[0]?.id }
  }

  // 继续学习：优先当前小节，否则全局下一个未完成
  const handleContinueStudy = () => {
    if (unitId && subId) { goTo(`/study/${unitId}/${subId}`); return }
    for (const [chId, ch] of Object.entries(chapters)) {
      const sub = ch.subsections.find(s => (subProgress[s.id]?.step || STEPS.FLASHCARD) !== STEPS.COMPLETE)
      if (sub) { goTo(`/study/${chId}/${sub.id}`); return }
    }
    goTo('/')
  }

  // === B1 智能诊断 ===
  const handleDiagnose = async () => {
    if (isGenerating) return
    addUserMessage('帮我看看我学得怎么样～')
    try {
      const data = await aiApi.diagnose()
      setLastDiagnosis(data)
      addRichMessage('diagnosis', data)
    } catch {
      addAssistantMessage('诊断暂时失败了，先去做几道题再来找我吧～')
    }
  }

  // === B2 AI 自主出题 ===
  const handleGenerateQuiz = async (topic, weakPoints) => {
    if (isGenerating) return
    const t = topic || (unitId ? chapters[unitId]?.title : null) || '运动系统'
    addUserMessage(`给我出几道「${t}」的题练练～`)
    try {
      const res = await aiApi.generateQuiz(t, weakPoints || [], 3, unitId)
      if (!res.questions?.length) {
        addAssistantMessage(res.message || '知识库里没有找到可出题的内容。')
        return
      }
      addRichMessage('quiz', {
        topic: res.topic || t,
        questions: res.questions,
        mode: res.mode,
      })
    } catch {
      addAssistantMessage('出题失败了，稍等一下再试试吧～')
    }
  }

  if (!isOpen) return null

  // 诊断卡"去复习"目标
  const diagnoseAction = (data) => {
    if (data?.weakestUnit && chapters[data.weakestUnit]) {
      const next = findNextInUnit(data.weakestUnit)
      if (next) return () => goTo(`/study/${next.chapterId}/${next.subId}`)
    }
    return () => goTo('/errorbook')
  }

  return (
    <div className="chat-panel">
      {/* 头部 */}
      <div className="chat-panel__header">
        <div className="chat-panel__header-left">
          <span className="chat-panel__status-dot" />
          <h3 className="chat-panel__title">妍学姐</h3>
        </div>
        <div className="chat-panel__header-actions">
          <button className="chat-panel__close" onClick={closeChat} aria-label="关闭对话">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>

      {/* 消息列表 */}
      <div className="chat-panel__messages">
        {messages.length === 0 && (
          <div className="chat-panel__empty">
            <p>有什么解剖学问题，尽管问我吧！</p>
            <p className="chat-panel__hint">💡 试试下方的「智能诊断」「出题练习」，或直接输入问题</p>
          </div>
        )}
        {messages.map((msg, i) => {
          // 富消息：诊断卡
          if (msg.type === 'diagnosis') {
            return <DiagnosisCard key={i} data={msg.data} onReview={diagnoseAction(msg.data)} onPractice={(wp) => handleGenerateQuiz(null, wp)} />
          }
          // 富消息：出题卡
          if (msg.type === 'quiz') {
            return (
              <QuizCard
                key={i}
                data={msg.data}
                onMore={() => handleGenerateQuiz(msg.data?.topic)}
                resolveLink={sourceLink}
                onOpen={openSource}
              />
            )
          }
          // 富消息：错题提醒
          if (msg.type === 'reminder') {
            return (
              <div key={i} className="chat-msg chat-msg--assistant">
                <div className="chat-card chat-card--reminder">
                  <div className="chat-card__head">
                    <span className="chat-card__icon">📌</span>
                    <span className="chat-card__title">错题提醒</span>
                  </div>
                  <p className="chat-card__text">{msg.data?.text}</p>
                  <button className="chat-card__action" onClick={() => goTo('/errorbook')}>
                    去复习错题（{msg.data?.count}）→
                  </button>
                </div>
              </div>
            )
          }
          // 普通文本
          const displayText = msg.role === 'assistant' ? stripMarkdown(msg.content) : msg.content
          return (
            <div key={i} className={`chat-msg chat-msg--${msg.role}`}>
              <div className="chat-msg__bubble">
                <span>{displayText}</span>
              </div>
              {msg.role === 'assistant' && msg.sources?.length > 0 && (
                <SourceChips sources={msg.sources} resolveLink={sourceLink} onOpen={openSource} />
              )}
            </div>
          )
        })}
        {isGenerating && (
          <div className="chat-msg chat-msg--assistant">
            <div className="chat-msg__bubble chat-msg__bubble--typing">
              <span className="typing-dot" />
              <span className="typing-dot" />
              <span className="typing-dot" />
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* B3 快捷动作工具栏 */}
      <div className="chat-panel__actions">
        <button className="chat-action-chip" onClick={handleDiagnose} disabled={isGenerating}>
          🩺 智能诊断
        </button>
        <button className="chat-action-chip" onClick={() => handleGenerateQuiz()} disabled={isGenerating}>
          ✏️ 出题练习
        </button>
        <button className="chat-action-chip" onClick={() => goTo('/errorbook')}>
          📕 复习错题
        </button>
        <button className="chat-action-chip" onClick={handleContinueStudy}>
          🚀 继续学习
        </button>
      </div>

      {/* 输入框 */}
      <div className="chat-panel__input-area">
        <input
          className="chat-panel__input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="输入你的问题..."
          disabled={isGenerating}
        />
        <button
          className="chat-panel__send"
          onClick={handleSend}
          disabled={!input.trim() || isGenerating}
          aria-label="发送"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="22" y1="2" x2="11" y2="13" />
            <polygon points="22 2 15 22 11 13 2 9 22 2" />
          </svg>
        </button>
      </div>
    </div>
  )
}

/* ───────── B1 诊断卡片 ───────── */
function DiagnosisCard({ data, onReview, onPractice }) {
  if (!data) return null
  const { summary, weakPoints = [], suggestion, units = [], overallAccuracy } = data
  const accColor = (a) => (a >= 80 ? 'var(--color-success)' : a >= 60 ? '#e0a458' : '#e06a58')
  const weakTopics = weakPoints.map(w => w.topic).filter(Boolean)

  return (
    <div className="chat-msg chat-msg--assistant">
      <div className="chat-card chat-card--diagnosis">
        <div className="chat-card__head">
          <span className="chat-card__icon">🩺</span>
          <span className="chat-card__title">学习诊断</span>
          {overallAccuracy != null && (
            <span className="chat-card__badge">逐题正确率 {overallAccuracy}%</span>
          )}
        </div>

        {summary && <p className="chat-card__text">{summary}</p>}

        {/* 各章节正确率条 */}
        {units.length > 0 && (
          <div className="diag-bars">
            {units.map(u => (
              <div key={u.id} className="diag-bar">
                <div className="diag-bar__label">
                  <span>{u.name}</span>
                  <span className="diag-bar__pct">{u.accuracy}%</span>
                </div>
                <div className="diag-bar__track">
                  <div className="diag-bar__fill" style={{ width: `${u.accuracy}%`, background: accColor(u.accuracy) }} />
                </div>
                <span className="diag-bar__attempts">{u.attempts} 题</span>
              </div>
            ))}
          </div>
        )}

        {/* 薄弱知识点标签 */}
        {weakPoints.length > 0 && (
          <div className="diag-weak">
            <span className="diag-weak__head">薄弱点</span>
            <div className="diag-weak__tags">
              {weakPoints.map((w, i) => (
                <span key={i} className="diag-weak__tag" title={w.reason || ''}>{w.topic}</span>
              ))}
            </div>
          </div>
        )}

        {suggestion && <p className="chat-card__suggestion">💡 {suggestion}</p>}

        <div className="chat-card__btn-row">
          <button className="chat-card__action" onClick={onReview}>去复习 →</button>
          <button className="chat-card__action chat-card__action--ghost" onClick={() => onPractice(weakTopics)}>
            出题练习
          </button>
        </div>
      </div>
    </div>
  )
}

/* ───────── 知识库来源标签 ───────── */
function SourceChips({ sources, resolveLink, onOpen }) {
  if (!Array.isArray(sources) || sources.length === 0) return null
  return (
    <div className="chat-msg__sources">
      {sources.map((source, i) => {
        const link = resolveLink ? resolveLink(source) : null
        const label = `[${source.typeLabel || '资料'}] ${source.title || source.sourceId}`
        return link ? (
          <button
            key={`${source.sourceId || i}-${i}`}
            type="button"
            className="chat-source-chip"
            onClick={() => onOpen(source)}
            title={source.snippet || ''}
          >
            {label}
          </button>
        ) : (
          <span
            key={`${source.sourceId || i}-${i}`}
            className="chat-source-chip chat-source-chip--static"
            title={source.snippet || ''}
          >
            {label}
          </span>
        )
      })}
    </div>
  )
}

/* ───────── B2 交互出题卡片 ───────── */
function QuizCard({ data, onMore, resolveLink, onOpen }) {
  const questions = data?.questions || []
  // 每题的作答状态：{ [idx]: selectedKey }
  const [answers, setAnswers] = useState({})

  if (!questions.length) return null

  const choose = (qi, key) => {
    if (answers[qi]) return // 已作答锁定
    setAnswers(prev => ({ ...prev, [qi]: key }))
  }

  const answeredCount = Object.keys(answers).length
  const correctCount = questions.reduce((acc, q, qi) => acc + (answers[qi] === q.answer ? 1 : 0), 0)
  const allDone = answeredCount === questions.length

  return (
    <div className="chat-msg chat-msg--assistant">
      <div className="chat-card chat-card--quiz">
        <div className="chat-card__head">
          <span className="chat-card__icon">✏️</span>
          <span className="chat-card__title">妍学姐出题 · {data.topic}</span>
          {(data.mode === 'kb' || questions.some(q => q.fromKnowledgeBase)) && (
            <span className="chat-card__badge">知识库题</span>
          )}
          {allDone && <span className="chat-card__badge">{correctCount}/{questions.length} 正确</span>}
        </div>

        {questions.map((q, qi) => {
          const picked = answers[qi]
          const answered = !!picked
          return (
            <div key={qi} className="quiz-q">
              <p className="quiz-q__stem">{qi + 1}. {stripMarkdown(q.stem)}</p>
              <div className="quiz-q__options">
                {q.options.map(o => {
                  let cls = 'quiz-opt'
                  if (answered) {
                    if (o.key === q.answer) cls += ' quiz-opt--correct'
                    else if (o.key === picked) cls += ' quiz-opt--wrong'
                    else cls += ' quiz-opt--dim'
                  }
                  return (
                    <button key={o.key} className={cls} onClick={() => choose(qi, o.key)} disabled={answered}>
                      <span className="quiz-opt__key">{o.key}</span>
                      <span className="quiz-opt__text">{o.text}</span>
                      {answered && o.key === q.answer && <span className="quiz-opt__mark">✓</span>}
                      {answered && o.key === picked && o.key !== q.answer && <span className="quiz-opt__mark">✕</span>}
                    </button>
                  )
                })}
              </div>
              {answered && (
                <div className={`quiz-q__feedback${picked === q.answer ? ' quiz-q__feedback--ok' : ' quiz-q__feedback--no'}`}>
                  <strong>{picked === q.answer ? '答对啦～' : `正确答案：${q.answer}`}</strong>
                  {q.explanation && <span> {stripMarkdown(q.explanation)}</span>}
                </div>
              )}
              {answered && q.sources?.length > 0 && (
                <SourceChips sources={q.sources} resolveLink={resolveLink} onOpen={onOpen} />
              )}
            </div>
          )
        })}

        {allDone && (
          <button className="chat-card__action chat-card__action--ghost" onClick={onMore}>
            再来几道 →
          </button>
        )}
      </div>
    </div>
  )
}
