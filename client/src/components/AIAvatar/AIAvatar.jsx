import './AIAvatar.css'
import useChatStore from '../../stores/chatStore'
import useProgressStore from '../../stores/progressStore'

/**
 * 妍学姐 AI 智能体头像组件
 * 140px 圆形 + 旋转光环 + 呼吸绿点 + 消息气泡
 */
export default function AIAvatar() {
  const { isOpen, toggleChat } = useChatStore()
  const { aiSuggestion } = useProgressStore()

  return (
    <div className="ai-avatar-section">
      {/* 消息气泡 */}
      <div className="ai-bubble">
        <p className="ai-bubble__text">{aiSuggestion}</p>
        <div className="ai-bubble__arrow" />
      </div>

      {/* 头像容器 */}
      <button className="ai-avatar" onClick={toggleChat} aria-label="与妍学姐对话">
        {/* 旋转光环 */}
        <div className="ai-avatar__ring" />

        {/* 角色形象 */}
        <div className="ai-avatar__image">
          {/* 默认占位：SVG 剪影 */}
          <svg viewBox="0 0 100 100" className="ai-avatar__placeholder">
            <circle cx="50" cy="38" r="18" fill="var(--color-primary-light)" />
            <ellipse cx="50" cy="78" rx="28" ry="20" fill="var(--color-primary-light)" />
          </svg>
        </div>

        {/* 在线状态绿点 */}
        <span className="ai-avatar__status" />
      </button>

      <p className="ai-avatar__name">妍学姐</p>
    </div>
  )
}
