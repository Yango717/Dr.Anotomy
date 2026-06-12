import { useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import HomePage from './features/home/HomePage'
import StudyPage from './features/study/StudyPage'
import PortraitPage from './features/portrait/PortraitPage'
import ErrorBookPage from './features/errorbook/ErrorBookPage'
import NavBar from './components/NavBar/NavBar'
import useProgressStore from './stores/progressStore'

export default function App() {
  // 启动时合并加载新系统单元（内置运动系统不受影响）
  useEffect(() => {
    useProgressStore.getState().loadUnits()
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
