import './AIAvatar.css'
import useChatStore from '../../stores/chatStore'
import useProgressStore from '../../stores/progressStore'
import TTSButton from '../TTSButton/TTSButton'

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
        <div className="ai-bubble__content">
          <p className="ai-bubble__text">{aiSuggestion}</p>
          <TTSButton text={aiSuggestion} />
        </div>
        <div className="ai-bubble__arrow" />
      </div>

      {/* 头像容器 */}
      <button className="ai-avatar" onClick={toggleChat} aria-label="与妍学姐对话">
        {/* 旋转光环 */}
        <div className="ai-avatar__ring" />

        {/* 角色立绘 */}
        <div className="ai-avatar__image">
          <img
            src="/yan-avatar.png"
            alt="妍学姐"
            className="ai-avatar__portrait"
            draggable={false}
          />
        </div>

        {/* 在线状态绿点 */}
        <span className="ai-avatar__status" />
      </button>

      <p className="ai-avatar__name">妍学姐</p>
    </div>
  )
}
