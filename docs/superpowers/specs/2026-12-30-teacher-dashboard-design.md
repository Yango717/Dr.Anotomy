# 教师学情看板设计（2026-12-30）

## 目标

老师（汇报人）能在线上系统里看到**每个学生**的学习数据：班级总览、学生列表、单个学生详情。学生端不使用这个功能，但学生姓名需要上传到服务器才能和答题数据对应上。

## 范围

做：
- 学生首次进入填写的姓名绑定到服务器端 learnerId（`learners` 表）
- 教师口令保护的 `/teacher` 页面（独立于学生端外壳）
- 教师 API：班级总览 + 学生列表、学生详情

不做：
- 多班级 / 多老师 / 权限分级
- 闪卡、图谱浏览等学习进度上报（目前只在学生浏览器 localStorage，不新增跟踪）
- 数据导出、图表库、实时推送

## 现有基础

- 服务端用 `x-learner-id` 请求头（浏览器 localStorage 里的随机 UUID）隔离学生数据，见 `server/index.js` 中间件、`client/src/utils/learner.js`。
- 按学生存好的数据：
  - `quiz_attempts`：`learner_id, unit_id, question_id, user_answer, correct, created_at`
  - `error_book`：`learner_id, unit_id, question_id, question, user_answer, correct_answer, review_count, next_review, created_at`
- `unit_progress` 是全局表、不区分学生，不使用。
- 学生昵称目前只存在浏览器 localStorage（`client/src/stores/userStore.js`），服务器不知道。
- 单服务部署：Express 同时托管 `client/dist` 与 `/api/*`，前端用 react-router `BrowserRouter`（`client/src/App.jsx`），`*` 兜底跳回首页。

## 设计

### 1. 学生姓名绑定（服务端）

新表（在 `server/db/database.js` 的 `initDB` 中 `CREATE TABLE IF NOT EXISTS`）：

```sql
CREATE TABLE IF NOT EXISTS learners (
  learner_id   TEXT PRIMARY KEY,
  name         TEXT NOT NULL DEFAULT '',
  created_at   TEXT DEFAULT (datetime('now')),
  last_seen_at TEXT DEFAULT (datetime('now'))
)
```

新路由 `server/routes/learner.js`，挂载到 `/api/learner`：

- `PUT /api/learner/profile`，body `{ name }`：
  - 姓名必填，trim 后 1–20 个字符，超长截断；非法则 400。
  - 用 `req.learnerId` upsert：已存在则更新 `name`、`last_seen_at`；不存在则插入。
  - 返回 `{ ok: true, name }`。
- `POST /api/learner/ping`（无 body）：只更新/创建 `last_seen_at`，用于打开页面时记录活跃。
  - `req.learnerId === 'anonymous'`（没有或非法 learnerId 头）时不落库，直接返回 `{ ok: true }`。

前端：
- `client/src/stores/userStore.js` 的 `setName` 成功后调用 `PUT /api/learner/profile`（尽力而为，失败不阻塞 UI，下同）。
- 应用启动时（如 `App.jsx` 的现有 `useEffect`）：若本地已有名字则调用 `PUT /api/learner/profile` 补同步（覆盖上线前已有学生）；否则调用 `POST /api/learner/ping`。
- 新增 `client/src/utils/teacherApi.js` 或复用现有 http 工具（实现时按 `client/src/utils/` 现有写法来），统一带 `x-learner-id` / `Authorization` 头。

无名字学生的展示名：`未命名学生`（详情里附 learnerId 前 8 位便于区分）。

### 2. 教师鉴权

- 环境变量 `TEACHER_PASSWORD` 写在服务器 `server/.env`（不进仓库）。**未设置时所有 `/api/teacher/*` 返回 403 `{ message: '教师看板未启用' }`**。
- `POST /api/teacher/login`，body `{ password }`：
  - 用 `crypto.timingSafeEqual` 比较。成功返回 `{ token }`；失败 401，并对同一 IP 做简单失败计数（连续失败 5 次后 60 秒内返回 429），防止公网暴力尝试。
  - token 为无状态签名：`HMAC-SHA256(key=TEACHER_PASSWORD, data='teacher-session-v1')` 的 hex。服务重启后 token 仍有效；改口令后旧 token 自动失效。
- 其余 `/api/teacher/*` 校验请求头 `Authorization: Bearer <token>`，不匹配返回 401。
- 前端把 token 存在 `sessionStorage`（关闭浏览器即失效）；收到 401 时清掉并回到口令输入界面。
- 学生端导航（`NavBar`）不放任何入口。

### 3. 教师 API（`server/routes/teacher.js`，挂载到 `/api/teacher`）

所有时间字段为 UTC 字符串（与现有 `datetime('now')` 一致），前端按本地时区显示。

**`GET /api/teacher/overview`**

返回：

```json
{
  "summary": {
    "studentCount": 12,
    "totalAttempts": 340,
    "overallAccuracy": 0.78,
    "activeToday": 5
  },
  "students": [
    {
      "learnerId": "...",
      "name": "张三",
      "attemptCount": 40,
      "correctCount": 32,
      "accuracy": 0.8,
      "errorCount": 3,
      "lastActiveAt": "2026-12-30 02:11:00"
    }
  ]
}
```

计算口径：
- 学生集合 = `learners` 表所有行 ∪ `quiz_attempts` 中出现的 `learner_id` ∪ `error_book` 中出现的 `learner_id`，排除 `anonymous`。
- `attemptCount` / `correctCount` 来自 `quiz_attempts`；`accuracy = correctCount / attemptCount`，无答题记录时 `accuracy = null`。
- `errorCount` = 该学生 `error_book` 行数。
- `lastActiveAt = max(learners.last_seen_at, 最近一次 quiz_attempts.created_at)`，都空则为 `null`。
- `activeToday` = `lastActiveAt` 落在服务器本地日期“今天”的学生数。
- 学生列表按 `lastActiveAt` 倒序（空排最后）。

**`GET /api/teacher/students/:learnerId`**

返回：

```json
{
  "student": { "learnerId": "...", "name": "张三", "lastActiveAt": "..." },
  "units": [
    { "unitId": "bone", "title": "骨学", "attemptCount": 20, "accuracy": 0.75, "lastAnsweredAt": "..." }
  ],
  "recentAttempts": [
    { "unitId": "bone", "questionId": "q-12", "userAnswer": "B", "correct": 1, "createdAt": "..." }
  ],
  "errors": [
    { "id": 3, "unitId": "bone", "question": "...", "userAnswer": "...", "correctAnswer": "...", "reviewCount": 1, "createdAt": "..." }
  ]
}
```

- `units`：按 `quiz_attempts.unit_id` 分组统计，`title` 用 `buildRegistry().byUnit[unitId]?.title` 解析，解析不到用 `unitId` 本身；按答题数倒序。
- `recentAttempts`：最近 20 条，按 `created_at` 倒序。
- `errors`：该学生全部错题，按 `created_at` 倒序。
- `:learnerId` 只接受 `^[A-Za-z0-9_-]{1,64}$`，否则 400；没有任何记录则 404。

### 4. 教师页面 `/teacher`（前端）

- 路由结构调整：`App.jsx` 中 `/teacher/*` 渲染在独立布局（不包 `.app-shell` 和 `NavBar`）；其余路由保持现状。
- 新增 `client/src/features/teacher/TeacherPage.jsx` + `TeacherPage.css`：
  - **口令界面**：一个密码输入框 + 登录按钮；错误提示“口令不正确”。
  - **总览界面**：顶部 4 张汇总卡（学生数、总答题数、平均正确率、今日活跃）；下方学生表：姓名、答题数、正确率、错题数、最近活跃；表头可点击按答题数/正确率/最近活跃排序，顶部有姓名搜索框；正确率用颜色区分（≥80% 绿、60–80% 橙、<60% 红，均分同理）；点一行进入该学生详情。
  - **详情界面**：返回按钮；学生名 + 最近活跃；按小节的正确率条形列表；错题列表（题目、学生答案、正确答案、复习次数）；最近 20 条答题记录。
  - 右上角“刷新”按钮重新请求当前视图；页面每 30 秒静默刷新一次当前视图。
  - 空状态：还没有学生数据时提示“暂无学生数据”。
- 样式沿用学生端现有 CSS 变量与视觉风格（移动端 480px 居中布局下也可用，但主要是桌面端表格）。

### 5. 错误处理

- 接口层：所有路由 try/catch，失败 500 + `{ message }`（与现有路由一致）。
- 前端：请求失败显示一行错误提示与“重试”按钮；401 回到口令界面。
- 学生端姓名同步失败静默忽略（不影响学习功能）。

### 6. 测试

- 新增 `scripts/api-teacher.test.mjs`（node --test）：测试自己拉起一个独立服务进程（随机/指定端口、`DB_PATH` 指向临时文件、`TEACHER_PASSWORD=test-secret`），结束后关闭并删临时库，不依赖也不污染正在运行的 dev/线上数据库。
  1. 未设 `TEACHER_PASSWORD` 的另一种启动方式下，登录与 overview 都返回 403。
  2. 错误口令登录 → 401；未带 token 访问 overview → 401。
  3. 正确口令登录 → 拿到 token；带 token 访问 overview → 200。
  4. 两个 learnerId 各自上报姓名、写入答题记录（直接走现有 `/api/quiz/.../submit` 或直接往测试库插入）→ overview 里各自的名字/数量/正确率正确；详情只含本人记录（不串数据）。
  5. 非法姓名、非法 learnerId 路径 → 400；连续输错口令 → 429。
- `package.json` 的 `test` 脚本加入新测试文件。
- 本地手工验证：`npm run build && npm start` 后浏览器打开 `/teacher` 走通登录 → 总览 → 详情；同时确认学生端流程不受影响（首次填名、答题仍正常）。

### 7. 部署

- 代码提交推送到 GitHub。
- 服务器：拉取代码 → `server/.env` 增加 `TEACHER_PASSWORD=<老师提供>` → `npm run build` → 重启（pm2 `anatomy`）→ 访问 `http://47.100.193.49:3002/teacher` 验证。
- 口令由用户提供，不写进仓库。

## 涉及文件清单

- 新增：`server/routes/learner.js`、`server/routes/teacher.js`、`client/src/features/teacher/TeacherPage.jsx`、`client/src/features/teacher/TeacherPage.css`、`client/src/utils/teacherApi.js`、`scripts/api-teacher.test.mjs`
- 修改：`server/db/database.js`（learners 表）、`server/index.js`（挂载路由）、`client/src/App.jsx`（路由布局）、`client/src/stores/userStore.js`（姓名上报）、`package.json`（test 脚本）
