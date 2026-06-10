import { useState } from 'react'
import './FlashCard.css'

/**
 * 可翻转闪卡组件
 * @param {string} front - 正面内容（问题/术语）
 * @param {string} back - 背面内容（答案/解释）
 * @param {string} frontLabel - 正面标签
 * @param {string} backLabel - 背面标签
 */
export default function FlashCard({ front, back, frontLabel = '术语', backLabel = '解释' }) {
  const [flipped, setFlipped] = useState(false)

  return (
    <div
      className={`flashcard${flipped ? ' flashcard--flipped' : ''}`}
      onClick={() => setFlipped(!flipped)}
      role="button"
      tabIndex={0}
    >
      <div className="flashcard__inner">
        <div className="flashcard__face flashcard__front">
          <span className="flashcard__label">{frontLabel}</span>
          <p className="flashcard__text">{front}</p>
          <span className="flashcard__hint">点击翻转</span>
        </div>
        <div className="flashcard__face flashcard__back">
          <span className="flashcard__label">{backLabel}</span>
          <p className="flashcard__text">{back}</p>
          <span className="flashcard__hint">点击翻回</span>
        </div>
      </div>
    </div>
  )
}
