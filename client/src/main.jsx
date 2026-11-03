import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { hasDemoData, applyDemoData } from './utils/demoSeed'
import './styles/tokens.css'
import './styles/global.css'

// 录制/演示用：访问 http://localhost:5173/?reset=1 可一键恢复首次访问状态。
// 1) 调用服务端清空测验记录 + 错题本（带重试，应对 node --watch 重启间隙）；
// 2) 清浏览器 localStorage；3) 硬刷新，始终回到首页。
if (new URLSearchParams(window.location.search).get('reset') === '1') {
  ;(async () => {
    // 最多重试 3 次，每次间隔 1 秒，应对服务器瞬时重启
    for (let i = 0; i < 3; i++) {
      try { await fetch('/api/reset', { method: 'POST' }); break } catch { await new Promise(r => setTimeout(r, 1000)) }
    }
    localStorage.clear()
    window.location.replace('/')
  })()
}

// 演示用：访问 http://localhost:5173/?demo=1 自动种好画像数据（检测到数据缺失就种，已种则跳过）
if (new URLSearchParams(window.location.search).get('demo') === '1') {
  if (!hasDemoData()) {
    try { applyDemoData() } catch { /* 忽略 */ }
    window.location.replace('/') // 去掉 ?demo=1 并重载，让 store 初始化时读到种子
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
