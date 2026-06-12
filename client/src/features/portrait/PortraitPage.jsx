import { useMemo } from 'react'
import ProgressRing from '../../components/ProgressRing/ProgressRing'
import useProgressStore, { STEPS, STEP_LABELS } from '../../stores/progressStore'
import useUserStore from '../../stores/userStore'
import './PortraitPage.css'

export default function PortraitPage() {
  const { chapters, subProgress, overallProgress, aiSuggestion, points, streakDays, todayStats } = useProgressStore()
  const name = useUserStore(s => s.name)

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
        total, done, inProgress, notStarted,
        percent: total > 0 ? Math.round((done / total) * 100) : 0,
        bottleneck: bottleneck ? STEP_LABELS[bottleneck[0]] : null,
        bottleneckCount: bottleneck ? bottleneck[1] : 0,
      }
    })
    return stats
  }, [chapters, subProgress])

  // A4 正确率分布：所有有测验分数的小节
  const quizScores = useMemo(() => {
    const list = []
    Object.values(chapters).forEach(ch => {
      ch.subsections.forEach(sub => {
        const p = subProgress[sub.id]
        if (p && typeof p.quizScore === 'number') {
          list.push({ id: sub.id, title: sub.title, score: p.quizScore, chapterTitle: ch.title })
        }
      })
    })
    return list
  }, [chapters, subProgress])

  const avgScore = quizScores.length
    ? Math.round(quizScores.reduce((a, b) => a + b.score, 0) / quizScores.length)
    : null

  // A4 薄弱点热力：有分但<80，或已开始未完成
  const weakHeat = useMemo(() => {
    const list = []
    Object.values(chapters).forEach(ch => {
      ch.subsections.forEach(sub => {
        const p = subProgress[sub.id]
        if (!p) return
        const started = p.step !== STEPS.FLASHCARD || (p.flashcardDone || 0) > 0
        const hasScore = typeof p.quizScore === 'number'
        const weakByScore = hasScore && p.quizScore < 80
        const weakByStuck = started && p.step !== STEPS.COMPLETE
        if (weakByScore || weakByStuck) {
          list.push({
            id: sub.id, title: sub.title, chapterTitle: ch.title,
            score: hasScore ? p.quizScore : null, step: p.step,
          })
        }
      })
    })
    // 分数低的排前面
    return list.sort((a, b) => (a.score ?? 50) - (b.score ?? 50)).slice(0, 12)
  }, [chapters, subProgress])

  // 完成的子单元列表（用于时间线）
  const completedSubs = useMemo(() => {
    const done = []
    Object.values(chapters).forEach(ch => {
      ch.subsections.forEach(sub => {
        const p = subProgress[sub.id]
        if (p?.step === STEPS.COMPLETE) {
          done.push({ ...sub, chapterTitle: ch.title, score: typeof p.quizScore === 'number' ? p.quizScore : null })
        }
      })
    })
    return done
  }, [chapters, subProgress])

  // 热力等级 → 颜色类
  const heatLevel = (score) => {
    if (score == null) return 'heat--unknown'
    if (score >= 80) return 'heat--good'
    if (score >= 60) return 'heat--mid'
    return 'heat--bad'
  }

  return (
    <div className="portrait-page">
      <header className="portrait-header">
        <h2 className="portrait-title">{name ? `${name}的学习画像` : '学习画像'}</h2>
      </header>

      {/* 积分 / 打卡 / 平均正确率 概览 */}
      <section className="portrait-kpis">
        <div className="portrait-kpi">
          <span className="portrait-kpi__icon">⭐</span>
          <span className="portrait-kpi__value">{points || 0}</span>
          <span className="portrait-kpi__label">学习积分</span>
        </div>
        <div className="portrait-kpi">
          <span className="portrait-kpi__icon">🔥</span>
          <span className="portrait-kpi__value">{streakDays || 0}</span>
          <span className="portrait-kpi__label">连续天数</span>
        </div>
        <div className="portrait-kpi">
          <span className="portrait-kpi__icon">🎯</span>
          <span className="portrait-kpi__value">{avgScore != null ? `${avgScore}%` : '—'}</span>
          <span className="portrait-kpi__label">平均正确率</span>
        </div>
      </section>

      {/* 整体完成度 */}
      <section className="portrait-section card">
        <h3 className="portrait-section__title">整体完成度</h3>
        <div className="portrait-overall">
          <ProgressRing progress={overallProgress} size={100} strokeWidth={6} />
        </div>
      </section>

      {/* A4 正确率趋势图 */}
      <section className="portrait-section card">
        <h3 className="portrait-section__title">测验正确率</h3>
        {quizScores.length > 0 ? (
          <div className="chart-bars">
            {quizScores.map((q) => (
              <div key={q.id} className="chart-bar" title={`${q.title}：${q.score}%`}>
                <div className="chart-bar__track">
                  <div
                    className={`chart-bar__fill ${heatLevel(q.score)}`}
                    style={{ height: `${Math.max(q.score, 4)}%` }}
                  >
                    <span className="chart-bar__value">{q.score}</span>
                  </div>
                </div>
                <span className="chart-bar__label">{q.title.slice(0, 4)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="portrait-empty">完成测验后，这里会显示你的正确率分布～</p>
        )}
      </section>

      {/* A4 薄弱知识点热力 */}
      <section className="portrait-section card">
        <h3 className="portrait-section__title">薄弱知识点热力</h3>
        {weakHeat.length > 0 ? (
          <>
            <div className="heat-tags">
              {weakHeat.map(w => (
                <span key={w.id} className={`heat-tag ${heatLevel(w.score)}`}>
                  {w.title}
                  {w.score != null && <em className="heat-tag__score">{w.score}%</em>}
                </span>
              ))}
            </div>
            <div className="heat-legend">
              <span className="heat-legend__item"><i className="heat--bad" />急需巩固</span>
              <span className="heat-legend__item"><i className="heat--mid" />仍需加强</span>
              <span className="heat-legend__item"><i className="heat--unknown" />进行中</span>
            </div>
          </>
        ) : (
          <p className="portrait-empty">暂无明显薄弱点，继续保持哦～</p>
        )}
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

      {/* AI 建议 */}
      {aiSuggestion && (
        <section className="portrait-section card">
          <h3 className="portrait-section__title">妍学姐建议</h3>
          <p className="portrait-suggestion">{aiSuggestion}</p>
        </section>
      )}

      {/* A4 已完成单元时间线 */}
      {completedSubs.length > 0 && (
        <section className="portrait-section card">
          <h3 className="portrait-section__title">学习足迹 ({completedSubs.length})</h3>
          <div className="timeline">
            {completedSubs.map((sub) => (
              <div key={sub.id} className="timeline__item">
                <div className="timeline__dot">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </div>
                <div className="timeline__body">
                  <span className="timeline__title">{sub.title}</span>
                  <span className="timeline__meta">
                    {sub.chapterTitle}
                    {sub.score != null && <em className="timeline__score">· 测验 {sub.score}%</em>}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
