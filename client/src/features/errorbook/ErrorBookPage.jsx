import { useState, useEffect, useMemo } from 'react'
import { errorBookApi } from '../../utils/api'
import ChatPanel from '../../components/ChatPanel/ChatPanel'
import useChatStore from '../../stores/chatStore'
import useProgressStore from '../../stores/progressStore'
import { dedupeErrors, groupErrorsByUnit } from '../../utils/errorbook'
import './ErrorBookPage.css'

export default function ErrorBookPage() {
  const [errors, setErrors] = useState([])
  const [loading, setLoading] = useState(true)
  const [expandedId, setExpandedId] = useState(null)
  const askQuestion = useChatStore(s => s.askQuestion)
  const chapters = useProgressStore(s => s.chapters)

  const unitTitles = useMemo(
    () => Object.fromEntries(Object.entries(chapters).map(([id, ch]) => [id, ch.title])),
    [chapters]
  )
  const uniqueErrors = useMemo(() => dedupeErrors(errors), [errors])
  const groups = useMemo(() => groupErrorsByUnit(uniqueErrors, unitTitles), [uniqueErrors, unitTitles])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    errorBookApi.getErrors()
      .then(data => {
        if (!cancelled) setErrors(data)
      })
      .catch(() => {
        // 后端未启动或无数据，静默处理
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [])

  const handleReview = async (errorId) => {
    try {
      await errorBookApi.markReviewed(errorId)
      setErrors(prev =>
        prev.map(e =>
          e.id === errorId
            ? { ...e, reviewCount: (e.reviewCount || 0) + 1 }
            : e
        )
      )
    } catch {
      // 静默
    }
  }

  const toggleExpand = (id) => {
    setExpandedId(prev => prev === id ? null : id)
  }

  if (loading) {
    return (
      <div className="errorbook-page">
        <header className="errorbook-header">
          <h2 className="errorbook-title">错题本</h2>
        </header>
        <div className="errorbook-loading">加载中...</div>
      </div>
    )
  }

  return (
    <div className="errorbook-page">
      <header className="errorbook-header">
        <h2 className="errorbook-title">错题本</h2>
        {uniqueErrors.length > 0 && (
          <span className="errorbook-count">
            {uniqueErrors.length} 题{errors.length > uniqueErrors.length ? ` · ${errors.length} 次作答` : ''}
          </span>
        )}
      </header>

      {uniqueErrors.length === 0 ? (
        <div className="errorbook-empty">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--color-text-secondary)" strokeWidth="1.5">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          </svg>
          <p>还没有错题记录</p>
          <p className="errorbook-empty__hint">完成测验后，错题会自动收录在这里</p>
        </div>
      ) : (
        <div className="errorbook-list">
          {groups.map(group => (
            <div key={group.unitId} className="errorbook-group">
              <h3 className="errorbook-group__title">{group.label}</h3>
              <div className="errorbook-group__items">
                {group.items.map(err => {
                  const isExpanded = expandedId === err.id
                  return (
                    <div key={err.id} className="errorbook-item card" onClick={() => toggleExpand(err.id)}>
                      <div className="errorbook-item__header">
                        <span className="errorbook-item__question">{err.question}</span>
                        <svg
                          className={`errorbook-item__chevron${isExpanded ? ' errorbook-item__chevron--open' : ''}`}
                          width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                        >
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </div>

                      {isExpanded && (
                        <div className="errorbook-item__detail">
                          <div className="errorbook-item__answer errorbook-item__answer--wrong">
                            <span className="errorbook-item__label">你的答案</span>
                            <span>{err.userAnswer || '未作答'}</span>
                          </div>
                          <div className="errorbook-item__answer errorbook-item__answer--correct">
                            <span className="errorbook-item__label">正确答案</span>
                            <span>{err.correctAnswer}</span>
                          </div>
                          <div className="errorbook-item__meta">
                            <span>
                              复习 {err.reviewCount || 0} 次
                              {err.attempts > 1 ? ` · 错 ${err.attempts} 次` : ''}
                            </span>
                            <div className="errorbook-item__actions">
                              <button
                                className="errorbook-item__ask-btn"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  askQuestion({
                                    questionId: err.questionId,
                                    unitId: err.unitId,
                                    question: err.question,
                                    userAnswer: err.userAnswer,
                                    correctAnswer: err.correctAnswer,
                                  })
                                }}
                              >
                                问这道题
                              </button>
                              <button
                                className="errorbook-item__review-btn"
                                onClick={(e) => { e.stopPropagation(); handleReview(err.id) }}
                              >
                                标记已复习
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <ChatPanel />
    </div>
  )
}
