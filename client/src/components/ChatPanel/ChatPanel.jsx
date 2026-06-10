import { useState, useRef, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import './ChatPanel.css'
import useChatStore from '../../stores/chatStore'
import useProgressStore, { STEPS, STEP_LABELS } from '../../stores/progressStore'
import { aiApi } from '../../utils/api'

/**
 * AI 对话面板
 * 从底部滑出，不跳转路由
 * 自动注入当前学习上下文（正在学哪个小节、进度到哪一步）
 */
export default function ChatPanel() {
  const { isOpen, messages, isGenerating, closeChat, addUserMessage, addAssistantMessage } = useChatStore()
  const [input, setInput] = useState('')
  const messagesEndRef = useRef(null)

  // 获取当前学习上下文
  const params = useParams()
  const { chapters, subProgress } = useProgressStore()
  const unitId = params.unitId
  const subId = params.subId

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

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

    try {
      // 注入上下文作为第一条系统消息
      const contextMsg = buildContextMessage()
      const history = []
      if (contextMsg) {
        history.push({ role: 'user', content: contextMsg })
        history.push({ role: 'assistant', content: '好的，我了解了你当前的学习情况，请问吧！' })
      }
      history.push(...messages.map(m => ({ role: m.role, content: m.content })))
      history.push({ role: 'user', content: text })

      const res = await aiApi.chat(history)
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

  if (!isOpen) return null

  return (
    <div className="chat-panel">
      {/* 头部 */}
      <div className="chat-panel__header">
        <div className="chat-panel__header-left">
          <span className="chat-panel__status-dot" />
          <h3 className="chat-panel__title">妍学姐</h3>
        </div>
        <button className="chat-panel__close" onClick={closeChat} aria-label="关闭对话">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>

      {/* 消息列表 */}
      <div className="chat-panel__messages">
        {messages.length === 0 && (
          <div className="chat-panel__empty">
            <p>有什么解剖学问题，尽管问我吧！</p>
          </div>
        )}
        {messages.map((msg, i) => (
          <div key={i} className={`chat-msg chat-msg--${msg.role}`}>
            <div className="chat-msg__bubble">{msg.content}</div>
          </div>
        ))}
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
