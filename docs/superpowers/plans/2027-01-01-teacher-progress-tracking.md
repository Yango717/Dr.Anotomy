# 教师看板学习进度同步与展示 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 学生正常使用系统时自动把学习进度同步到服务器，教师在 `/teacher` 看板能看到每个学生已完成小节数/137、当前正在学的小节与步骤、连续学习天数、按单元进度条与小节状态明细。

**Architecture:** 学生端 `StudentShell` 订阅 `progressStore` 变化，防抖 2 秒把全量进度快照 `PUT /api/learner/progress`（服务端只落库有进展的小节、变化才写库、无变化不碰 `updated_at`）；新增 `subsectionCatalog` 小节目录（运动系统内置 47 + 内容注册表 90 = 137）；教师 overview/detail 接口增加进度字段；`TeacherPage` 展示新列与新区块。

**Tech Stack:** Express + sql.js、React 19 + Zustand + react-router-dom 7、node:test、Playwright。

**设计文档：** `docs/superpowers/specs/2027-01-01-teacher-progress-tracking-design.md`

---

### Task 1: 服务端：小节目录 + 数据表 + 进度上报接口

**Files:**
- Create: `server/services/subsectionCatalog.js`
- Modify: `server/db/database.js`
- Modify: `server/routes/learner.js`
- Modify: `scripts/api-teacher.test.mjs`

- [ ] **Step 1: 创建 `server/services/subsectionCatalog.js`**

```js
import { buildRegistry } from './contentRegistry.js'

// 运动系统内置小节（与 client/src/stores/progressStore.js 保持一致，共 47 个）
const BONE_SUBSECTIONS = [
  ['sub-01-01', '骨的分类'],
  ['sub-01-02', '骨的构造'],
  ['sub-01-03', '骨的化学成分'],
  ['sub-01-05', '椎骨的一般形态'],
  ['sub-01-06', '骶骨和尾骨'],
  ['sub-01-08', '胸骨的整体形态'],
  ['sub-01-09', '肋骨的类型与结构'],
  ['sub-01-11', '脑颅骨的组成'],
  ['sub-01-13', '筛骨的结构'],
  ['sub-01-14', '蝶骨的结构'],
  ['sub-01-15', '颞骨的结构'],
  ['sub-01-16', '面颅骨的组成'],
  ['sub-01-18', '下颌骨的结构'],
  ['sub-01-20', '颅底内面的结构'],
  ['sub-01-24', '锁骨的结构'],
  ['sub-01-25', '肩胛骨的结构'],
  ['sub-01-26', '肱骨的结构'],
  ['sub-01-29', '腕骨的组成与排列'],
  ['sub-01-31', '髋骨的组成'],
  ['sub-01-32', '股骨的结构'],
  ['sub-01-34', '胫骨和腓骨的结构'],
  ['sub-01-35', '足骨的组成'],
  ['sub-01-36', '关节的基本构造'],
  ['sub-01-37', '关节的辅助结构'],
  ['sub-01-40', '椎骨间的连结'],
  ['sub-01-41', '脊柱的整体观与功能'],
  ['sub-01-45', '胸廓的组成与形态'],
  ['sub-01-48', '肩关节的结构与运动'],
  ['sub-01-49', '肘关节的结构与运动'],
  ['sub-01-55', '髋关节的结构与运动'],
  ['sub-01-56', '膝关节的结构与运动'],
]

const MUSCLE_SUBSECTIONS = [
  ['sub-02-01', '骨骼肌的构造与分类'],
  ['sub-02-02', '骨骼肌的辅助结构'],
  ['sub-02-05', '面肌的名称与分布'],
  ['sub-02-06', '咀嚼肌的名称位置与作用'],
  ['sub-02-08', '颈浅肌群'],
  ['sub-02-11', '背浅肌群'],
  ['sub-02-14', '胸大肌的位置与作用'],
  ['sub-02-15', '胸小肌与前锯肌'],
  ['sub-02-18', '膈的功能与临床'],
  ['sub-02-22', '肩带肌（肩袖）'],
  ['sub-02-23', '臂肌（前群）'],
  ['sub-02-24', '臂肌（后群）与前臂屈肌群'],
  ['sub-02-28', '臀大肌与髋关节外旋肌群'],
  ['sub-02-30', '大腿前群肌（股四头肌）'],
  ['sub-02-32', '大腿后群肌（腘绳肌）'],
  ['sub-02-35', '小腿三头肌'],
]

export const STEP_LABELS = {
  flashcard: '知识闪卡',
  atlas: '图谱闪卡',
  quiz: '章节测验',
  retest: '错题复测',
  drill: '刷题巩固',
  complete: '已完成',
}

export const VALID_STEPS = new Set(Object.keys(STEP_LABELS))

let cached = null

function buildCatalog() {
  const map = new Map()
  const unitTotals = new Map()

  BONE_SUBSECTIONS.forEach(([subId, title]) => {
    map.set(subId, { subId, title, unitId: 'bone', unitTitle: '骨学' })
  })
  MUSCLE_SUBSECTIONS.forEach(([subId, title]) => {
    map.set(subId, { subId, title, unitId: 'muscle', unitTitle: '肌学' })
  })
  unitTotals.set('bone', { title: '骨学', total: BONE_SUBSECTIONS.length })
  unitTotals.set('muscle', { title: '肌学', total: MUSCLE_SUBSECTIONS.length })

  const reg = buildRegistry()
  for (const unit of reg.units) {
    const subs = unit.subsections || []
    for (const sub of subs) {
      map.set(sub.id, { subId: sub.id, title: sub.title, unitId: unit.unitId, unitTitle: unit.title })
    }
    unitTotals.set(unit.unitId, { title: unit.title, total: subs.length })
  }
  return { map, unitTotals }
}

function ensureCatalog() {
  if (!cached) cached = buildCatalog()
  return cached
}

export function getSubsectionMap() {
  return ensureCatalog().map
}

export function getUnitTotals() {
  return ensureCatalog().unitTotals
}

export const TOTAL_SUBSECTIONS = getSubsectionMap().size
```

- [ ] **Step 2: 修改 `server/db/database.js`**

在 `learners` 建表语句之后加：

```js
  db.run(`
    CREATE TABLE IF NOT EXISTS learner_progress (
      learner_id     TEXT NOT NULL,
      sub_id         TEXT NOT NULL,
      step           TEXT NOT NULL DEFAULT 'flashcard',
      flashcard_done INTEGER NOT NULL DEFAULT 0,
      quiz_score     REAL,
      updated_at     TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (learner_id, sub_id)
    )
  `)
```

在 `ensureColumn('error_book', 'learner_id', ...)` 之后加：

```js
  ensureColumn('learners', 'streak_days', 'INTEGER DEFAULT 0')
  ensureColumn('learners', 'last_study_date', 'TEXT')
  ensureColumn('learners', 'points', 'INTEGER DEFAULT 0')
```

- [ ] **Step 3: 在 `server/routes/learner.js` 顶部加 import 与辅助函数**

```js
import { VALID_STEPS } from '../services/subsectionCatalog.js'

const PROGRESS_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

function clampInt(v, min, max) {
  const n = Number(v)
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, Math.trunc(n)))
}
```

- [ ] **Step 4: 在 `server/routes/learner.js` 的 `export default router` 之前加进度上报路由**

```js
// PUT /api/learner/progress — 全量进度快照（服务端只保存有进展的小节）
router.put('/progress', (req, res) => {
  try {
    if (req.learnerId === 'anonymous') return res.status(400).json({ message: '缺少 learnerId' })
    const body = req.body || {}
    if (!Array.isArray(body.items) || body.items.length > 500) {
      return res.status(400).json({ message: 'items 必须是数组且不超过 500 条' })
    }
    const db = req.db
    const learnerId = req.learnerId

    const existing = new Map()
    {
      const stmt = db.prepare('SELECT sub_id, step, flashcard_done, quiz_score FROM learner_progress WHERE learner_id = ?')
      try {
        stmt.bind([learnerId])
        while (stmt.step()) {
          const r = stmt.getAsObject()
          existing.set(r.sub_id, {
            step: r.step,
            flashcardDone: Number(r.flashcard_done) || 0,
            quizScore: r.quiz_score === null || r.quiz_score === undefined ? null : Number(r.quiz_score),
          })
        }
      } finally {
        stmt.free()
      }
    }

    let changed = 0
    const seen = new Set()
    for (const raw of body.items) {
      if (!raw || typeof raw !== 'object') continue
      const id = String(raw.id || '')
      if (!PROGRESS_ID_RE.test(id) || seen.has(id)) continue
      seen.add(id)

      const step = VALID_STEPS.has(raw.step) ? raw.step : 'flashcard'
      const flashcardDone = clampInt(raw.flashcardDone, 0, 9999)
      const quizScore = typeof raw.quizScore === 'number' && Number.isFinite(raw.quizScore)
        ? Math.min(100, Math.max(0, raw.quizScore))
        : null
      const isDefault = step === 'flashcard' && flashcardDone === 0 && quizScore === null
      const prev = existing.get(id)

      if (isDefault) {
        if (prev) {
          db.run('DELETE FROM learner_progress WHERE learner_id = ? AND sub_id = ?', [learnerId, id])
          changed += 1
        }
        continue
      }
      if (prev && prev.step === step && prev.flashcardDone === flashcardDone && prev.quizScore === quizScore) continue
      db.run(`
        INSERT INTO learner_progress (learner_id, sub_id, step, flashcard_done, quiz_score, updated_at)
        VALUES (?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(learner_id, sub_id) DO UPDATE SET
          step = excluded.step,
          flashcard_done = excluded.flashcard_done,
          quiz_score = excluded.quiz_score,
          updated_at = datetime('now')
      `, [learnerId, id, step, flashcardDone, quizScore])
      changed += 1
    }

    // 连续学习天数 / 最近学习日 / 积分
    db.run("INSERT OR IGNORE INTO learners (learner_id, name, last_seen_at) VALUES (?, '', datetime('now'))", [learnerId])
    const metaStmt = db.prepare('SELECT streak_days, last_study_date, points FROM learners WHERE learner_id = ?')
    let meta = null
    try {
      metaStmt.bind([learnerId])
      if (metaStmt.step()) meta = metaStmt.getAsObject()
    } finally {
      metaStmt.free()
    }
    const nextStreak = clampInt(body.streakDays, 0, 99999)
    const nextPoints = clampInt(body.points, 0, 10000000)
    const nextDate = typeof body.lastStudyDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.lastStudyDate)
      ? body.lastStudyDate
      : (meta?.last_study_date ?? null)
    const metaChanged = (Number(meta?.streak_days) || 0) !== nextStreak
      || (meta?.last_study_date ?? null) !== nextDate
      || (Number(meta?.points) || 0) !== nextPoints
    if (metaChanged) {
      db.run('UPDATE learners SET streak_days = ?, last_study_date = ?, points = ? WHERE learner_id = ?', [nextStreak, nextDate, nextPoints, learnerId])
      changed += 1
    }

    if (changed > 0) db.save()
    res.json({ ok: true, changed })
  } catch (err) {
    console.error('Learner progress error:', err)
    res.status(500).json({ message: '保存学习进度失败' })
  }
})
```

- [ ] **Step 5: 在 `scripts/api-teacher.test.mjs` 末尾追加测试**

（文件里已有 `jsonRequest`、`readLearnerRow`、`startTestServer`（返回 `{ base, dbPath, stop }`）与顶层 `server`。）

```js
// ——— 学习进度上报 ———
async function readProgressRows(dbPath, learnerId) {
  const SQL = await loadSqlJs()
  const db = new SQL.Database(fs.readFileSync(dbPath))
  try {
    const stmt = db.prepare('SELECT sub_id, step, flashcard_done, quiz_score, updated_at FROM learner_progress WHERE learner_id = ? ORDER BY sub_id')
    stmt.bind([learnerId])
    const rows = []
    while (stmt.step()) rows.push(stmt.getAsObject())
    stmt.free()
    const metaStmt = db.prepare('SELECT streak_days, last_study_date, points FROM learners WHERE learner_id = ?')
    metaStmt.bind([learnerId])
    const meta = metaStmt.step() ? metaStmt.getAsObject() : null
    metaStmt.free()
    return { rows, meta }
  } finally {
    db.close()
  }
}

test('进度上报校验：匿名 400、items 非数组 400、非法 id 跳过、非法 step 归一、数值截断', async () => {
  const id = `stu-prog-val-${Date.now()}`
  const put = (body, learnerId = id) => jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT', body, headers: learnerId ? { 'X-Learner-Id': learnerId } : {},
  })

  let r = await put({ items: [] }, null)
  assert.equal(r.status, 400)
  r = await put({ items: 'nope' })
  assert.equal(r.status, 400)

  r = await put({
    items: [
      { id: 'bad id!', step: 'atlas', flashcardDone: 1, quizScore: null },
      { id: 'sub-01-01', step: 'weird-step', flashcardDone: -5, quizScore: 999 },
      { id: 'sub-01-02', step: 'quiz', flashcardDone: 99999, quizScore: 'abc' },
      null,
    ],
    streakDays: -1,
    lastStudyDate: 'not-a-date',
    points: -100,
  })
  assert.equal(r.status, 200)
  assert.equal(r.data.changed, 2)

  const { rows, meta } = await readProgressRows(server.dbPath, id)
  assert.equal(rows.length, 2)
  const first = rows.find((x) => x.sub_id === 'sub-01-01')
  assert.equal(first.step, 'flashcard')
  assert.equal(first.flashcard_done, 0)
  assert.equal(first.quiz_score, 100)
  const second = rows.find((x) => x.sub_id === 'sub-01-02')
  assert.equal(second.step, 'quiz')
  assert.equal(second.flashcard_done, 9999)
  assert.equal(second.quiz_score, null)
  assert.equal(Number(meta.streak_days), 0)
  assert.equal(meta.last_study_date, null)
  assert.equal(Number(meta.points), 0)
})

test('进度同步：初始条目不入库、无变化不更新时间、修改更新、重置删除', async () => {
  const id = `stu-prog-sync-${Date.now()}`
  const put = (body) => jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT', body, headers: { 'X-Learner-Id': id },
  })

  const snapshot1 = {
    items: [
      { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 100 },
      { id: 'sub-dig-01', step: 'atlas', flashcardDone: 3, quizScore: null },
      { id: 'sub-02-01', step: 'flashcard', flashcardDone: 0, quizScore: null },
    ],
    streakDays: 3,
    lastStudyDate: '2027-01-01',
    points: 120,
  }
  let r = await put(snapshot1)
  assert.equal(r.status, 200)
  assert.equal(r.data.changed, 3) // 2 条进度 + 元数据整体变更计 1（初始条目不落库也不计变更）

  let db1 = await readProgressRows(server.dbPath, id)
  assert.deepEqual(db1.rows.map((x) => x.sub_id), ['sub-01-01', 'sub-dig-01'])
  assert.equal(Number(db1.meta.streak_days), 3)
  assert.equal(db1.meta.last_study_date, '2027-01-01')
  assert.equal(Number(db1.meta.points), 120)
  const updatedBefore = db1.rows.find((x) => x.sub_id === 'sub-01-01').updated_at

  // 相同快照：无任何变更
  r = await put(snapshot1)
  assert.equal(r.data.changed, 0)
  const db2 = await readProgressRows(server.dbPath, id)
  assert.equal(db2.rows.find((x) => x.sub_id === 'sub-01-01').updated_at, updatedBefore)

  // 修改一条 + 把 sub-dig-01 重置回初始 → 删除
  r = await put({
    ...snapshot1,
    items: [
      { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 80 },
      { id: 'sub-dig-01', step: 'flashcard', flashcardDone: 0, quizScore: null },
    ],
  })
  assert.equal(r.status, 200)
  assert.equal(r.data.changed, 2)
  const db3 = await readProgressRows(server.dbPath, id)
  assert.deepEqual(db3.rows.map((x) => x.sub_id), ['sub-01-01'])
  assert.equal(db3.rows[0].quiz_score, 80)
})
```

- [ ] **Step 6: 运行测试**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: 13 tests all PASS（原 11 + 新 2）。

- [ ] **Step 7: 提交**

```bash
git add server/services/subsectionCatalog.js server/db/database.js server/routes/learner.js scripts/api-teacher.test.mjs
git commit -m "feat(server): 小节目录、learner_progress 表与学习进度上报接口"
```

---

### Task 2: 教师 overview 增加学习进度字段

**Files:**
- Modify: `server/routes/teacher.js`
- Modify: `scripts/api-teacher.test.mjs`

- [ ] **Step 1: 在 `scripts/api-teacher.test.mjs` 末尾追加测试**

```js
test('overview 包含学习进度：完成数、总数 137、百分比、当前学习与连续天数', async () => {
  const stamp = Date.now()
  const id = `stu-prog-ov-${stamp}`
  const token = await login()
  const headers = { Authorization: `Bearer ${token}`, 'X-Learner-Id': id }

  let r = await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '钱七' }, headers })
  assert.equal(r.status, 200)
  r = await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT',
    headers,
    body: {
      items: [
        { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 100 },
        { id: 'sub-01-02', step: 'complete', flashcardDone: 5, quizScore: 90 },
        { id: 'sub-dig-01', step: 'atlas', flashcardDone: 6, quizScore: null },
      ],
      streakDays: 4,
      lastStudyDate: '2027-01-01',
      points: 66,
    },
  })
  assert.equal(r.status, 200)

  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(r.status, 200)
  const s = r.data.students.find((x) => x.learnerId === id)
  assert.equal(s.progressCompleted, 2)
  assert.equal(s.progressTotal, 137)
  assert.equal(s.progressPercent, Math.round((2 / 137) * 100))
  assert.ok(s.lastProgressAt)
  assert.equal(s.streakDays, 4)
  assert.equal(s.currentStudy.subId, 'sub-dig-01')
  assert.equal(s.currentStudy.title, '消化系统的组成与功能')
  assert.equal(s.currentStudy.unitTitle, '消化系统总论')
  assert.equal(s.currentStudy.step, 'atlas')
  assert.equal(s.currentStudy.stepLabel, '图谱闪卡')

  // 没有进度的学生也有默认值
  const idle = `stu-prog-ov-idle-${stamp}`
  r = await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '无进度' }, headers: { Authorization: `Bearer ${token}`, 'X-Learner-Id': idle } })
  assert.equal(r.status, 200)
  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${token}` } })
  const si = r.data.students.find((x) => x.learnerId === idle)
  assert.equal(si.progressCompleted, 0)
  assert.equal(si.progressTotal, 137)
  assert.equal(si.progressPercent, 0)
  assert.equal(si.lastProgressAt, null)
  assert.equal(si.streakDays, 0)
  assert.equal(si.currentStudy, null)
})

test('只有进度记录的学生也出现在 overview 列表', async () => {
  const id = `stu-prog-only-${Date.now()}`
  let r = await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT',
    headers: { 'X-Learner-Id': id },
    body: { items: [{ id: 'sub-02-01', step: 'quiz', flashcardDone: 3, quizScore: 50 }] },
  })
  assert.equal(r.status, 200)
  const token = await login()
  r = await jsonRequest(`${server.base}/api/teacher/overview`, { headers: { Authorization: `Bearer ${token}` } })
  const s = r.data.students.find((x) => x.learnerId === id)
  assert.ok(s, '应出现在学生列表中')
  assert.equal(s.name, '')
  assert.equal(s.progressCompleted, 0)
  assert.equal(s.progressPercent, 0)
  assert.equal(s.currentStudy.subId, 'sub-02-01')
  assert.equal(s.currentStudy.title, '骨骼肌的构造与分类')
  assert.equal(s.currentStudy.unitTitle, '肌学')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: 新 2 个测试 FAIL（`progressCompleted` 为 undefined）。

- [ ] **Step 3: 修改 `server/routes/teacher.js`**

import 行改为：

```js
import { buildRegistry } from '../services/contentRegistry.js'
import { getSubsectionMap, STEP_LABELS, TOTAL_SUBSECTIONS } from '../services/subsectionCatalog.js'
```

`overview` 路由内，`learnerRows` 查询改为：

```js
    const learnerRows = queryRows(db, 'SELECT learner_id, name, last_seen_at, streak_days FROM learners')
```

在 `errorCounts` 查询之后加：

```js
    const progressStats = queryRows(db, `
      SELECT learner_id,
             SUM(CASE WHEN step = 'complete' THEN 1 ELSE 0 END) AS completed,
             MAX(updated_at) AS last_progress_at
      FROM learner_progress
      WHERE learner_id <> 'anonymous'
      GROUP BY learner_id
    `)
    const currentRows = queryRows(db, `
      SELECT p.learner_id, p.sub_id, p.step, p.updated_at
      FROM learner_progress p
      WHERE p.learner_id <> 'anonymous' AND p.step <> 'complete'
        AND p.updated_at = (
          SELECT MAX(q.updated_at) FROM learner_progress q
          WHERE q.learner_id = p.learner_id AND q.step <> 'complete'
        )
      ORDER BY p.sub_id DESC
    `)
```

`ensure` 中初始对象增加字段：

```js
        byId.set(id, {
          learnerId: id, name: '', attemptCount: 0, correctCount: 0, errorCount: 0,
          lastSeenAt: null, lastAttemptAt: null,
          progressCompleted: 0, lastProgressAt: null, streakDays: 0, currentStudy: null,
        })
```

`learnerRows.forEach` 中加 `s.streakDays = Number(r.streak_days) || 0`：

```js
    learnerRows.forEach((r) => {
      if (r.learner_id === 'anonymous') return
      const s = ensure(r.learner_id)
      s.name = r.name || ''
      s.lastSeenAt = r.last_seen_at || null
      s.streakDays = Number(r.streak_days) || 0
    })
```

`errorCounts.forEach` 之后加：

```js
    progressStats.forEach((r) => {
      const s = ensure(r.learner_id)
      s.progressCompleted = Number(r.completed) || 0
      s.lastProgressAt = r.last_progress_at || null
    })
    const subMap = getSubsectionMap()
    const seenCurrent = new Set()
    currentRows.forEach((r) => {
      if (seenCurrent.has(r.learner_id)) return
      seenCurrent.add(r.learner_id)
      const info = subMap.get(r.sub_id)
      ensure(r.learner_id).currentStudy = {
        subId: r.sub_id,
        title: info?.title || r.sub_id,
        unitTitle: info?.unitTitle || info?.unitId || r.sub_id,
        step: r.step,
        stepLabel: STEP_LABELS[r.step] || r.step,
        updatedAt: r.updated_at,
      }
    })
```

`students` map 返回对象增加字段（`lastActiveAt` 口径保持不变）：

```js
      return {
        learnerId: s.learnerId,
        name: s.name,
        attemptCount: s.attemptCount,
        correctCount: s.correctCount,
        accuracy: s.attemptCount > 0 ? s.correctCount / s.attemptCount : null,
        errorCount: s.errorCount,
        lastActiveAt,
        progressCompleted: s.progressCompleted,
        progressTotal: TOTAL_SUBSECTIONS,
        progressPercent: TOTAL_SUBSECTIONS > 0 ? Math.round((s.progressCompleted / TOTAL_SUBSECTIONS) * 100) : 0,
        lastProgressAt: s.lastProgressAt,
        streakDays: s.streakDays,
        currentStudy: s.currentStudy,
      }
```

- [ ] **Step 4: 运行测试**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: 15 tests all PASS。

- [ ] **Step 5: 提交**

```bash
git add server/routes/teacher.js scripts/api-teacher.test.mjs
git commit -m "feat(server): 班级总览返回学习进度与当前学习"
```

---

### Task 3: 学生详情返回学习进度明细

**Files:**
- Modify: `server/routes/teacher.js`
- Modify: `scripts/api-teacher.test.mjs`

- [ ] **Step 1: 在 `scripts/api-teacher.test.mjs` 末尾追加测试**

```js
test('学生详情 progress：总体统计、内置/注册表单元标题与总数、当前学习、隔离', async () => {
  const stamp = Date.now()
  const a = `stu-prog-detail-a-${stamp}`
  const b = `stu-prog-detail-b-${stamp}`
  const token = await login()
  const auth = { Authorization: `Bearer ${token}` }

  await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '孙八' }, headers: { ...auth, 'X-Learner-Id': a } })
  await jsonRequest(`${server.base}/api/learner/profile`, { method: 'PUT', body: { name: '周九' }, headers: { ...auth, 'X-Learner-Id': b } })
  let r = await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT',
    headers: { ...auth, 'X-Learner-Id': a },
    body: {
      items: [
        { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 100 },
        { id: 'sub-01-02', step: 'drill', flashcardDone: 4, quizScore: 80 },
        { id: 'sub-dig-01', step: 'complete', flashcardDone: 6, quizScore: 90 },
      ],
      streakDays: 2,
      lastStudyDate: '2027-01-01',
      points: 45,
    },
  })
  assert.equal(r.status, 200)

  r = await jsonRequest(`${server.base}/api/teacher/students/${a}`, { headers: auth })
  assert.equal(r.status, 200)
  const p = r.data.progress
  assert.equal(p.completed, 2)
  assert.equal(p.total, 137)
  assert.equal(p.percent, Math.round((2 / 137) * 100))
  assert.ok(p.lastProgressAt)
  assert.equal(p.streakDays, 2)
  assert.equal(p.lastStudyDate, '2027-01-01')
  assert.equal(p.points, 45)
  assert.ok(p.currentStudy)
  assert.equal(p.currentStudy.subId, 'sub-01-02')
  assert.equal(p.currentStudy.stepLabel, '刷题巩固')

  assert.equal(p.units.length, 2)
  const bone = p.units.find((u) => u.unitId === 'bone')
  assert.equal(bone.title, '骨学')
  assert.equal(bone.completed, 1)
  assert.equal(bone.total, 31)
  assert.equal(bone.subsections.length, 2)
  assert.equal(bone.subsections[0].subId, 'sub-01-02') // 最近更新在前（或时间相同时按 sub_id 升序，由实现保证确定顺序）
  assert.equal(bone.subsections[0].stepLabel, '刷题巩固')
  assert.equal(bone.subsections[0].flashcardDone, 4)
  assert.equal(bone.subsections[0].quizScore, 80)
  const dig = p.units.find((u) => u.unitId === 'digestive-overview')
  assert.equal(dig.title, '消化系统总论')
  assert.equal(dig.total, 6)
  assert.equal(dig.completed, 1)
  assert.equal(dig.subsections[0].title, '消化系统的组成与功能')
  assert.equal(dig.subsections[0].quizScore, 90)

  // 排序：completed 降序（骨学 1=消化 1，同分按最近更新时间）
  assert.equal(p.units[0].completed, 1)

  // 隔离：B 没有进度
  r = await jsonRequest(`${server.base}/api/teacher/students/${b}`, { headers: auth })
  assert.equal(r.status, 200)
  assert.equal(r.data.progress.completed, 0)
  assert.equal(r.data.progress.units.length, 0)
  assert.equal(r.data.progress.currentStudy, null)
})

test('只有进度记录的学生详情返回 200（非 404）', async () => {
  const id = `stu-prog-only-detail-${Date.now()}`
  await jsonRequest(`${server.base}/api/learner/progress`, {
    method: 'PUT',
    headers: { 'X-Learner-Id': id },
    body: { items: [{ id: 'sub-02-01', step: 'atlas', flashcardDone: 2, quizScore: null }] },
  })
  const token = await login()
  const r = await jsonRequest(`${server.base}/api/teacher/students/${id}`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(r.status, 200)
  assert.equal(r.data.progress.units.length, 1)
  assert.equal(r.data.progress.units[0].unitId, 'muscle')
  assert.equal(r.data.progress.units[0].title, '肌学')
  assert.equal(r.data.progress.units[0].total, 16)
})
```

> 排序口径：`progressRows` 统一按 `updated_at DESC, sub_id DESC` 查询（同一次上报可能同秒写入多条，用 `sub_id DESC` 兜底保证顺序确定）。因此测试里 `sub-01-02` 排在 `sub-01-01` 前面，`currentStudy` 取排序后的第一条未完成记录。

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: 新 2 个测试 FAIL（`r.data.progress` undefined）。

- [ ] **Step 3: 修改 `server/routes/teacher.js`**

import 行再加 `getUnitTotals`：

```js
import { getSubsectionMap, getUnitTotals, STEP_LABELS, TOTAL_SUBSECTIONS } from '../services/subsectionCatalog.js'
```

`students/:learnerId` 路由内：

1. `learnerRows` 查询改为：

```js
    const learnerRows = queryRows(db, 'SELECT name, last_seen_at, streak_days, last_study_date, points FROM learners WHERE learner_id = ?', [learnerId])
```

2. 在 `errorRows` 查询之后加：

```js
    const progressRows = queryRows(db, `
      SELECT sub_id, step, flashcard_done, quiz_score, updated_at
      FROM learner_progress
      WHERE learner_id = ?
      ORDER BY updated_at DESC, sub_id DESC
    `, [learnerId])
```

3. 404 判断改为：

```js
    if (!learnerRows.length && !unitRows.length && !errorRows.length && !progressRows.length) {
      return res.status(404).json({ message: '没有找到该学生的数据' })
    }
```

4. 在 `const lastActiveAt = ...` 之后计算进度：

```js
    const subMap = getSubsectionMap()
    const unitTotals = getUnitTotals()
    const progressCompleted = progressRows.filter((r) => r.step === 'complete').length
    const lastProgressAt = progressRows.length
      ? progressRows.reduce((max, r) => (r.updated_at > max ? r.updated_at : max), '')
      : null
    const unitMap = new Map()
    progressRows.forEach((r) => {
      const info = subMap.get(r.sub_id)
      const uid = info?.unitId || 'unknown'
      if (!unitMap.has(uid)) {
        unitMap.set(uid, {
          unitId: uid,
          title: info?.unitTitle || uid,
          completed: 0,
          total: unitTotals.get(uid)?.total ?? 0,
          subsections: [],
          latestAt: '',
        })
      }
      const u = unitMap.get(uid)
      if (r.step === 'complete') u.completed += 1
      if (r.updated_at > u.latestAt) u.latestAt = r.updated_at
      u.subsections.push({
        subId: r.sub_id,
        title: info?.title || r.sub_id,
        step: r.step,
        stepLabel: STEP_LABELS[r.step] || r.step,
        flashcardDone: Number(r.flashcard_done) || 0,
        quizScore: r.quiz_score === null || r.quiz_score === undefined ? null : Number(r.quiz_score),
        updatedAt: r.updated_at,
      })
    })
    const progressUnits = [...unitMap.values()]
      .sort((x, y) => (y.completed - x.completed) || String(y.latestAt).localeCompare(String(x.latestAt)))
      .map(({ latestAt, ...rest }) => ({ ...rest, total: rest.total > 0 ? rest.total : rest.subsections.length }))
    const currentRow = progressRows.find((r) => r.step !== 'complete') || null
    const currentInfo = currentRow ? subMap.get(currentRow.sub_id) : null
    const currentStudy = currentRow
      ? {
          subId: currentRow.sub_id,
          title: currentInfo?.title || currentRow.sub_id,
          unitTitle: currentInfo?.unitTitle || currentInfo?.unitId || currentRow.sub_id,
          step: currentRow.step,
          stepLabel: STEP_LABELS[currentRow.step] || currentRow.step,
          updatedAt: currentRow.updated_at,
        }
      : null
```

5. 响应对象在 `student: {...},` 之后加 `progress` 字段：

```js
      progress: {
        completed: progressCompleted,
        total: TOTAL_SUBSECTIONS,
        percent: TOTAL_SUBSECTIONS > 0 ? Math.round((progressCompleted / TOTAL_SUBSECTIONS) * 100) : 0,
        lastProgressAt,
        streakDays: Number(learnerRows[0]?.streak_days) || 0,
        lastStudyDate: learnerRows[0]?.last_study_date ?? null,
        points: Number(learnerRows[0]?.points) || 0,
        currentStudy,
        units: progressUnits,
      },
```

- [ ] **Step 4: 运行测试**

Run: `node --test scripts/api-teacher.test.mjs`
Expected: 17 tests all PASS。

- [ ] **Step 5: 提交**

```bash
git add server/routes/teacher.js scripts/api-teacher.test.mjs
git commit -m "feat(server): 学生详情返回学习进度明细"
```

---

### Task 4: 客户端进度快照构造 + 自动上报

**Files:**
- Create: `client/src/utils/progressSnapshot.js`
- Create: `client/src/utils/progressSnapshot.test.mjs`
- Modify: `client/src/utils/api.js`（`learnerApi.syncProgress`）
- Modify: `client/src/App.jsx`（`StudentShell` 自动同步）
- Modify: `package.json`（`test` 脚本加入 `client/src/utils/progressSnapshot.test.mjs`）

- [ ] **Step 1: 写失败的单元测试 `client/src/utils/progressSnapshot.test.mjs`**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildProgressSnapshot } from './progressSnapshot.js'

test('buildProgressSnapshot 全量映射 subProgress 并兜底字段', () => {
  const snapshot = buildProgressSnapshot({
    subProgress: {
      'sub-01-01': { step: 'complete', flashcardDone: 5, quizScore: 100, errors: ['x'] },
      'sub-dig-01': { step: 'atlas', flashcardDone: 3, quizScore: null },
      'sub-02-01': { step: 'flashcard', flashcardDone: 0, quizScore: null },
      'sub-02-02': { step: 'bogus', flashcardDone: -2, quizScore: NaN },
      'sub-02-05': { step: 'quiz', flashcardDone: '7', quizScore: 150 },
    },
    streakDays: 3,
    lastStudyDate: '2027-01-01',
    points: 120,
  })
  assert.equal(snapshot.items.length, 5)
  assert.deepEqual(snapshot.items[0], { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 100 })
  assert.deepEqual(snapshot.items[2], { id: 'sub-02-01', step: 'flashcard', flashcardDone: 0, quizScore: null })
  assert.deepEqual(snapshot.items[3], { id: 'sub-02-02', step: 'flashcard', flashcardDone: 0, quizScore: null })
  assert.deepEqual(snapshot.items[4], { id: 'sub-02-05', step: 'quiz', flashcardDone: 7, quizScore: 100 })
  assert.equal(snapshot.streakDays, 3)
  assert.equal(snapshot.lastStudyDate, '2027-01-01')
  assert.equal(snapshot.points, 120)
})

test('buildProgressSnapshot 对空状态与非法顶层值兜底', () => {
  const empty = buildProgressSnapshot(undefined)
  assert.deepEqual(empty, { items: [], streakDays: 0, lastStudyDate: null, points: 0 })
  const bad = buildProgressSnapshot({ subProgress: null, streakDays: -3, lastStudyDate: '2027/01/01', points: 'abc' })
  assert.deepEqual(bad, { items: [], streakDays: 0, lastStudyDate: null, points: 0 })
})
```

执行把 `client/src/utils/progressSnapshot.test.mjs` 插入 `package.json` 的 `test` 脚本中 `client/src/utils/learner.test.mjs` 之后（其余不变）。

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test client/src/utils/progressSnapshot.test.mjs`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 创建 `client/src/utils/progressSnapshot.js`**

```js
/**
 * 学生学习进度快照构造（教师看板用）
 * 学生端每次进度变化后后台自动上报，学生无感。
 */
const VALID_STEPS = new Set(['flashcard', 'atlas', 'quiz', 'retest', 'drill', 'complete'])

function toSafeInt(v, min, max) {
  const n = Number(v)
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

export function buildProgressSnapshot(state = {}) {
  const subProgress = state.subProgress && typeof state.subProgress === 'object' ? state.subProgress : {}
  const items = Object.entries(subProgress).map(([id, raw]) => {
    const p = raw || {}
    return {
      id,
      step: VALID_STEPS.has(p.step) ? p.step : 'flashcard',
      flashcardDone: toSafeInt(p.flashcardDone, 0, 9999),
      quizScore: typeof p.quizScore === 'number' && Number.isFinite(p.quizScore)
        ? Math.min(100, Math.max(0, p.quizScore))
        : null,
    }
  })
  return {
    items,
    streakDays: toSafeInt(state.streakDays, 0, 99999),
    lastStudyDate: typeof state.lastStudyDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(state.lastStudyDate)
      ? state.lastStudyDate
      : null,
    points: toSafeInt(state.points, 0, 10000000),
  }
}
```

Run: `node --test client/src/utils/progressSnapshot.test.mjs`
Expected: 2 tests PASS。

- [ ] **Step 4: `client/src/utils/api.js` 的 `learnerApi` 加 `syncProgress`**

```js
export const learnerApi = {
  syncProfile: (name) =>
    request('/learner/profile', { method: 'PUT', body: JSON.stringify({ name }) }),
  ping: () =>
    request('/learner/ping', { method: 'POST' }),
  syncProgress: (payload) =>
    request('/learner/progress', { method: 'PUT', body: JSON.stringify(payload) }),
}
```

- [ ] **Step 5: 修改 `client/src/App.jsx` 自动同步**

顶部 import 加：

```js
import { buildProgressSnapshot } from './utils/progressSnapshot'
```

模块级别加（放在 `syncLearnerOnStartup` 之后）：

```js
// ——— 学习进度自动同步（学生无感）———
let progressSyncTimer = null
let progressSyncInFlight = false
let progressSyncPending = false

function syncProgressNow() {
  if (progressSyncTimer) { clearTimeout(progressSyncTimer); progressSyncTimer = null }
  if (progressSyncInFlight) { progressSyncPending = true; return }
  progressSyncInFlight = true
  let payload
  try {
    payload = buildProgressSnapshot(useProgressStore.getState())
  } catch {
    progressSyncInFlight = false
    return
  }
  learnerApi.syncProgress(payload)
    .catch(() => {})
    .finally(() => {
      progressSyncInFlight = false
      if (progressSyncPending) {
        progressSyncPending = false
        syncProgressNow()
      }
    })
}

function scheduleProgressSync() {
  if (progressSyncTimer) clearTimeout(progressSyncTimer)
  progressSyncTimer = setTimeout(syncProgressNow, 2000)
}
```

`StudentShell` 的 `useEffect` 改为：

```js
  useEffect(() => {
    syncLearnerOnStartup()
    syncProgressNow()
    const unsubscribe = useProgressStore.subscribe(() => scheduleProgressSync())
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') syncProgressNow()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisibility)
      if (progressSyncTimer) { clearTimeout(progressSyncTimer); progressSyncTimer = null }
    }
  }, [])
```

- [ ] **Step 6: 验证**

Run: `npm run build` → 成功。
Run: `node --test client/src/utils/progressSnapshot.test.mjs` → 2/2 PASS。
Run: `node --test scripts/api-teacher.test.mjs` → 17/17 PASS（服务端未受影响）。

- [ ] **Step 7: 提交**

```bash
git add client/src/utils/progressSnapshot.js client/src/utils/progressSnapshot.test.mjs client/src/utils/api.js client/src/App.jsx package.json
git commit -m "feat(client): 学生学习进度快照自动上报"
```

---

### Task 5: 教师页面展示学习进度

**Files:**
- Modify: `client/src/features/teacher/TeacherPage.jsx`
- Modify: `client/src/features/teacher/TeacherPage.css`

- [ ] **Step 1: 修改 `TeacherPage.jsx`**

1. `SORTS` 增加（放在 `lastActive` 之后）：

```js
  progress: {
    label: '学习进度',
    compare: (a, b) => (b.progressPercent ?? 0) - (a.progressPercent ?? 0),
  },
```

2. 总览表 `<thead>` 改为：

```jsx
                  <tr>
                    <th>姓名</th>
                    <th onClick={() => setSortKey('progress')}>学习进度{sortKey === 'progress' ? ' ↓' : ''}</th>
                    <th>当前学习</th>
                    <th onClick={() => setSortKey('attempts')}>答题数{sortKey === 'attempts' ? ' ↓' : ''}</th>
                    <th onClick={() => setSortKey('accuracy')}>正确率{sortKey === 'accuracy' ? ' ↓' : ''}</th>
                    <th>错题数</th>
                    <th onClick={() => setSortKey('lastActive')}>最近活跃{sortKey === 'lastActive' ? ' ↓' : ''}</th>
                  </tr>
```

3. 总览表 `<tbody>` 行内单元格改为：

```jsx
                      <td title={s.learnerId}>{displayName(s)}</td>
                      <td className={`acc acc--${accuracyLevel((s.progressPercent ?? 0) / 100)}`}>
                        {s.progressCompleted}/{s.progressTotal} · {s.progressPercent ?? 0}%
                      </td>
                      <td>{s.currentStudy ? `${s.currentStudy.title} · ${s.currentStudy.stepLabel}` : '—'}</td>
                      <td>{s.attemptCount}</td>
                      <td className={`acc acc--${accuracyLevel(s.accuracy)}`}>{pct(s.accuracy)}</td>
                      <td>{s.errorCount}</td>
                      <td>{formatTime(s.lastActiveAt)}</td>
```

4. `StudentDetail` 中解构增加 `progress`：

```js
  const { student, progress, units, recentAttempts, errors } = detail
```

在 `teacher-detail-head` 的 `</div>` 之后、`各小节掌握情况` section 之前插入：

```jsx
      <ProgressSection progress={progress} />
```

5. 在 `SummaryCard` 组件之前（或文件合适位置）新增组件与辅助：

```jsx
function stepClass(step) {
  return step === 'complete' ? 'is-done' : 'is-doing'
}

function ProgressSection({ progress }) {
  if (!progress) return null
  const { completed, total, percent, lastProgressAt, streakDays, points, currentStudy, units } = progress
  if (!units || units.length === 0) {
    return (
      <section className="teacher-section">
        <h3 className="teacher-section__title">学习进度</h3>
        <div className="teacher-empty">还没有学习进度</div>
      </section>
    )
  }
  return (
    <section className="teacher-section">
      <h3 className="teacher-section__title">学习进度</h3>
      <div className="teacher-progress-stats">
        <span>已完成 <strong>{completed}/{total}</strong>（{percent}%）</span>
        <span>连续学习 <strong>{streakDays}</strong> 天</span>
        <span>最近学习：{formatTime(lastProgressAt)}</span>
        {points > 0 && <span>积分 <strong>{points}</strong></span>}
      </div>
      {currentStudy && (
        <div className="teacher-current">
          <span className="teacher-current__label">当前正在学</span>
          <span className="teacher-current__title">{currentStudy.unitTitle} · {currentStudy.title}</span>
          <span className={`teacher-step ${stepClass(currentStudy.step)}`}>{currentStudy.stepLabel}</span>
          <span className="teacher-muted">{formatTime(currentStudy.updatedAt)}</span>
        </div>
      )}
      <div className="teacher-units">
        {units.map((u) => {
          const uPct = u.total > 0 ? Math.round((u.completed / u.total) * 100) : 0
          return (
            <div key={u.unitId} className="teacher-unit">
              <div className="teacher-unit__head">
                <span className="teacher-unit__title">{u.title}</span>
                <span>{u.completed}/{u.total} · {uPct}%</span>
              </div>
              <div className="teacher-bar">
                <div
                  className={`teacher-bar__fill acc-bg--${accuracyLevel(uPct / 100)}`}
                  style={{ width: `${uPct}%` }}
                />
              </div>
              <ul className="teacher-sublist">
                {u.subsections.map((sub) => (
                  <li key={sub.subId} className="teacher-subrow">
                    <span className="teacher-subrow__title">{sub.title}</span>
                    <span className={`teacher-step ${stepClass(sub.step)}`}>{sub.stepLabel}</span>
                    <span>闪卡 {sub.flashcardDone}</span>
                    <span>测验 {sub.quizScore === null || sub.quizScore === undefined ? '—' : sub.quizScore}</span>
                    <span>{formatTime(sub.updatedAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}
```

- [ ] **Step 2: 修改 `TeacherPage.css`**

把：

```css
.teacher-table th:first-child,
.teacher-table th:nth-child(4) { cursor: default; }
```

改为：

```css
.teacher-table th:nth-child(1),
.teacher-table th:nth-child(3),
.teacher-table th:nth-child(6) { cursor: default; }
```

在文件末尾（`@media` 之前或之后均可）追加：

```css
/* — 学习进度 — */
.teacher-progress-stats {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-sm) var(--space-lg);
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  margin-bottom: var(--space-md);
}

.teacher-progress-stats strong {
  color: var(--color-text-primary);
  font-weight: var(--weight-semibold);
}

.teacher-current {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-sm) var(--space-md);
  background: var(--color-bg-card);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  padding: var(--space-md);
  margin-bottom: var(--space-md);
  font-size: var(--text-sm);
}

.teacher-current__label { font-size: var(--text-xs); color: var(--color-text-secondary); }
.teacher-current__title { font-weight: var(--weight-medium); }

.teacher-step {
  display: inline-block;
  font-size: var(--text-xs);
  padding: 2px 8px;
  border-radius: var(--radius-full);
  background: var(--color-bg-warm-deep);
  color: var(--color-text-secondary);
}

.teacher-step.is-doing { background: var(--color-primary-ghost); color: var(--color-primary-dark); }
.teacher-step.is-done { background: var(--color-primary); color: var(--color-text-on-primary); }

.teacher-sublist {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  margin-top: var(--space-md);
}

.teacher-subrow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-sm) var(--space-md);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  padding: 6px 0;
  border-top: 1px solid var(--color-bg-warm-deep);
}

.teacher-subrow__title {
  font-size: var(--text-sm);
  color: var(--color-text-primary);
  font-weight: var(--weight-medium);
}
```

- [ ] **Step 3: 验证构建**

Run: `npm run build` → 成功。

- [ ] **Step 4: 提交**

```bash
git add client/src/features/teacher/TeacherPage.jsx client/src/features/teacher/TeacherPage.css
git commit -m "feat(client): 教师看板展示学习进度列与明细区块"
```

---

### Task 6: 端到端验证与全量回归

**Files:**
- Modify: `scripts/teacher.e2e.mjs`

- [ ] **Step 1: 在 `scripts/teacher.e2e.mjs` 造数据段（`张三提交全错测验` 的 `check` 之后）加**

```js
  const progressRes = await fetch(`${base}/api/learner/progress`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Learner-Id': learnerA },
    body: JSON.stringify({
      items: [
        { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 100 },
        { id: 'sub-dig-01', step: 'atlas', flashcardDone: 6, quizScore: null },
      ],
      streakDays: 3,
      lastStudyDate: '2027-01-01',
      points: 120,
    }),
  })
  check(progressRes.ok, '接口造数据：张三上报学习进度')
```

- [ ] **Step 2: 总览断言段（`李四行正确率显示占位符` 之后）加**

```js
  check(zhangRow.includes('1/137') && zhangRow.includes('1%'), '张三行显示学习进度 1/137 · 1%')
  check(tableText.includes('图谱闪卡'), '总览显示当前学习步骤')
  check(tableText.includes('消化系统的组成与功能'), '总览显示当前学习小节标题')
```

- [ ] **Step 3: 张三详情断言段（`最近答题记录显示错误状态` 之后）加**

```js
  check(detailText.includes('学习进度'), '详情包含学习进度区块')
  check(detailText.includes('1/137（1%）'), '详情显示已完成 1/137（1%）')
  check(detailText.includes('已完成') && detailText.includes('图谱闪卡'), '详情显示小节步骤徽章')
  check(detailText.includes('骨学') && detailText.includes('骨的分类'), '详情显示内置骨学单元进度')
  check(detailText.includes('连续学习'), '详情显示连续学习天数')
```

- [ ] **Step 4: 李四详情断言段（`李四详情显示最近答题空状态` 之后）加**

```js
  check(emptyDetailText.includes('还没有学习进度'), '李四详情显示学习进度空状态')
```

- [ ] **Step 5: 运行全部验证**

```bash
npm run build
node --test scripts/api-teacher.test.mjs
node --test client/src/utils/progressSnapshot.test.mjs
node --test client/src/utils/learner.test.mjs
node scripts/teacher.e2e.mjs
```
Expected: 构建成功；API 17/17；快照 2/2；learner 5/5；e2e 全部 PASS 并以 `全部通过` 结束（截图 `_screenshots/teacher-e2e-*.png` 更新）。查看截图确认总览表新列与详情学习进度区块排版正常。

- [ ] **Step 6: 提交**

```bash
git add scripts/teacher.e2e.mjs
git commit -m "test(e2e): 教师看板学习进度断言"
```

---

### Task 7: 推送与上线（需先征得用户明确确认再写服务器）

**Files:** 无代码改动。

- [ ] **Step 1: 推送**

Run: `git push origin master`

- [ ] **Step 2: 征得用户确认后再执行服务器更新**

当前 auto-mode 规则：对 47.100.193.49 的远程写操作需用户明确确认。确认后按既有流程：

1. 本地 `git bundle create ../anatomy-update.bundle master`；`scp` 到 `admin@47.100.193.49:/tmp/anatomy-update.bundle`；
2. `ssh -i ~/.ssh/id_ed25519_aliyun admin@47.100.193.49 "cd /opt/anatomy && sudo git fetch /tmp/anatomy-update.bundle master && sudo git reset --hard FETCH_HEAD && rm -f /tmp/anatomy-update.bundle"`；
3. `sudo bash -lc 'cd /opt/anatomy && npm run build'`；`sudo pm2 restart anatomy`；
4. 验证：`curl -s http://47.100.193.49:3002/api/health`；登录 `/api/teacher/login` 拿 token 后请求 `/api/teacher/overview`，确认学生对象含 `progressCompleted/progressTotal/progressPercent/currentStudy`；`/api/teacher/students/<id>` 含 `progress` 字段。
5. 清理本地临时 bundle 文件（`D:\NEW FOR COPETITION\anatomy-update.bundle`）。

---

## 自检记录

- 设计文档各要求对应任务：数据表/目录/上报接口（Task 1）、overview 字段（Task 2）、详情 progress（Task 3）、学生端自动快照上报（Task 4）、教师页展示（Task 5）、测试（Task 1-3、4、6）、部署（Task 7）。
- 字段名一致：上报 `items[{id, step, flashcardDone, quizScore}] / streakDays / lastStudyDate / points`；overview `progressCompleted / progressTotal / progressPercent / lastProgressAt / streakDays / currentStudy{subId,title,unitTitle,step,stepLabel,updatedAt}`；详情 `progress{completed,total,percent,lastProgressAt,streakDays,lastStudyDate,points,currentStudy,units[{unitId,title,completed,total,subsections[{subId,title,step,stepLabel,flashcardDone,quizScore,updatedAt}]}]}`。
- 排序口径统一为 `updated_at DESC, sub_id DESC`（同秒并列时较大 sub_id 在前），Task 2/3 与测试一致。
