import { useNavigate } from 'react-router-dom'
import './ChapterCard.css'
import { STEPS, STEP_ORDER, STEP_LABELS } from '../../stores/progressStore'

/**
 * 章节卡片组件
 * @param {string} chapterId - 章节ID (bone / muscle)
 * @param {string} title - 章节标题
 * @param {string} subtitle - 副标题
 * @param {Array} subsections - 子单元列表
 * @param {Object} subProgress - 子单元进度映射 { [subId]: { step, ... } }
 * @param {boolean} locked - 是否锁定
 */
export default function ChapterCard({ chapterId, title, subtitle, subsections = [], subProgress = {}, locked = false }) {
  const navigate = useNavigate()

  const handleClick = () => {
    if (locked) return
    // 找到第一个未完成的子单元，跳转进入
    const firstUnfinished = subsections.find(s => {
      const step = subProgress[s.id]?.step
      return step !== STEPS.COMPLETE
    })
    const target = firstUnfinished || subsections[0]
    if (target) {
      navigate(`/study/${chapterId}/${target.id}`)
    }
  }

  // 计算进度
  const total = subsections.length
  const done = subsections.filter(s => subProgress[s.id]?.step === STEPS.COMPLETE).length
  const progress = total > 0 ? Math.round((done / total) * 100) : 0

  // 找当前阶段（未完成子单元中最常见的步骤）
  const stepCounts = {}
  subsections.forEach(s => {
    const step = subProgress[s.id]?.step || STEPS.FLASHCARD
    if (step !== STEPS.COMPLETE) {
      stepCounts[step] = (stepCounts[step] || 0) + 1
    }
  })
  const topStep = Object.entries(stepCounts).sort((a, b) => b[1] - a[1])[0]
  const phaseLabel = topStep ? STEP_LABELS[topStep[0]] : (done === total && total > 0 ? '已完成' : '待开始')

  return (
    <div
      className={`chapter-card${locked ? ' chapter-card--locked' : ''}`}
      onClick={handleClick}
      role="button"
      tabIndex={locked ? -1 : 0}
    >
      <div className="chapter-card__header">
        <div className="chapter-card__info">
          <h3 className="chapter-card__title">{title}</h3>
          <p className="chapter-card__subtitle">{subtitle}</p>
        </div>
        {!locked && (
          <span className="chapter-card__phase-tag">
            {phaseLabel}
          </span>
        )}
      </div>

      {/* 分段进度条 */}
      <div className="chapter-card__progress">
        <div className="chapter-card__progress-bar">
          <div
            className="chapter-card__progress-fill"
            style={{ width: `${progress}%` }}
          />
        </div>
        <span className="chapter-card__progress-text">
          {locked ? '待解锁' : `${progress}% · ${done}/${total} 单元完成`}
        </span>
      </div>

      {locked && (
        <div className="chapter-card__lock-overlay">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
        </div>
      )}
    </div>
  )
}
