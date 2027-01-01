import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { teacherApi, getTeacherToken, setTeacherToken } from '../../utils/teacherApi'
import './TeacherPage.css'

const SORTS = {
  lastActive: {
    label: '最近活跃',
    compare: (a, b) => String(b.lastActiveAt || '').localeCompare(String(a.lastActiveAt || '')),
  },
  accuracy: {
    label: '正确率',
    compare: (a, b) => (b.accuracy ?? -1) - (a.accuracy ?? -1),
  },
  attempts: {
    label: '答题数',
    compare: (a, b) => b.attemptCount - a.attemptCount,
  },
  progress: {
    label: '学习进度',
    compare: (a, b) => (b.progressCompleted ?? 0) - (a.progressCompleted ?? 0) || (b.progressPercent ?? 0) - (a.progressPercent ?? 0),
  },
}

function displayName(s) {
  return s.name || `未命名学生（${String(s.learnerId).slice(0, 8)}）`
}

function pct(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return `${Math.round(v * 100)}%`
}

function accuracyLevel(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return 'none'
  // 按显示出来的整数百分比分档，避免显示 “80%” 却是黄色
  const p = Math.round(v * 100)
  if (p >= 80) return 'good'
  if (p >= 60) return 'mid'
  return 'bad'
}

function formatTime(utc) {
  if (!utc) return '—'
  const d = new Date(String(utc).replace(' ', 'T') + 'Z')
  if (Number.isNaN(d.getTime())) return utc
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function TeacherPage() {
  const [token, setToken] = useState(getTeacherToken())
  const [password, setPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [loggingIn, setLoggingIn] = useState(false)

  const handleLogin = async (e) => {
    e.preventDefault()
    if (loggingIn) return
    const pwd = password.trim()
    if (!pwd) return
    setLoggingIn(true)
    setLoginError('')
    try {
      const { token: next } = await teacherApi.login(pwd)
      setTeacherToken(next)
      setToken(next)
      setPassword('')
    } catch (err) {
      setLoginError(err.message || '登录失败')
    } finally {
      setLoggingIn(false)
    }
  }

  const handleUnauthorized = useCallback(() => {
    setTeacherToken('')
    setToken('')
  }, [])

  if (!token) {
    return (
      <div className="teacher-page teacher-login">
        <form className="teacher-login__card" onSubmit={handleLogin}>
          <h1 className="teacher-login__title">解剖智学 · 教师学情看板</h1>
          <p className="teacher-login__sub">请输入教师口令</p>
          <input
            className="teacher-login__input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="教师口令"
            aria-label="教师口令"
            autoFocus
          />
          {loginError && <div className="teacher-login__error" role="alert">{loginError}</div>}
          <button className="teacher-btn teacher-btn--primary" type="submit" disabled={loggingIn || !password.trim()}>
            {loggingIn ? '验证中…' : '进入看板'}
          </button>
        </form>
      </div>
    )
  }

  return <TeacherDashboard onUnauthorized={handleUnauthorized} />
}

function TeacherDashboard({ onUnauthorized }) {
  const [overview, setOverview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [keyword, setKeyword] = useState('')
  const [sortKey, setSortKey] = useState('lastActive')
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const selectedRef = useRef(null)
  selectedRef.current = selectedId

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const data = await teacherApi.overview()
      setOverview(data)
      setError('')
    } catch (err) {
      if (err.status === 401) return onUnauthorized()
      if (!silent) setError(err.message || '加载失败')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [onUnauthorized])

  const loadDetail = useCallback(async (id, silent = false) => {
    if (!id) return
    if (!silent) {
      setDetailLoading(true)
      setDetail(null)
      setDetailError('')
    }
    try {
      const data = await teacherApi.student(id)
      if (selectedRef.current === id) {
        setDetail(data)
        setDetailError('')
      }
    } catch (err) {
      if (err.status === 401) return onUnauthorized()
      if (!silent && selectedRef.current === id) setDetailError(err.message || '加载失败')
    } finally {
      if (!silent && selectedRef.current === id) setDetailLoading(false)
    }
  }, [onUnauthorized])

  useEffect(() => { loadOverview() }, [loadOverview])

  useEffect(() => {
    if (selectedId) loadDetail(selectedId)
  }, [selectedId, loadDetail])

  // 每 30 秒静默刷新当前视图
  useEffect(() => {
    const timer = setInterval(() => {
      if (selectedRef.current) loadDetail(selectedRef.current, true)
      else loadOverview(true)
    }, 30000)
    return () => clearInterval(timer)
  }, [loadDetail, loadOverview])

  const students = useMemo(() => {
    const list = overview?.students || []
    const kw = keyword.trim().toLowerCase()
    const filtered = kw ? list.filter((s) => displayName(s).toLowerCase().includes(kw)) : list
    return [...filtered].sort(SORTS[sortKey].compare)
  }, [overview, keyword, sortKey])

  const refresh = () => {
    if (selectedId) loadDetail(selectedId)
    else loadOverview()
  }

  const backToList = () => {
    setSelectedId(null)
    setDetail(null)
    setDetailError('')
    loadOverview(true)
  }

  if (selectedId) {
    return (
      <div className="teacher-page">
        <div className="teacher-topbar">
          <button className="teacher-btn" onClick={backToList}>← 返回学生列表</button>
          <div className="teacher-topbar__actions">
            <button className="teacher-btn" onClick={refresh}>刷新</button>
            <button className="teacher-btn teacher-btn--ghost" onClick={onUnauthorized}>退出</button>
          </div>
        </div>
        <StudentDetail detail={detail} loading={detailLoading} error={detailError} onRetry={refresh} />
      </div>
    )
  }

  return (
    <div className="teacher-page">
      <div className="teacher-topbar">
        <h1 className="teacher-title">教师学情看板</h1>
        <div className="teacher-topbar__actions">
          <button className="teacher-btn" onClick={refresh}>刷新</button>
          <button className="teacher-btn teacher-btn--ghost" onClick={onUnauthorized}>退出</button>
        </div>
      </div>

      {error && (
        <div className="teacher-error" role="alert">
          {error}
          <button className="teacher-btn" onClick={refresh}>重试</button>
        </div>
      )}
      {loading && !overview && <div className="teacher-empty">加载中…</div>}

      {overview && (
        <>
          <div className="teacher-summary">
            <SummaryCard label="学生数" value={overview.summary.studentCount} />
            <SummaryCard label="总答题数" value={overview.summary.totalAttempts} />
            <SummaryCard label="平均正确率" value={pct(overview.summary.overallAccuracy)} level={accuracyLevel(overview.summary.overallAccuracy)} />
            <SummaryCard label="今日活跃" value={overview.summary.activeToday} />
          </div>

          <div className="teacher-toolbar">
            <input
              className="teacher-search"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索学生姓名"
              aria-label="搜索学生姓名"
            />
            <div className="teacher-sorts">
              {Object.entries(SORTS).map(([key, s]) => (
                <button
                  key={key}
                  className={`teacher-chip${sortKey === key ? ' is-active' : ''}`}
                  onClick={() => setSortKey(key)}
                >
                  按{s.label}
                </button>
              ))}
            </div>
          </div>

          {students.length === 0 ? (
            <div className="teacher-empty">{keyword.trim() ? '没有匹配的学生' : '暂无学生数据'}</div>
          ) : (
            <div className="teacher-table-wrap">
              <table className="teacher-table">
                <thead>
                  <tr>
                    <th>姓名</th>
                    <th onClick={() => setSortKey('progress')}>学习进度{sortKey === 'progress' ? ' ↓' : ''}</th>
                    <th>当前学习</th>
                    <th onClick={() => setSortKey('attempts')}>答题数{sortKey === 'attempts' ? ' ↓' : ''}</th>
                    <th onClick={() => setSortKey('accuracy')}>正确率{sortKey === 'accuracy' ? ' ↓' : ''}</th>
                    <th>错题数</th>
                    <th onClick={() => setSortKey('lastActive')}>最近活跃{sortKey === 'lastActive' ? ' ↓' : ''}</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr
                      key={s.learnerId}
                      tabIndex={0}
                      onClick={() => setSelectedId(s.learnerId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setSelectedId(s.learnerId)
                        }
                      }}
                    >
                      <td title={s.learnerId}>{displayName(s)}</td>
                      <td className={`acc acc--${(s.progressCompleted ?? 0) > 0 ? accuracyLevel((s.progressPercent ?? 0) / 100) : 'none'}`}>
                        {s.progressCompleted}/{s.progressTotal} · {s.progressPercent ?? 0}%
                      </td>
                      <td title={s.currentStudy ? `${s.currentStudy.title} · ${s.currentStudy.stepLabel}` : undefined}>
                        {s.currentStudy ? `${s.currentStudy.title} · ${s.currentStudy.stepLabel}` : '—'}
                      </td>
                      <td>{s.attemptCount}</td>
                      <td className={`acc acc--${accuracyLevel(s.accuracy)}`}>{pct(s.accuracy)}</td>
                      <td>{s.errorCount}</td>
                      <td>{formatTime(s.lastActiveAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function stepClass(step) {
  return step === 'complete' ? 'is-done' : 'is-doing'
}

function ProgressSection({ progress }) {
  if (!progress) return null
  const { completed, total, percent, lastProgressAt, streakDays, points, currentStudy, units } = progress
  if (!units || units.length === 0) {
    return (
      <section className="teacher-section">
        <h3 className="teacher-section__title">学习进度</h3>
        <div className="teacher-empty">还没有学习进度</div>
      </section>
    )
  }
  return (
    <section className="teacher-section">
      <h3 className="teacher-section__title">学习进度</h3>
      <div className="teacher-progress-stats">
        <span>已完成 <strong>{completed}/{total}</strong>（{percent}%）</span>
        <span>连续学习 <strong>{streakDays}</strong> 天</span>
        <span>最近学习：{formatTime(lastProgressAt)}</span>
        {points > 0 && <span>积分 <strong>{points}</strong></span>}
      </div>
      {currentStudy && (
        <div className="teacher-current">
          <span className="teacher-current__label">当前正在学</span>
          <span className="teacher-current__title">{currentStudy.unitTitle} · {currentStudy.title}</span>
          <span className={`teacher-step ${stepClass(currentStudy.step)}`}>{currentStudy.stepLabel}</span>
          <span className="teacher-muted">{formatTime(currentStudy.updatedAt)}</span>
        </div>
      )}
      <div className="teacher-units">
        {units.map((u) => {
          const uPct = u.total > 0 ? Math.round((u.completed / u.total) * 100) : 0
          return (
            <div key={u.unitId} className="teacher-unit">
              <div className="teacher-unit__head">
                <span className="teacher-unit__title">{u.title}</span>
                <span>{u.completed}/{u.total} · {uPct}%</span>
              </div>
              <div className="teacher-bar">
                <div
                  className="teacher-bar__fill teacher-bar__fill--progress"
                  style={{ width: `${uPct}%` }}
                />
              </div>
              <ul className="teacher-sublist">
                {u.subsections.map((sub) => (
                  <li key={sub.subId} className="teacher-subrow">
                    <span className="teacher-subrow__title">{sub.title}</span>
                    <span className={`teacher-step ${stepClass(sub.step)}`}>{sub.stepLabel}</span>
                    <span>闪卡 {sub.flashcardDone}</span>
                    <span>测验 {sub.quizScore === null || sub.quizScore === undefined ? '—' : `${sub.quizScore}%`}</span>
                    <span>{formatTime(sub.updatedAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function SummaryCard({ label, value, level }) {
  return (
    <div className="teacher-card">
      <div className="teacher-card__label">{label}</div>
      <div className={`teacher-card__value${level ? ` acc--${level}` : ''}`}>{value}</div>
    </div>
  )
}

function StudentDetail({ detail, loading, error, onRetry }) {
  if (loading && !detail) return <div className="teacher-empty">加载中…</div>
  if (error && !detail) {
    return (
      <div className="teacher-error">
        {error}
        <button className="teacher-btn" onClick={onRetry}>重试</button>
      </div>
    )
  }
  if (!detail) return null

  const { student, progress, units, recentAttempts, errors } = detail
  return (
    <>
      <div className="teacher-detail-head">
        <h2 className="teacher-title">{displayName(student)}</h2>
        <span className="teacher-muted">最近活跃：{formatTime(student.lastActiveAt)}</span>
      </div>

      <ProgressSection progress={progress} />

      <section className="teacher-section">
        <h3 className="teacher-section__title">各小节掌握情况</h3>
        {units.length === 0 ? (
          <div className="teacher-empty">还没有答题记录</div>
        ) : (
          <div className="teacher-units">
            {units.map((u) => (
              <div key={u.unitId} className="teacher-unit">
                <div className="teacher-unit__head">
                  <span className="teacher-unit__title">{u.title}</span>
                  <span className={`acc acc--${accuracyLevel(u.accuracy)}`}>{pct(u.accuracy)} · {u.attemptCount} 题</span>
                </div>
                <div className="teacher-bar">
                  <div
                    className={`teacher-bar__fill acc-bg--${accuracyLevel(u.accuracy)}`}
                    style={{ width: `${Math.round((u.accuracy ?? 0) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="teacher-section">
        <h3 className="teacher-section__title">错题明细（{errors.length}）</h3>
        {errors.length === 0 ? (
          <div className="teacher-empty">暂无错题</div>
        ) : (
          <ul className="teacher-errors">
            {errors.map((e) => (
              <li key={e.id} className="teacher-error-item">
                <div className="teacher-error-item__q">{e.question}</div>
                <div className="teacher-error-item__meta">
                  <span>{e.unitTitle}</span>
                  <span className="acc--bad">学生答案：{e.userAnswer || '未作答'}</span>
                  <span className="acc--good">正确答案：{e.correctAnswer}</span>
                  <span>复习 {e.reviewCount} 次</span>
                  <span>{formatTime(e.createdAt)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="teacher-section">
        <h3 className="teacher-section__title">最近答题记录</h3>
        {recentAttempts.length === 0 ? (
          <div className="teacher-empty">暂无答题记录</div>
        ) : (
          <ul className="teacher-attempts">
            {recentAttempts.map((a, idx) => (
              <li key={`${a.questionId}-${a.createdAt}-${idx}`} className="teacher-attempt">
                <span>{a.unitTitle}</span>
                <span>{a.questionId}</span>
                <span className={a.correct ? 'acc--good' : 'acc--bad'}>{a.correct ? '正确' : '错误'}</span>
                <span>{formatTime(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
