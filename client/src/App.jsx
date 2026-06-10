import { Routes, Route, Navigate } from 'react-router-dom'
import HomePage from './features/home/HomePage'
import StudyPage from './features/study/StudyPage'
import PortraitPage from './features/portrait/PortraitPage'
import ErrorBookPage from './features/errorbook/ErrorBookPage'
import NavBar from './components/NavBar/NavBar'

export default function App() {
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
