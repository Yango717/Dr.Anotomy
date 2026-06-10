import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { contentApi } from '../../utils/api'
import './AtlasPage.css'

export default function AtlasPage() {
  const { unitId } = useParams()
  const navigate = useNavigate()
  const [atlasCards, setAtlasCards] = useState([])
  const [loading, setLoading] = useState(true)
  const [expandedId, setExpandedId] = useState(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    contentApi.getAtlas(unitId).then(data => {
      if (!cancelled) {
        setAtlasCards(data)
        setLoading(false)
      }
    }).catch(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [unitId])

  const handleComplete = () => {
    navigate(`/quiz/${unitId}`)
  }

  const toggleExpand = (id) => {
    setExpandedId(expandedId === id ? null : id)
  }

  if (loading) {
    return (
      <div className="atlas-page">
        <div className="atlas-loading">加载中...</div>
      </div>
    )
  }

  return (
    <div className="atlas-page">
      <header className="atlas-header">
        <button className="atlas-back" onClick={() => navigate(-1)}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <h2 className="atlas-title">图谱识记 · {unitId === 'bone' ? '骨学' : '肌学'}</h2>
        <span className="atlas-counter">{atlasCards.length} 张</span>
      </header>

      <p className="atlas-desc">点击卡片查看解剖结构标注</p>

      <div className="atlas-list">
        {atlasCards.map((card) => (
          <div
            key={card.id}
            className={`atlas-card card${expandedId === card.id ? ' atlas-card--expanded' : ''}`}
            onClick={() => toggleExpand(card.id)}
          >
            {/* 图片区 */}
            <div className="atlas-card__image">
              {card.imageUrls && card.imageUrls.length > 0 ? (
                <img
                  src={card.imageUrls[0]}
                  alt={card.title}
                  className="atlas-card__img"
                  loading="lazy"
                />
              ) : (
                <div className="atlas-card__placeholder">
                  <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="var(--color-text-secondary)" strokeWidth="1.5">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                    <circle cx="8.5" cy="8.5" r="1.5" />
                    <polyline points="21 15 16 10 5 21" />
                  </svg>
                </div>
              )}
            </div>

            {/* 信息区 */}
            <div className="atlas-card__info">
              <h3 className="atlas-card__label">{card.title}</h3>
              <div className="atlas-card__tags">
                {card.tags && card.tags.map(tag => (
                  <span key={tag} className="atlas-card__tag">{tag}</span>
                ))}
              </div>

              {/* 展开的结构标注 */}
              {expandedId === card.id && card.structures && (
                <div className="atlas-card__structures">
                  {card.structures.map((s, i) => (
                    <div key={i} className="atlas-card__structure">
                      <span className="atlas-card__structure-label">{s.label}</span>
                      {s.desc && <span className="atlas-card__structure-desc">{s.desc}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 展开指示器 */}
            <div className={`atlas-card__chevron${expandedId === card.id ? ' atlas-card__chevron--open' : ''}`}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </div>
          </div>
        ))}
      </div>

      <div className="atlas-footer">
        <button className="btn btn-primary" onClick={handleComplete} style={{ width: '100%' }}>
          完成识记，开始测验
        </button>
      </div>
    </div>
  )
}
