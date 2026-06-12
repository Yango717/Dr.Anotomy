import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './styles/tokens.css'
import './styles/global.css'

// 录制/演示用：访问 http://localhost:5173/?reset=1 可一键恢复首次访问状态。
// 只清理本项目 key，不影响其他站点数据；随后去掉 query，避免刷新时反复重置。
if (new URLSearchParams(window.location.search).get('reset') === '1') {
  ;[
    'anatomy-flashback-introduced',
    'anatomy-flashback-progress-v2',
    'anatomy-flashback-username',
  ].forEach((key) => localStorage.removeItem(key))
  window.history.replaceState({}, '', window.location.pathname || '/')
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
