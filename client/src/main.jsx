import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './styles/tokens.css'
import './styles/global.css'

// 录制/演示用：访问 http://localhost:5173/?reset=1 可一键恢复首次访问状态。
// 清空本项目所有 localStorage 数据，然后硬刷新页面让 Zustand 从零初始化。
if (new URLSearchParams(window.location.search).get('reset') === '1') {
  localStorage.clear()
  window.location.replace(window.location.pathname || '/')
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
