import { useState, useRef, useEffect, useCallback } from 'react'
import './FlashCard.css'

/**
 * 可翻转闪卡组件
 * - 背面内容较长时可通过鼠标滚轮/触控滚动查看
 * - 滚动时不会触发翻转，点击空白区域才会翻转
 * @param {string} front - 正面内容（问题/术语）
 * @param {string} back - 背面内容（答案/解释）
 * @param {string} frontLabel - 正面标签
 * @param {string} backLabel - 背面标签
 */
export default function FlashCard({ front, back, frontLabel = '术语', backLabel = '解释' }) {
  const [flipped, setFlipped] = useState(false)
  const [isOverflow, setIsOverflow] = useState(false)
  const textRef = useRef(null)
  const scrollingRef = useRef(false)

  // 检测文字是否超出容器
  const checkOverflow = useCallback(() => {
    const el = textRef.current
    if (!el) return
    setIsOverflow(el.scrollHeight > el.clientHeight + 2)
  }, [])

  useEffect(() => {
    if (flipped) {
      // 翻转后稍等 DOM 更新再检测溢出
      requestAnimationFrame(checkOverflow)
    }
  }, [flipped, checkOverflow])

  // 鼠标滚轮事件：允许自然滚动，但加一个标记防止滚动到底/顶时的连击误翻
  const handleWheel = (e) => {
    const el = textRef.current
    if (!el) return
    const { scrollTop, scrollHeight, clientHeight } = el
    const atTop = scrollTop <= 0
    const atBottom = scrollTop + clientHeight >= scrollHeight - 1

    // 如果内容在中间滚动，阻止冒泡（不触发翻转），正常滚动
    if (!(atTop && e.deltaY < 0) && !(atBottom && e.deltaY > 0)) {
      e.stopPropagation()
      scrollingRef.current = true
      clearTimeout(scrollingRef._tid)
      scrollingRef._tid = setTimeout(() => { scrollingRef.current = false }, 200)
    }
  }

  const handleClick = () => {
    // 刚刚在滚动，忽略这次点击
    if (scrollingRef.current) return
    setFlipped(!flipped)
  }

  // 触摸滚动标记（移动端）
  const handleTouchStart = () => {
    scrollingRef.current = false
  }

  const handleTouchMove = (e) => {
    const el = textRef.current
    if (!el) return
    // 如果文字区域有滚动空间，标记为滚动中
    if (el.scrollHeight > el.clientHeight) {
      scrollingRef.current = true
    }
  }

  const handleTouchEnd = () => {
    // 延迟清除，让 click 能读到标记
    setTimeout(() => { scrollingRef.current = false }, 300)
  }

  return (
    <div
      className={`flashcard${flipped ? ' flashcard--flipped' : ''}`}
      onClick={handleClick}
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
          <p
            className={`flashcard__text${isOverflow ? ' flashcard__text--overflow' : ''}`}
            ref={textRef}
            onWheel={handleWheel}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          >
            {back}
          </p>
          <span className="flashcard__hint">滚动查看 · 点击翻回</span>
        </div>
      </div>
    </div>
  )
}
