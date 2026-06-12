import { useState, useRef, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import './ChatPanel.css'
import useChatStore from '../../stores/chatStore'
import useProgressStore, { STEPS, STEP_LABELS } from '../../stores/progressStore'
import useUserStore from '../../stores/userStore'
import { aiApi, errorBookApi } from '../../utils/api'
import TTSButton from '../TTSButton/TTSButton'
import useSTT from '../../hooks/useSTT'
import useTTS from '../../hooks/useTTS'

/**
 * AI 对话面板
 * 从底部滑出，不跳转路由
 * 自动注入当前学习上下文（正在学哪个小节、进度到哪一步）
 * 支持文字输入和语音输入，支持自动朗读 AI 回复
 *
 * 妍学姐智能体升级（B组）：
 * B1 智能诊断卡片 · B2 AI自主出题 · B3 一键启动学习 · B4 主动错题提醒
 */
export default function ChatPanel() {
  const {
    isOpen, messages, isGenerating, closeChat,
    addUserMessage, addAssistantMessage, addRichMessage, setGenerating,
  } = useChatStore()
  const [input, setInput] = useState('')
  const messagesEndRef = useRef(null)
  const navigate = useNavigate()

  // 语音识别
  const {
    startRecording, stopRecording, isRecording, isRecognizing,
    transcript, error: sttError, resetTranscript,
  } = useSTT()

  // TTS 自动朗读
  const { autoPlay, toggleAutoPlay, play: ttsPlay, stop: ttsStop } = useTTS()

  // 获取当前学习上下文
  const params = useParams()
  const { chapters, subProgress } = useProgressStore()
  const userName = useUserStore(s => s.name)
  const unitId = params.unitId
  const subId = params.subId

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // 语音识别完成后自动填入输入框
  useEffect(() => {
    if (transcript) {
      setInput(prev => prev ? prev + transcript : transcript)
      resetTranscript()
    }
  }, [transcript, resetTranscript])

  // 自动朗读：当有新的 AI 回复时自动播放（仅朗读纯文本消息）
  const lastMsgRef = useRef(null)
  const ttsPlayRef = useRef(ttsPlay)
  ttsPlayRef.current = ttsPlay

  useEffect(() => {
    if (autoPlay && messages.length > 0) {
      const lastMsg = messages[messages.length - 1]
      if (lastMsg.role === 'assistant' && !lastMsg.type && lastMsg.content && lastMsg !== lastMsgRef.current) {
        lastMsgRef.current = lastMsg
        ttsPlayRef.current(lastMsg.content)
      }
    }
  }, [messages, autoPlay])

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
        if (unreviewed.length > 0) {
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

  const handleSend = async () => {
    const text = input.trim()
    if (!text || isGenerating) return

    setInput('')
    addUserMessage(text)
    ttsStop() // 停止当前朗读

    try {
      const contextMsg = buildContextMessage()
      const history = []
      if (contextMsg) {
        history.push({ role: 'user', content: contextMsg })
        history.push({ role: 'assistant', content: '好的，我了解了你当前的学习情况，请问吧！' })
      }
      history.push(...messages.filter(m => !m.type && m.content).map(m => ({ role: m.role, content: m.content })))
      history.push({ role: 'user', content: text })

      const res = await aiApi.chat(history, userName)
      addAssistantMessage(res.reply)
    } catch {
      addAssistantMessage('抱歉，我暂时无法回答，请稍后再试。')
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  // 语音按钮点击：开始/停止录音
  const handleMicClick = async () => {
    if (isRecording) {
      await stopRecording()
    } else {
      await startRecording()
    }
  }

  // === B3 一键导航 ===
  const goTo = (path) => {
    ttsStop()
    closeChat()
    navigate(path)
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
      const res = await aiApi.generateQuiz(t, weakPoints || [], 3)
      addRichMessage('quiz', { topic: res.topic || t, questions: res.questions })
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
          <button
            className={`chat-panel__auto-play${autoPlay ? ' chat-panel__auto-play--on' : ''}`}
            onClick={toggleAutoPlay}
            aria-label={autoPlay ? '关闭自动朗读' : '开启自动朗读'}
            title={autoPlay ? '关闭自动朗读' : '自动朗读AI回复'}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill={autoPlay ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              {autoPlay ? null : <line x1="23" y1="9" x2="17" y2="15" />}
              {autoPlay ? null : <line x1="17" y1="9" x2="23" y2="15" />}
            </svg>
          </button>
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
            <p className="chat-panel__hint">💡 试试下方的「智能诊断」「出题练习」，或🎤语音提问</p>
          </div>
        )}
        {messages.map((msg, i) => {
          // 富消息：诊断卡
          if (msg.type === 'diagnosis') {
            return <DiagnosisCard key={i} data={msg.data} onReview={diagnoseAction(msg.data)} onPractice={(wp) => handleGenerateQuiz(null, wp)} />
          }
          // 富消息：出题卡
          if (msg.type === 'quiz') {
            return <QuizCard key={i} data={msg.data} onMore={() => handleGenerateQuiz(msg.data?.topic)} />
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
          return (
            <div key={i} className={`chat-msg chat-msg--${msg.role}`}>
              <div className="chat-msg__bubble">
                <span>{msg.content}</span>
                {msg.role === 'assistant' && <TTSButton text={msg.content} />}
              </div>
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

      {/* 语音识别状态提示 */}
      {(isRecording || isRecognizing) && (
        <div className="chat-panel__voice-status">
          {isRecording ? (
            <>
              <span className="chat-panel__voice-pulse" />
              <span>正在录音，点击🎤停止...</span>
            </>
          ) : isRecognizing ? (
            <>
              <span className="chat-panel__voice-spinner" />
              <span>识别中...</span>
            </>
          ) : null}
        </div>
      )}

      {/* STT 错误提示 */}
      {sttError && (
        <div className="chat-panel__voice-error">
          <span>{sttError}</span>
          <button onClick={() => resetTranscript()}>✕</button>
        </div>
      )}

      {/* 输入框 */}
      <div className="chat-panel__input-area">
        <input
          className="chat-panel__input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={isRecording ? '录音中...' : '输入你的问题...'}
          disabled={isGenerating || isRecording}
        />
        <button
          className={`chat-panel__mic${isRecording ? ' chat-panel__mic--recording' : ''}`}
          onClick={handleMicClick}
          disabled={isGenerating || isRecognizing}
          aria-label={isRecording ? '停止录音' : '语音输入'}
          title={isRecording ? '停止录音' : '语音输入'}
        >
          {isRecording ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="1" width="6" height="12" rx="3" />
              <path d="M19 10v1a7 7 0 0 1-14 0v-1" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          )}
        </button>
        <button
          className="chat-panel__send"
          onClick={handleSend}
          disabled={!input.trim() || isGenerating || isRecording}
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
            <span className="chat-card__badge">总正确率 {overallAccuracy}%</span>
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

/* ───────── B2 交互出题卡片 ───────── */
function QuizCard({ data, onMore }) {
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
          {allDone && <span className="chat-card__badge">{correctCount}/{questions.length} 正确</span>}
        </div>

        {questions.map((q, qi) => {
          const picked = answers[qi]
          const answered = !!picked
          return (
            <div key={qi} className="quiz-q">
              <p className="quiz-q__stem">{qi + 1}. {q.stem}</p>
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
                  {q.explanation && <span> {q.explanation}</span>}
                </div>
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
