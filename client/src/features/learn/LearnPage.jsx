import { useState, useEffect, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import FlashCard from '../../components/FlashCard/FlashCard'
import useProgressStore from '../../stores/progressStore'
import { contentApi } from '../../utils/api'
import './LearnPage.css'

export default function LearnPage() {
  const { unitId } = useParams()
  const navigate = useNavigate()
  const { updateUnit, setUnitPhase } = useProgressStore()
  const [cards, setCards] = useState([])
  const [loading, setLoading] = useState(true)
  const [currentIndex, setCurrentIndex] = useState(0)
  const [studied, setStudied] = useState(new Set())

  // 加载闪卡数据
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    contentApi.getFlashcards(unitId).then(data => {
      if (!cancelled) {
        setCards(data)
        setLoading(false)
      }
    }).catch(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [unitId])

  // 按子章节分组
  const subsections = useMemo(() => {
    const map = new Map()
    for (const card of cards) {
      const key = card.subsection || '其他'
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(card)
    }
    return Array.from(map.entries()).map(([name, items]) => ({ name, items }))
  }, [cards])

  const card = cards[currentIndex]

  const handleNext = () => {
    if (card) setStudied((prev) => new Set([...prev, card.id]))
    if (currentIndex < cards.length - 1) {
      setCurrentIndex(currentIndex + 1)
    }
  }

  const handlePrev = () => {
    if (currentIndex > 0) setCurrentIndex(currentIndex - 1)
  }

  const handleComplete = () => {
    updateUnit(unitId, { flashcardDone: cards.length })
    setUnitPhase(unitId, 'atlas')
    navigate(`/atlas/${unitId}`)
  }

  const allStudied = studied.size === cards.length
  const progress = cards.length > 0 ? Math.round((studied.size / cards.length) * 100) : 0
  const currentSubsection = card?.subsection || ''

  if (loading) {
    return (
      <div className="learn-page">
        <div className="learn-loading">加载中...</div>
      </div>
    )
  }

  if (cards.length === 0) {
    return (
      <div className="learn-page">
        <header className="learn-header">
          <button className="learn-back" onClick={() => navigate('/')}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <h2 className="learn-title">知识闪卡 · {unitId === 'bone' ? '骨学' : '肌学'}</h2>
        </header>
        <div className="learn-loading">暂无闪卡数据</div>
      </div>
    )
  }

  return (
    <div className="learn-page">
      {/* 顶栏 */}
      <header className="learn-header">
        <button className="learn-back" onClick={() => navigate('/')}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <h2 className="learn-title">知识闪卡 · {unitId === 'bone' ? '骨学' : '肌学'}</h2>
        <span className="learn-counter">{currentIndex + 1} / {cards.length}</span>
      </header>

      {/* 子章节标签 */}
      <div className="learn-subsection">
        <span className="learn-subsection__tag">{currentSubsection}</span>
      </div>

      {/* 闪卡区域 */}
      <div className="learn-card-area">
        <FlashCard
          front={card.front}
          back={card.back}
          frontLabel="问题"
          backLabel="答案"
        />
      </div>

      {/* 导航按钮 */}
      <div className="learn-nav">
        <button className="btn btn-ghost" onClick={handlePrev} disabled={currentIndex === 0}>
          上一张
        </button>
        {allStudied ? (
          <button className="btn btn-primary" onClick={handleComplete}>
            完成学习
          </button>
        ) : (
          <button className="btn btn-primary" onClick={handleNext} disabled={currentIndex === cards.length - 1}>
            下一张
          </button>
        )}
      </div>

      {/* 进度条 */}
      <div className="learn-progress-bar">
        <div className="learn-progress-fill" style={{ width: `${progress}%` }} />
      </div>
      <p className="learn-progress-text">{studied.size} / {cards.length} 已学习 · {progress}%</p>

      {/* 子章节概览 */}
      <div className="learn-subsections">
        <h3 className="learn-subsections__title">章节概览</h3>
        {subsections.map(sub => (
          <div key={sub.name} className="learn-subsection-item">
            <span className="learn-subsection-item__name">{sub.name}</span>
            <span className="learn-subsection-item__count">{sub.items.length} 卡</span>
          </div>
        ))}
      </div>
    </div>
  )
}
