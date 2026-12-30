import { useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import HomePage from './features/home/HomePage'
import StudyPage from './features/study/StudyPage'
import PortraitPage from './features/portrait/PortraitPage'
import ErrorBookPage from './features/errorbook/ErrorBookPage'
import NavBar from './components/NavBar/NavBar'
import useProgressStore from './stores/progressStore'
import useUserStore from './stores/userStore'
import { learnerApi } from './utils/api'

const PROFILE_SYNC_KEY = 'anatomy-flashback-profile-synced'
// 同一姓名 10 分钟内已同步过就只 ping，避免每次打开页面都触发服务端全库落盘
const PROFILE_SYNC_TTL = 10 * 60 * 1000

function syncLearnerOnStartup() {
  const storedName = useUserStore.getState().name
  if (!storedName) {
    learnerApi.ping().catch(() => {})
    return
  }
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_SYNC_KEY) || 'null')
    if (saved && saved.name === storedName && Date.now() - saved.at < PROFILE_SYNC_TTL) {
      learnerApi.ping().catch(() => {})
      return
    }
  } catch { /* 忽略 */ }
  learnerApi.syncProfile(storedName)
    .then(() => {
      try {
        localStorage.setItem(PROFILE_SYNC_KEY, JSON.stringify({ name: storedName, at: Date.now() }))
      } catch { /* 忽略 */ }
    })
    .catch(() => {})
}

export default function App() {
  // 启动时合并加载新系统单元（内置运动系统不受影响）
  useEffect(() => {
    useProgressStore.getState().loadUnits()
    syncLearnerOnStartup()
  }, [])

  return (
    <div className="app-shell">
      <div className="app-content">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/study/:unitId/:subId" element={<StudyPage />} />
          <Route path="/portrait" element={<PortraitPage />} />
          <Route path="/errorbook" element={<ErrorBookPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
      <NavBar />
    </div>
  )
}
