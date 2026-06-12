import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './styles/tokens.css'
import './styles/global.css'

// 录制/演示用：访问 http://localhost:5173/?reset=1 可一键恢复首次访问状态。
// 1) 调用服务端清空测验记录 + 错题本；2) 清浏览器 localStorage；3) 硬刷新。
if (new URLSearchParams(window.location.search).get('reset') === '1') {
  ;(async () => {
    try { await fetch('/api/reset', { method: 'POST' }) } catch { /* 服务端不在也无妨 */ }
    localStorage.clear()
    window.location.replace(window.location.pathname || '/')
  })()
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
