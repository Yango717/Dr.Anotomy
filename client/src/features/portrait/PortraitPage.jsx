import { useMemo } from 'react'
import ProgressRing from '../../components/ProgressRing/ProgressRing'
import useProgressStore, { STEPS, STEP_ORDER, STEP_LABELS } from '../../stores/progressStore'
import './PortraitPage.css'

export default function PortraitPage() {
  const { chapters, subProgress, overallProgress, aiSuggestion } = useProgressStore()

  // 各章节统计
  const chapterStats = useMemo(() => {
    const stats = {}
    Object.entries(chapters).forEach(([chId, ch]) => {
      const subs = ch.subsections
      const total = subs.length
      const done = subs.filter(s => subProgress[s.id]?.step === STEPS.COMPLETE).length
      const inProgress = subs.filter(s => {
        const step = subProgress[s.id]?.step
        return step && step !== STEPS.FLASHCARD && step !== STEPS.COMPLETE
      }).length
      const notStarted = total - done - inProgress

      // 找出当前卡在哪一步（最常见的未完成步骤）
      const stepCounts = {}
      subs.forEach(s => {
        const step = subProgress[s.id]?.step || STEPS.FLASHCARD
        if (step !== STEPS.COMPLETE) {
          stepCounts[step] = (stepCounts[step] || 0) + 1
        }
      })
      const bottleneck = Object.entries(stepCounts).sort((a, b) => b[1] - a[1])[0]

      stats[chId] = {
        title: ch.title,
        subtitle: ch.subtitle,
        total,
        done,
        inProgress,
        notStarted,
        percent: total > 0 ? Math.round((done / total) * 100) : 0,
        bottleneck: bottleneck ? STEP_LABELS[bottleneck[0]] : null,
        bottleneckCount: bottleneck ? bottleneck[1] : 0,
      }
    })
    return stats
  }, [chapters, subProgress])

  // 薄弱子单元：已开始但未完成的
  const weakSubs = useMemo(() => {
    const weak = []
    Object.values(chapters).forEach(ch => {
      ch.subsections.forEach(sub => {
        const p = subProgress[sub.id]
        if (p && p.step !== STEPS.COMPLETE && p.step !== STEPS.FLASHCARD) {
          weak.push({ ...sub, step: p.step, chapterTitle: ch.title })
        }
      })
    })
    return weak
  }, [chapters, subProgress])

  // 完成的子单元列表
  const completedSubs = useMemo(() => {
    const done = []
    Object.values(chapters).forEach(ch => {
      ch.subsections.forEach(sub => {
        if (subProgress[sub.id]?.step === STEPS.COMPLETE) {
          done.push({ ...sub, chapterTitle: ch.title })
        }
      })
    })
    return done
  }, [chapters, subProgress])

  return (
    <div className="portrait-page">
      <header className="portrait-header">
        <h2 className="portrait-title">学习画像</h2>
      </header>

      {/* 整体完成度 */}
      <section className="portrait-section card">
        <h3 className="portrait-section__title">整体完成度</h3>
        <div className="portrait-overall">
          <ProgressRing progress={overallProgress} size={100} strokeWidth={6} />
        </div>
      </section>

      {/* 各章节状态 */}
      <section className="portrait-section card">
        <h3 className="portrait-section__title">章节状态</h3>
        <div className="portrait-chapters">
          {Object.entries(chapterStats).map(([chId, stat]) => (
            <div key={chId} className="portrait-chapter">
              <div className="portrait-chapter__header">
                <div className="portrait-chapter__info">
                  <span className="portrait-chapter__name">{stat.title}</span>
                  <span className="portrait-chapter__sub">{stat.subtitle}</span>
                </div>
                <span className="portrait-chapter__percent">{stat.percent}%</span>
              </div>
              {/* 章节进度条 */}
              <div className="portrait-chapter__bar">
                <div className="portrait-chapter__bar-fill" style={{ width: `${stat.percent}%` }} />
              </div>
              <div className="portrait-chapter__stats">
                <span className="portrait-chapter__stat">已完成 {stat.done}</span>
                <span className="portrait-chapter__stat">进行中 {stat.inProgress}</span>
                <span className="portrait-chapter__stat">未开始 {stat.notStarted}</span>
              </div>
              {stat.bottleneck && (
                <div className="portrait-chapter__bottleneck">
                  多数卡在「{stat.bottleneck}」阶段（{stat.bottleneckCount}个单元）
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* 薄弱点 */}
      <section className="portrait-section card">
        <h3 className="portrait-section__title">薄弱点</h3>
        {weakSubs.length > 0 ? (
          <div className="portrait-weak-list">
            {weakSubs.slice(0, 8).map(sub => (
              <div key={sub.id} className="portrait-weak-item">
                <div className="portrait-weak-item__info">
                  <span className="portrait-weak-item__title">{sub.title}</span>
                  <span className="portrait-weak-item__chapter">{sub.chapterTitle}</span>
                </div>
                <span className="portrait-weak-item__step">{STEP_LABELS[sub.step]}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="portrait-empty">
            {completedSubs.length > 0
              ? `已完成 ${completedSubs.length} 个单元，继续保持！`
              : '开始学习后，妍学姐会帮你分析薄弱点'}
          </p>
        )}
      </section>

      {/* AI 建议 */}
      {aiSuggestion && (
        <section className="portrait-section card">
          <h3 className="portrait-section__title">妍学姐建议</h3>
          <p className="portrait-suggestion">{aiSuggestion}</p>
        </section>
      )}

      {/* 已完成单元 */}
      {completedSubs.length > 0 && (
        <section className="portrait-section card">
          <h3 className="portrait-section__title">已完成单元 ({completedSubs.length})</h3>
          <div className="portrait-done-list">
            {completedSubs.map(sub => (
              <div key={sub.id} className="portrait-done-item">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" strokeWidth="3">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                <span className="portrait-done-item__title">{sub.title}</span>
                <span className="portrait-done-item__chapter">{sub.chapterTitle}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
