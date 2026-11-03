# 演示数据 · 客户端画像种子

> 服务端数据已种好（错题本10条、7个单元答题记录）。
> 这一步给**浏览器本地进度**种数据，让「学习画像」页开箱就有料。

## 使用方法（30秒）

1. 打开 `http://localhost:5173/`
2. 按 `F12` 打开开发者工具 → 切到 **Console（控制台）** 标签
3. 粘贴下面整段代码，回车
4. 页面会自动刷新，刷新完即可 —— 画像页、诊断、错题提醒全部有数据

```js
(() => {
  const key = 'anatomy-flashback-progress-v2'
  const prev = JSON.parse(localStorage.getItem(key) || '{}')
  const sp = prev.subProgress || {}
  const set = (id, score) => { sp[id] = { step: 'complete', flashcardDone: 3, quizScore: score, errors: [] } }
  // 骨学/肌学（掌握较好）
  set('sub-01-02', 90); set('sub-01-05', 85); set('sub-01-25', 95); set('sub-01-32', 88); set('sub-01-40', 82)
  set('sub-02-01', 78); set('sub-02-02', 70)
  // 消化系统
  set('sub-dig-01', 67); set('sub-dig-07', 60); set('sub-dig-08', 65)
  // 呼吸系统
  set('sub-resp-04', 75); set('sub-resp-05', 80)
  // 神经系统（薄弱）
  set('sub-nerv-05', 60); set('sub-nerv-06', 68)
  // 内分泌（较好）
  set('sub-endo-01', 88); set('sub-endo-02', 92)
  // 男性生殖
  set('sub-urog-07', 67)
  // 一个进行中的（停在测验阶段）
  sp['sub-dig-15'] = { step: 'quiz', flashcardDone: 2, quizScore: null, errors: [] }
  localStorage.setItem(key, JSON.stringify({
    ...prev,
    subProgress: sp,
    points: 1280,
    streakDays: 7,
    lastStudyDate: '2026-07-31',
    todayStats: { unitsCompleted: 2, quizzesTaken: 2, correctRate: 75, completedIds: ['sub-01-02', 'sub-dig-01'], scores: [80, 70] },
    awardedSteps: {},
  }))
  location.reload()
})()
```

## 种完应该看到

- **画像页**：积分1280、连续7天、平均正确率、约16个已完成小节的正确率条形图、薄弱点热力（食管/脑干/消化）、学习足迹时间线
- **聊天打开**：主动弹出"你有10道错题没复习"提醒
- **智能诊断**：7个单元正确率条 + 薄弱点（消化、脑）+ 建议
- **首页**：今日计划 + "7天连续学习"

## 重置为干净状态（不需要演示数据时）

开发者工具 Console 里执行：`localStorage.removeItem('anatomy-flashback-progress-v2'); location.reload()`
服务端重置：`curl -X POST http://localhost:3001/api/reset`
