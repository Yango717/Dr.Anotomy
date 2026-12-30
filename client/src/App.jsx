import { useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import HomePage from './features/home/HomePage'
import StudyPage from './features/study/StudyPage'
import PortraitPage from './features/portrait/PortraitPage'
import ErrorBookPage from './features/errorbook/ErrorBookPage'
import TeacherPage from './features/teacher/TeacherPage'
import NavBar from './components/NavBar/NavBar'
import useProgressStore from './stores/progressStore'
import useUserStore from './stores/userStore'
import { learnerApi } from './utils/api'
import { isProfileSynced, markProfileSynced } from './utils/learner'

function syncLearnerOnStartup() {
  const storedName = useUserStore.getState().name
  if (!storedName) {
    learnerApi.ping().catch(() => {})
    return
  }
  if (isProfileSynced(storedName)) {
    learnerApi.ping().catch(() => {})
    return
  }
  learnerApi.syncProfile(storedName)
    .then(() => markProfileSynced(storedName))
    .catch(() => {})
}

// 学生端外壳：启动时同步姓名/活跃；教师页面不触发，避免老师浏览器被记成学生
function StudentShell() {
  useEffect(() => {
    syncLearnerOnStartup()
  }, [])

  return (
    <div className="app-shell">
      <div className="app-content">
        <Routes>
          <Route index element={<HomePage />} />
          <Route path="study/:unitId/:subId" element={<StudyPage />} />
          <Route path="portrait" element={<PortraitPage />} />
          <Route path="errorbook" element={<ErrorBookPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
      <NavBar />
    </div>
  )
}

export default function App() {
  // 启动时合并加载新系统单元（内置运动系统不受影响）
  useEffect(() => {
    useProgressStore.getState().loadUnits()
  }, [])

  return (
    <Routes>
      <Route path="/teacher/*" element={<TeacherPage />} />
      <Route path="/*" element={<StudentShell />} />
    </Routes>
  )
}
