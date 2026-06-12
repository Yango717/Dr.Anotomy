# 解剖闪背 2.0 — 升级交接文档

## 项目定位
参加「全国医学生 AI 辅助人体解剖学学习能力应用大赛」赛道3：AI辅助学习场景创新应用。目标：**稳拿一等奖**。剩余时间：不到2天。

## 当前技术栈
- 前端：React 19 + Vite + Zustand + react-router-dom
- 后端：Express.js + sql.js (SQLite进程内)
- AI：DeepSeek API (deepseek-chat)
- 语音：火山引擎 TTS 2.0 (ICL_zh_female_tianmei_v1_tob) + ASR v3
- 地址：`http://localhost:5175`（Vite dev）/ `http://localhost:3001`（Express）

## 已完成的 8 个升级（本窗口内）

1. 火山引擎 ASR v3 语音识别 + STT Hook + ChatPanel 语音输入按钮
2. TTS 2.0 音色修复（volcano_tts cluster + ICL_ 音色）
3. 妍学姐首次自我介绍（自动弹出聊天面板）+ 每次进度感知问候
4. 聊天面板 TTS 自动朗读切换 + 循环播放 Bug 修复
5. 测验评分 Bug 修复（主观题不再 5 字即对）+ 小节级题目筛选
6. System Prompt 禁止暧昧词汇（"宝贝""亲爱的"等）
7. PC 端响应式布局尝试 → 已回退，保持手机端 480px 居中
8. 5分钟演示脚本 + 设计方案 PDF 大纲（在 `C:\Users\21109\.claude\plans\`）

## 待升级清单

> ✅ 2026-06 更新：A 组（A1–A4）与 B 组（B1–B4）已全部完成并通过 Playwright 截图验证。
> 验证脚本：`_screenshots/test-bgroup.mjs`、`_screenshots/test-agroup.mjs`（dev server 运行中直接 `node` 跑，截图输出 `_screenshots/{a,b}group-*.png`）。

### A. ROI 升级（基础设施）✅ 已完成

#### A1. 用户名字 + 个性化称呼 ✅
- 首次访问弹妍学姐头像欢迎弹窗问昵称，存 localStorage（新建 `client/src/stores/userStore.js`）
- 首页/画像标题变「{名字}的学习进度」；问候语 + 聊天 system prompt 注入名字自然称呼
- 文件：`userStore.js`、`aiService.js`(greeting+chat nameHint)、`routes/ai.js`、`utils/api.js`、`HomePage.jsx`、`ChatPanel.jsx`

#### A2. 连续学习打卡 ✅
- `progressStore` 加 `streakDays`/`lastStudyDate` + 日期辅助；`recordTodayComplete` 判断日期连续性（昨天→+1 / 断了→重置1 / 跨天重置今日统计）
- 首页展示「🔥 连续学习 N 天」

#### A3. 学习积分/经验值 ✅
- 完成闪卡+10 / 测验+20 / 全对额外+15，按 (subId,key) 去重防刷分（`points`/`awardedSteps`/`awardPoints`/`POINTS`）
- 首页 ⭐ 积分 + 画像页 KPI 显示；hook 在 `StudyPage` 的 `handleFcComplete`/`handleQuizSubmit`

#### A4. Portrait 学习数据可视化 ✅
- 测验正确率柱状图（按分热力着色）+ 薄弱知识点热力标签（红/橙/灰分级+图例）+ 学习足迹时间线（带测验分）+ KPI 概览
- 纯 CSS，无图表库。文件：`PortraitPage.jsx`、`PortraitPage.css`

---

### B. 妍学姐智能体升级 ✅ 已完成

#### B1. 智能诊断卡片 ✅
- `POST /api/ai/diagnose` 查真实 `quiz_attempts`+`error_book` → DeepSeek 结构化诊断
- ChatPanel 渲染 `DiagnosisCard`：各章节正确率条 + 薄弱点标签 + 去复习/出题按钮

#### B2. AI 自主出题 ✅
- `POST /api/ai/generate-quiz` DeepSeek 即时生成 3 道选择题（JSON 模式 + 校验）
- ChatPanel 渲染 `QuizCard`：点选项即时判对错 + 解析 + 再来几道

#### B3. 一键启动学习 ✅
- ChatPanel 底部快捷动作栏（🩺诊断/✏️出题/📕复习错题/🚀继续学习）+ 卡内动作按钮直接 navigate

#### B4. 主动提醒 ✅
- 打开聊天面板时若有未复习错题（review_count=0），妍学姐自动推送提醒卡 + 去复习按钮（每次打开一次）
- 支撑：`chatStore` 富消息 `addRichMessage`

---

## 历史待升级清单（已全部完成，存档）

### A. ROI 升级（基础设施）

#### A1. 用户名字 + 个性化称呼（30min）
- 首次访问时弹窗问用户名字（简单的 `window.prompt` 或 React 组件）
- 存 localStorage
- 妍学姐的 system prompt 和 greeting 中称呼用户名字
- 涉及文件：`client/src/features/home/HomePage.jsx`、`server/services/aiService.js`

#### A2. 连续学习打卡（1h）
- 新增 store 字段：`streakDays`, `lastStudyDate`
- 每次 `recordTodayComplete()` 时检查日期是否连续
- 首页展示"🔥 连续学习 N 天"
- 涉及文件：`client/src/stores/progressStore.js`、`client/src/features/home/HomePage.jsx`

#### A3. 学习积分/经验值（1h）
- 完成闪卡 +10、完成测验 +20、全对 bonus +15
- 首页和 Portrait 页显示总积分
- 涉及文件：`client/src/stores/progressStore.js`、`client/src/features/home/HomePage.jsx`、`client/src/features/portrait/PortraitPage.jsx`

#### A4. Portrait 学习数据可视化（2h）
- 正确率趋势图（简易折线图/柱状图，纯 CSS 或 Canvas，不引入图表库）
- 薄弱知识点热力标签（根据错题数据显示颜色深浅）
- 已完成单元时间线
- 涉及文件：`client/src/features/portrait/PortraitPage.jsx`、`client/src/features/portrait/PortraitPage.css`

---

### B. 妍学姐智能体升级（4项，~3-4h）

#### B1. 智能诊断卡片
- 触发：用户问"我学得怎么样" / 完成学习后自动发送
- 新增 API：`POST /api/ai/diagnose` — 分析 quiz_attempts 返回结构化诊断
- 前端：ChatPanel 中渲染诊断卡片（非纯文字），含薄弱点标签 + 正确率条 + "去复习"按钮
- 涉及文件：`server/services/aiService.js`、`server/routes/ai.js`、`client/src/components/ChatPanel/ChatPanel.jsx`

#### B2. AI 自主出题
- 触发：用户说"给我出几道题" / 诊断卡片中点击"出题练习"
- 新增 API：`POST /api/ai/generate-quiz` — DeepSeek 根据薄弱点即时生成选择题
- 前端：ChatPanel 中渲染可交互题目卡片（点击选项→即时判对错→错了解析）
- 涉及文件：同上

#### B3. 一键启动学习
- 妍学姐回复中嵌入可点击动作按钮
- `[复习肩胛骨]` → navigate(`/study/bone/sub-01-25`)
- `[开始今日计划]` → 跳转第一个未完成单元
- `[再做一次测验]` → 当前小节测验步骤
- 涉及文件：`client/src/components/ChatPanel/ChatPanel.jsx`、ChatPanel.css

#### B4. 主动提醒
- 打开聊天面板时，如有未复习错题，妍学姐自动发送提醒 + 按钮
- 涉及文件：`client/src/components/ChatPanel/ChatPanel.jsx`、chatStore

---

## 关键文件路径

```
anatomy-flashback/
├── server/
│   ├── index.js                          — Express 入口
│   ├── .env                              — API keys
│   ├── services/
│   │   ├── aiService.js                  — DeepSeek AI（system prompt + 6个函数）
│   │   ├── ttsService.js                 — 火山TTS（volcano_tts cluster）
│   │   └── sttService.js                 — 火山ASR v3
│   └── routes/
│       ├── ai.js                         — /api/ai/* (chat,suggestion,greeting,daily-plan...)
│       ├── quiz.js                       — /api/quiz/* (get + submit + 小节筛选)
│       ├── tts.js                        — /api/tts/synthesize
│       └── stt.js                        — /api/stt/recognize
├── client/src/
│   ├── App.jsx                           — 路由入口
│   ├── utils/api.js                      — 所有API调用
│   ├── styles/global.css                 — 全局样式（app-shell max-width:480px）
│   ├── stores/
│   │   ├── progressStore.js              — 学习进度 (chapters, subProgress, dailyPlan, todayStats)
│   │   └── chatStore.js                  — 聊天状态 (messages, isOpen, hasIntroduced)
│   ├── hooks/
│   │   ├── useTTS.js                     — TTS Hook（播放队列 + autoPlay）
│   │   └── useSTT.js                     — STT Hook（麦克风录音）
│   ├── components/
│   │   ├── ChatPanel/ChatPanel.jsx        — 聊天面板（含🎤按钮、🔊自动朗读）
│   │   ├── TTSButton/                     — 朗读按钮
│   │   ├── FlashCard/                     — 翻转闪卡
│   │   ├── AIAvatar/                      — 妍学姐头像+气泡
│   │   ├── ProgressRing/                  — 圆形进度环
│   │   └── NavBar/                        — 底部导航栏
│   └── features/
│       ├── home/HomePage.jsx              — 首页（问候+双栏+章节列表）
│       ├── study/StudyPage.jsx            — 学习页（五步闭环）
│       ├── portrait/PortraitPage.jsx       — 学习画像页（待增强可视化）
│       └── errorbook/ErrorBookPage.jsx     — 错题本页
```

## 启动命令
```bash
cd D:\NEW FOR COPETITION\anatomy-flashback
npm run dev
# 服务端: http://localhost:3001
# 客户端: http://localhost:5175 (或 5173/5174，看端口占用)
```

## 演示产出物位置
- 演示脚本：`C:\Users\21109\.claude\plans\demo-script.md`
- PDF大纲：`C:\Users\21109\.claude\plans\pdf-outline.md`
