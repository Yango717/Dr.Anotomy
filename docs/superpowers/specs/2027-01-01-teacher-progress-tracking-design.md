# 教师看板：学习进度同步与展示设计（2027-01-01）

## 目标

在现有教师学情看板（答题数、正确率、错题）基础上，让老师能**自动**看到每个学生的学习进度：已完成小节数/总数、按单元进度、正在学哪一节及所处步骤、连续学习天数、最近学习时间。

**关键前提：学生无需任何手动操作。** 学生正常使用系统（看闪卡、看图谱、做测验……）时，前端在后台自动把进度快照同步到服务器，与现有测验答题自动入库同一机制。

## 现状

- 学生端进度存在 `client/src/stores/progressStore.js` 的 `subProgress`（localStorage key `anatomy-flashback-progress-v2`）：
  - 每个小节 `subProgress[subId] = { step, flashcardDone, quizScore, errors, ... }`
  - `step` 取值见 `STEPS / STEP_ORDER`：`flashcard`（知识闪卡）→ `atlas`（图谱闪卡）→ `quiz`（章节测验）→ `retest`（错题复测）→ `drill`（刷题巩固）→ `complete`（已完成）
  - 顶层还有 `streakDays`、`lastStudyDate`、`points`。
- 小节总数口径：**137**
  - 运动系统内置（不在内容注册表中）：骨学 31 + 肌学 16 = 47 个，定义在 `progressStore.js` 的 `BONE_SUBSECTIONS / MUSCLE_SUBSECTIONS`
  - 新系统（内容注册表 `buildRegistry()`）：27 个单元、90 个小节（`subsections[].id / title / subsection`）
- 现有服务端表：`learners(learner_id, name, created_at, last_seen_at)`（已有 `ensureColumn` 迁移辅助）、`quiz_attempts`、`error_book`；路由 `server/routes/learner.js` 与 `server/routes/teacher.js`。

## 服务端

### 1. 数据库

`server/db/database.js` 的 `initDB` 中新增：

```sql
CREATE TABLE IF NOT EXISTS learner_progress (
  learner_id     TEXT NOT NULL,
  sub_id         TEXT NOT NULL,
  step           TEXT NOT NULL DEFAULT 'flashcard',
  flashcard_done INTEGER NOT NULL DEFAULT 0,
  quiz_score     REAL,
  updated_at     TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (learner_id, sub_id)
)
```

并用已有 `ensureColumn` 给 `learners` 表加三列：

- `streak_days INTEGER DEFAULT 0`
- `last_study_date TEXT`
- `points INTEGER DEFAULT 0`

**只存“有进展”的小节**：`step = 'flashcard' 且 flashcardDone = 0 且 quizScore 为空` 视为初始状态，不落库；之前存在但快照中回到初始状态的记录要被删除（支持“重新学习本节”重置进度）。

### 2. 小节目录 `server/services/subsectionCatalog.js`

导出：

- `TOTAL_SUBSECTIONS`（= 137，动态由下方两部分计算）
- `getSubsectionMap()` → `Map<subId, { subId, title, unitId, unitTitle }>`，内容来自 `buildRegistry()` 的 `byUnit[unitId].subsections`（标题 `title`、单元标题用 `byUnit[unitId].title`）+ 运动系统内置 47 条（从 `progressStore.js` 的 `BONE_SUBSECTIONS`（unitId `bone`，标题 `骨学`）与 `MUSCLE_SUBSECTIONS`（unitId `muscle`，标题 `肌学`）复制为服务端常量）。
- `getUnitTotals()` → `Map<unitId, { title, total }>`，用于给详情里的单元计分（分母为单元小节总数）。
- `STEP_LABELS = { flashcard:'知识闪卡', atlas:'图谱闪卡', quiz:'章节测验', retest:'错题复测', drill:'刷题巩固', complete:'已完成' }`
- `VALID_STEPS = Object.keys(STEP_LABELS)`

未知 subId（目录里找不到）时，教师端展示回退为 `subId` 本身、单元标题回退 `unitId`。

### 3. 上报接口 `PUT /api/learner/progress`（`server/routes/learner.js`）

请求体：

```json
{
  "items": [
    { "id": "sub-01-01", "step": "atlas", "flashcardDone": 5, "quizScore": null },
    { "id": "sub-dig-01", "step": "complete", "flashcardDone": 6, "quizScore": 100 }
  ],
  "streakDays": 3,
  "lastStudyDate": "2027-01-01",
  "points": 120
}
```

处理规则：

- `req.learnerId === 'anonymous'` 或 `items` 不是数组或 `items.length > 500` → 400 `{ message }`。
- 每条 item：
  - `id` 必须匹配 `^[A-Za-z0-9_-]{1,64}$`，否则跳过该条；
  - `step` 不在 `VALID_STEPS` → 归为 `flashcard`；
  - `flashcardDone` 取整数并截断到 0–9999；
  - `quizScore` 仅当为有限数字时保留（截断 0–100），否则 `null`。
- 先确保 `learners` 有该 learner 行（不存在则 `INSERT OR IGNORE` 空姓名行，和 ping 一致）。
- 读取该 learner 现有 `learner_progress` 行为 Map，逐条比较：
  - item 为初始状态（`flashcard` + `flashcardDone = 0` + `quizScore = null`）：若现有行存在则 `DELETE`，计入变更；
  - 否则若现有行不存在或 `(step, flashcard_done, quiz_score)` 有变化：upsert，`updated_at = datetime('now')`，计入变更；
  - 完全相同的条目：跳过（**不更新 `updated_at`**，不写库）。
- 顶层 `streakDays`（整数 0–99999）、`lastStudyDate`（匹配 `^\d{4}-\d{2}-\d{2}$` 或 null）、`points`（整数 0–10000000）与 `learners` 当前值比较，有变化才更新对应列（`lastStudyDate` 不合法的字段忽略）。
- 只有存在任何变更时才 `db.save()`。
- 返回 `{ ok: true, changed: <变更条目数 + 元数据是否变更算 1> }`。

### 4. `GET /api/teacher/overview` 扩展

学生集合的并集来源增加 `learner_progress` 的 learner_id（仍排除 `anonymous`）。

每个学生对象新增字段：

```json
{
  "progressCompleted": 12,
  "progressTotal": 137,
  "progressPercent": 9,
  "lastProgressAt": "2027-01-01 02:11:00",
  "streakDays": 3,
  "currentStudy": {
    "subId": "sub-dig-10",
    "title": "小肠的分部",
    "unitTitle": "小肠",
    "step": "atlas",
    "stepLabel": "图谱闪卡",
    "updatedAt": "2027-01-01 02:11:00"
  }
}
```

口径：

- `progressCompleted` = 该学生 `learner_progress` 中 `step = 'complete'` 且属于小节目录（`getCatalog().map`）的行数（目录外的小节 ID 不计入）；`progressTotal` = 小节目录总数（`getCatalog().map.size`，当前 137）；`progressPercent = Math.min(100, Math.round(progressCompleted / progressTotal * 100))`（总数为 0 时为 0）。
- `lastProgressAt` = 该学生 `learner_progress.updated_at` 的最大值，无记录为 `null`。
- `streakDays` = `learners.streak_days`（0 默认）。
- `currentStudy` = 该学生 `step <> 'complete'` 的行里 `updated_at` 最新的一条（按 `updated_at DESC, sub_id DESC` 取第一条），标题经小节目录解析；没有任何未完成条目则为 `null`。
- 学生 `lastActiveAt` 的取值来源**不**包含进度更新时间（保持现有口径： learners.last_seen_at 与 quiz_attempts 的较大者），避免影响已有 `activeToday` 统计与测试。

响应 `Cache-Control: no-store` 保持现状。

### 5. `GET /api/teacher/students/:learnerId` 扩展

- 404 判定增加 `learner_progress`：learners / attempts / errors / progress 全部为空才 404。
- 响应新增 `progress` 字段：

```json
{
  "student": { ... },
  "progress": {
    "completed": 12,
    "total": 137,
    "percent": 9,
    "lastProgressAt": "2027-01-01 02:11:00",
    "streakDays": 3,
    "lastStudyDate": "2027-01-01",
    "points": 120,
    "currentStudy": {
      "subId": "sub-dig-10",
      "title": "小肠的分部",
      "unitTitle": "小肠",
      "step": "atlas",
      "stepLabel": "图谱闪卡",
      "updatedAt": "2027-01-01 02:11:00"
    },
    "units": [
      {
        "unitId": "bone",
        "title": "骨学",
        "completed": 3,
        "total": 31,
        "subsections": [
          {
            "subId": "sub-01-01",
            "title": "骨的分类",
            "step": "complete",
            "stepLabel": "已完成",
            "flashcardDone": 5,
            "quizScore": 100,
            "updatedAt": "2027-01-01 01:50:00"
          }
        ]
      }
    ]
  },
  "units": [ ...原测验正确率单元... ],
  "recentAttempts": [...],
  "errors": [...]
}
```

- `units` 只列出该学生**有进度记录**的单元（至少一个非初始条目），按 `completed` 降序、其次最近 `updatedAt` 降序排列；`total` 来自 `getUnitTotals()`（未知单元取该学生在该单元下的条目数）。
- `subsections` 为该单元下有记录的小节，按 `updatedAt` 降序。
- 顶层统计与 overview 同口径；`currentStudy` 取该学生 `step <> 'complete'` 的记录里 `updatedAt` 最新的一条（无则为 `null`），结构同 overview。

## 学生端（全自动，无任何学生操作）

### 1. `client/src/utils/progressSnapshot.js`（纯函数，可单测）

```js
export function buildProgressSnapshot(state)
// state: { subProgress, streakDays, lastStudyDate, points }
// 返回 { items: [{ id, step, flashcardDone, quizScore }], streakDays, lastStudyDate, points }
// 遍历 Object.entries(subProgress)，每项输出：
//   id = subId
//   step = p.step && VALID? p.step : 'flashcard'   （VALID = flashcard/atlas/quiz/retest/drill/complete）
//   flashcardDone = Number.isFinite(p.flashcardDone) ? Math.max(0, Math.trunc(p.flashcardDone)) : 0
//   quizScore = typeof p.quizScore === 'number' && Number.isFinite(p.quizScore) ? p.quizScore : null
// 顶层数值同样做类型/NaN 兜底（缺省 0 / null）
```

发送全量快照（包含初始条目，由服务端按“初始状态不落库 / 回归初始则删除”处理，约 137 条、~8KB），因此“重新学习本节”把进度重置为初始时服务器也能同步删除。

### 2. 客户端 API（`client/src/utils/api.js` 的 `learnerApi`）

```js
syncProgress: (payload) =>
  request('/learner/progress', { method: 'PUT', body: JSON.stringify(payload) }),
```

### 3. 自动同步挂载点（`client/src/App.jsx` 的 `StudentShell`）

- 新增模块级函数 `syncProgressNow()`：`try { const s = useProgressStore.getState(); learnerApi.syncProgress(buildProgressSnapshot(s)).catch(() => {}) } catch {}`；用模块级 `inFlight` 标志防止并发重复请求：若请求进行中再次触发，只置 `pending = true`，当前请求结束后再补发一次。
- `StudentShell` 的 `useEffect` 中：
  1. 订阅 `useProgressStore.subscribe(() => scheduleSync())`，`scheduleSync` 用 2 秒防抖定时器调用 `syncProgressNow()`；
  2. 挂载时立即 `syncProgressNow()` 一次（老学生打开页面即补传当前本地进度）；
  3. `visibilitychange` 事件在 `document.visibilityState === 'hidden'` 时立即 flush（清定时器并同步一次）；
  4. 卸载时取消订阅、清定时器、移除监听。
- 教师页 `/teacher` 不经过 `StudentShell`，不会触发进度上报。
- 同步失败静默忽略，不影响学习功能。

## 教师页面（`client/src/features/teacher/TeacherPage.jsx` + `.css`）

### 总览

- 学生表新增两列（表头在“姓名”之后）：
  - **学习进度**：`{progressCompleted}/{progressTotal} · {progressPercent}%`（无进度记录显示 `0/137 · 0%`）。配色：`progressCompleted = 0` 时用中性灰（`acc--none`，0% 不是“差”）；已有完成进度后才按 `accuracyLevel` 分档配色；
  - **当前学习**：`{currentStudy.title} · {currentStudy.stepLabel}`，为 `null` 显示 `—`（有内容时加 `title` 悬浮提示同样文本）。
- 排序 chips 与可点击表头新增“按进度”（`progress`，按 `progressCompleted` 降序，其次 `progressPercent` 降序）；现有“最近活跃 / 正确率 / 答题数”保留；默认仍为最近活跃。
- 合计卡片保持 4 张不变。

### 学生详情

在姓名/最近活跃标题下、“各小节掌握情况”之前，新增 **“学习进度”** 区块：

- 概览行：已完成 `{completed}/{total}（{percent}%）`、连续学习 `{streakDays} 天`、最近学习时间 `{formatTime(lastProgressAt)}`。
- “当前正在学”卡片（有 `currentStudy` 时显示：单元 · 小节标题 · 步骤徽章 · 时间）。
- 单元进度条：每个有进度的单元一行（单元标题、`{completed}/{total}`、百分比进度条，复用 `.teacher-bar` 样式；进度不是成绩，统一用主色填充 `.teacher-bar__fill--progress`，不复用 `acc-bg--*` 正确率配色；测验掌握情况区块的 `acc-bg--*` 保持不变）。
- 小节明细：按单元分组，每条显示 小节标题、步骤徽章（已完成 / 知识闪卡 / 图谱闪卡 / 章节测验 / 错题复测 / 刷题巩固）、`闪卡 {flashcardDone}`、`测验 {quizScore}%`（无则 `—`）、更新时间。
- 无进度记录时显示空状态“还没有学习进度”。
- 其余既有区块（各小节测验掌握情况、错题明细、最近答题记录）不变。

样式沿用 `tokens.css` 变量与现有 `teacher-*` 类；步骤徽章新增 `.teacher-step`（默认/已完成/进行中三种配色）。

## 错误处理

- 服务端各接口沿用现有 `try/catch → console.error → 500 { message }` 模式；非法输入按第 3 节规则忽略/400。
- 前端进度同步全部静默失败；教师页沿用现有 401 → 口令界面、错误提示 + 重试逻辑。

## 测试

1. `scripts/api-teacher.test.mjs` 追加：
   - `PUT /api/learner/progress`：无 learnerId / anonymous → 400；`items` 非数组 → 400；非法 id 被跳过；非法 step 归一为 `flashcard`；数值越界被截断。
   - 同步与变更检测：上报快照（1 个 complete + 1 个 atlas/flashcardDone=3 + 1 个初始条目）→ 初始条目不落库；相同快照重复上报 → `changed: 0` 且 DB 中 `updated_at` 不变；修改进度 → 值更新；把某条重置回初始 → DB 中该行被删除；`streak_days/points/last_study_date` 写入。
   - overview：`progressCompleted/progressTotal(137)/progressPercent/lastProgressAt/streakDays/currentStudy`（当前学习取最新未完成小节，标题正确）；只有进度记录的学生也出现在列表。
   - 详情：`progress.units` 含 `bone` → `骨学` 内置单元（标题、总数 31）与注册表单元（如 `digestive-overview` → `消化系统总论`，总数 6）；`subsections` 只含有记录的条目且按时间倒序；学生间不串数据；只有进度记录时返回 200（非 404）。
2. `client/src/utils/progressSnapshot.test.mjs`（新）并加入 `package.json` 的 `test` 脚本：全量映射、缺省字段兜底、非法 step 归一、quizScore 非数字转 null。
3. `scripts/teacher.e2e.mjs`：给张三上报一份进度快照（完成 1 个内置小节 + 进行中 1 个）→ 总览表“学习进度”显示 `1/137 · 1%`、“当前学习”显示小节名与步骤；详情出现“学习进度”区块与“已完成”徽章。
4. 本地执行 `npm run build`、`node --test scripts/api-teacher.test.mjs`、`node --test client/src/utils/progressSnapshot.test.mjs`、`node scripts/teacher.e2e.mjs` 全部通过，并截图检查教师页面。

## 部署

- 推送到 GitHub `master`。
- 服务器更新沿用上次流程（git bundle 上传 → `sudo git reset --hard` → `npm run build` → `sudo pm2 restart anatomy`）；**执行前需征得用户明确确认**（auto 模式规则要求写服务器前确认）。
- 无需新环境变量；数据库迁移在启动时自动完成（新表 + learners 新列）。
- 上线后验证：`/api/health`、`/api/teacher/overview` 返回带进度字段；老学生下次打开页面自动补传。

## 不在本次范围

- 学习时长统计、逐次学习行为时间线
- 多设备/多班级、学生手动录入进度
- HTTPS 配置（另行处理）
