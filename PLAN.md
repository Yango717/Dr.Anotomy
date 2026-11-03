# 解剖智学 — 赛前完善计划表

> 创建日期：2026-07-27 | 状态：进行中（2026-08-01 更新）
> 目标：在全国医学生 AI 辅助人体解剖学学习能力应用大赛 赛道3 中稳拿一等奖
> 参考文档：`复赛设计方案-解剖智学.md` / `HANDOFF.md`

---

## ✅ 已完成：7个系统图谱（2026-08-01）

> 全部图谱图片从《系统解剖学 第十版》教材PDF按图注提取，非网图。

| 系统 | 目录 | 图谱卡数 | 图片大小 |
|---|---|---|---|
| 消化系统 | chapter-02 | 33 | 2.3M |
| 呼吸系统 | chapter-03 | 27 | 2.4M |
| 循环系统 | chapter-04 | 44 | 4.1M |
| 泌尿生殖系统 | chapter-05 | 32 | 3.4M |
| 神经系统 | chapter-06 | 74 | 7.4M |
| 感觉器 | chapter-07 | 22 | 1.7M |
| 内分泌系统 | chapter-08 | 7 | 504K |

**实现方式**：
- `scripts/extract_atlas.py`：PyMuPDF 从教材PDF提取插图+图注（支持一行多图注、无头xref兜底渲染）
- `scripts/build_atlas.py`：图注→小节策展映射，生成 `atlas_cards.json` + 归档图片
- `scripts/wire_atlas_units.py`：按图号把卡精确挂到 `units.json` 各小节 `atlas` 字段
- `scripts/repair_missing_figs.py`：定向修复被正文干扰的图注

**关键数据修复**：
- `chapter-04/units.json`：circ-conduction-vessels 的 `sections` 补上 `"心"`（原缺，导致心传导小节闪卡/图谱全部不可见——31条数据一致性bug，已修复）
- 图谱数据完整性：239卡，0错（id唯一、section/小节匹配、图片文件齐全）
- API冒烟测试：27个unit图谱端点全通，图片URL全部 HTTP 200

**重启方式**：数据文件按请求实时读取，无需重启服务端。

---

---

## 优先级说明

| 标记 | 含义 |
|---|---|
| 🔴 P0 | 赛前必须完成——直接影响评审打分 |
| 🟡 P1 | 强烈建议赛前完成——提升作品完整度 |
| 🔵 P2 | 时间允许则完成——锦上添花 |

---

## ✅ 功能全量体检（2026-08-01）— 16/16 项通过

> Playwright 全流程实测 + 全部 AI 端点实测。修复了以下 bug：

| 修复 | 文件 | 说明 |
|---|---|---|
| 建议/计划/引导硬编码系统名 | `server/routes/ai.js` | 非骨学单元会显示"肌学/运动系统"，改用 UNIT_NAMES |
| STT 音频 413 被拒 | `server/index.js` | 全局 body 限制 100kb→5mb（录音 WAV 超100kb） |
| 首页标题硬编码"运动系统" | `HomePage.jsx` | 实际列出全部系统，改为"学习章节" |
| 问候/计划用错单元总数 | `progressStore.js` + `HomePage.jsx` | 新增 `unitsLoaded` 标记，等全部单元加载完再生成问候（老用户会错报"47个单元"） |
| 测验数据一致性 | `chapter-04/units.json` | 心传导小节 sections 补"心"（原闪卡/图谱全不可见） |
| **ASR语音识别永远空文本** | `server/services/sttService.js` | 火山响应帧 flags=1/2/3 时 header 后有4字节 sequence 字段，原代码读错 payload 位置导致真实识别结果全被丢弃。修复：按 flags 跳过 sequence + 文本提取兼容多层路径。**实测 TTS→ASR 回环识别成功** |

**语音链路验证（2026-08-01）**：TTS合成（真MP3）→ ffmpeg转16kHz PCM → ASR识别 → 识别文本与原文吻合。整条链路已通。

**已验证可用**：妍学姐对话（注入实时学习上下文）、问候语（真实进度）、学习建议（真实答题正确率）、每日计划、学后点评、步骤引导、智能诊断B1（聚合真实 quiz_attempts+error_book）、AI出题B2、错因分析、TTS语音合成（实测出119KB音频）、STT语音识别（路由/代码已验，**需真人麦克风实测**）、测验评分+错题本+答题记录+进度、5步学习闭环（闪卡→图谱→测验→复测→刷题→完成）、学习画像（积分/连续打卡/正确率条形图/章节状态/时间线）、错题提醒B4。

**数据流验证**：测验提交→error_book+quiz_attempts+unit_progress 三表写入→diagnose 能区分"骨学90%(10题)"与"消化0%(3题)"，个性化方案真实驱动。

> ⚠️ 演示前人工确认项：
> - 麦克风语音输入（STT）需真人测试浏览器录音权限
> - TTS 音色/语速请试听确认

---

## 📦 阶段一：补齐占位系统（设计方案承诺的核心交付物）

> **背景**：设计方案多次提到"覆盖运动系统 + 6 个其他系统占位框架"，但当前 `content/manifest.json` 的 `chapters` 数组为空，仅运动系统（chapter-01）作为 `builtinLegacyDir` 运行。评审时这是最显眼的缺口。
> **工作量**：~1-2小时
> **依赖**：内容模板 `chapter-02-_template/` 已就绪

### 🔴 P0-1：创建6个占位章节目录

基于 `chapter-02-_template/` 的骨架结构，为每个系统创建一个最小可显示的章节。

需要在 `content/` 下创建以下目录结构：
```
chapter-02-消化系统/   (digestive)
chapter-03-呼吸系统/   (respiratory)
chapter-04-循环系统/   (circulatory)
chapter-05-泌尿生殖系统/ (urogenital)
chapter-06-神经系统/   (nervous)
chapter-07-感觉器/     (sensory)
```

每个系统目录需要包含：
- `units.json` — 1-2个占位 section，每个 section 下 1-2 个占位 subsection
- `flashcards/flashcards.json` — 2-3张占位闪卡（content为"敬请期待"）
- `quiz/practice-pool.json` — 2-3道占位题目
- `atlas/` — 可选，暂不需要（模板已有atlas_cards结构）

> 📐 类型定义参考：`content/SCHEMA.md`（含 complete 字段表格和类型枚举）
> 📐 实际数据参考：`chapter-02-_template/units.json` 的 JSON 骨架结构

### 🔴 P0-2：注册到 manifest.json

修改 `content/manifest.json`，将6个新目录名加入 `chapters` 数组：
```json
{
  "builtinLegacyDir": "chapter-01-运动系统",
  "chapters": [
    "chapter-02-消化系统",
    "chapter-03-呼吸系统",
    "chapter-04-循环系统",
    "chapter-05-泌尿生殖系统",
    "chapter-06-神经系统",
    "chapter-07-感觉器"
  ]
}
```

### 🔴 P0-3：更新 aiService.js 中硬编码的 UNIT_NAMES

修改 `server/routes/ai.js`（或 `server/services/aiService.js`）中的单元名称映射，支持所有7个系统名称的中文显示：

```js
const UNIT_NAMES = {
  bone: '骨学', muscle: '肌学',
  // 新增
  digestive: '消化系统', respiratory: '呼吸系统',
  circulatory: '循环系统', urogenital: '泌尿生殖系统',
  nervous: '神经系统', sensory: '感觉器'
}
```

> ⚠️ 实际需要用到的 key 映射取决于 `units.json` 中写入的 unitId 前缀

### 🔴 P0-4：验证

- [ ] 启动应用，首页应显示运动系统 + 6个占位系统（共7个章节入口）
- [ ] 点击任一占位系统的章节卡片，应能进入并看到占位闪卡
- [ ] 占位系统的小节名称、闪卡内容、题目均在UI中正确展示

---

## 📦 阶段二：数据层修复（防止运行时问题）

> **背景**：多个数据一致性问题在当前代码中潜伏，一旦触发会导致体验问题或数据丢失。

### 🟡 P1-1：测验提交加事务保护

**文件**：`server/routes/quiz.js` — `POST /:unitId/submit` 处理器

当前 `db.run()` 三次调用（error_book INSERT → quiz_attempts INSERT → unit_progress UPDATE）没有事务包裹。服务在这三次写入之间崩溃会导致：
- 错误记录了但进度没更新
- 答题记录有了但错误本没写

**修复方案**：
```js
db.run('BEGIN TRANSACTION')
try {
  // ... 三次 db.run
  db.run('COMMIT')
} catch (e) {
  db.run('ROLLBACK')
  throw e
}
```

### 🟡 P1-2：错误本去重（UPSERT）

**文件**：`server/routes/quiz.js` — 错误插入逻辑（约258-261行）

当前是盲 INSERT，同一题答错两次会产生两条记录。改为：
```sql
INSERT OR REPLACE INTO error_book 
  (unit_id, question_id, question, user_answer, correct_answer, review_count, next_review)
VALUES (?, ?, ?, ?, ?, COALESCE((SELECT review_count FROM error_book WHERE question_id = ?), 0) + 1, datetime('now'))
```

或者更简单：先 DELETE 再 INSERT（适合 sql.js 不支持 UPSERT 的情况）。

### 🟡 P1-3：补充 question_card_map 映射

**文件**：`content/chapter-01-运动系统/quiz/question_card_map.json`

当前状态：304道题目中只有179道（59%）映射到了闪卡。有125道题在答错后无法关联闪卡复习。

**修复方案**：
1. 读取 `practice-pool.json` 中所有题目ID
2. 对比 `question_card_map.json` 中已有的映射
3. 为未映射的125道题目补充恰当的闪卡ID引用

> ⚠️ 需了解每道题属于哪个知识点（bone/joint/muscle），然后手动匹配

---

## 📦 阶段三：核心功能修复

### 🔴 P3-1：分离刷题与测验题库

**文件**：`client/src/features/study/StudyPage.jsx`（约69-70行）
**关联文件**：`server/routes/quiz.js` — `getQuizQuestions`

当前刷题（Drill）和测验（Quiz）调用同一个 `getQuizQuestions` API endpoint，导致两组题目完全相同，设计方案中"间隔重复、独立巩固"的设计意图未实现。

**修复方案（方案A——前端最小改动）**：
给 `getQuizQuestions` 传一个 `excludeIds` 参数（测验已出的题目ID），让后端排除这些题目后重新抽样。

**修复方案（方案B——后端新增路由）**：
新增 `GET /api/quiz/:unitId/drill` 路由，从 practice-pool 中做独立抽样，确保与测验无交集。

### 🟡 P3-2：回退模式下错题写入服务端

**文件**：`client/src/features/study/StudyPage.jsx`（约212-245行）

当测验题目不足走闪卡回退模式时（`quizQuestions.length === 0`），错题只记在本地 `subProgress`，不提交服务端 `error_book`。

**修复方案**：
在回退模式中也调用 `errorBookApi.addError()` 将错题提交到服务端。

### 🟡 P3-3：PortraitPage 时间线加日期信息

**文件**：`client/src/features/portrait/PortraitPage.jsx` / `client/src/features/portrait/PortraitPage.css`

当前"学习足迹"是一个已完成单元的扁平列表，没有日期，不是真正的时间线。

**修复方案**：
1. 在 `progressStore` 中记录每个小节完成时的日期时间
2. PortraitPage 按日期分组显示（如"7月25日 — 完成了椎骨的一般形态、肩胛骨的结构"）
3. 可选：加一个简单的CSS时间线纵轴样式

### 🟡 P3-4：错误本区分空状态与加载失败

**文件**：`client/src/features/errorbook/ErrorBookPage.jsx`（约17-18行）

当前 catch 块为空，后端宕机时显示"还没有错题记录"——误导用户。

**修复方案**：
1. 添加 `loading` 和 `error` 状态
2. 加载失败时显示"加载失败，请检查网络"而非"还没有错题记录"

---

## 📦 阶段四：优化与加固（时间允许）

### 🔵 P4-1：修复 TTS 自动播放消息比较逻辑

**文件**：`client/src/components/ChatPanel/ChatPanel.jsx`（约64-71行）

当前通过 `lastMsg !== lastMsgRef.current` 判断新消息，依赖 Zustand 对象引用的不可变性。改为比较 `messages.length` 或给消息加唯一ID比较。

### 🔵 P4-2：AI接口加速率限制

**文件**：`server/routes/ai.js`

为 `/api/ai/chat`、`/api/ai/diagnose`、`/api/ai/generate-quiz` 添加简单的内存级速率限制（如 express-rate-limit 中间件），防止API key被意外大量消耗。

### 🔵 P4-3：/api/reset 加简易认证

**文件**：`server/index.js`（约47行）

为 reset endpoint 添加简单的 token 校验（环境变量 `ADMIN_TOKEN`），防止误操作和恶意调用。

### 🔵 P4-4：清理冗余文件

- `flashcards/knowledge_cards.json` 与 `flashcards/flashcards.json` 完全重复——确认用途后删除或区分内容
- `content/chapter-02-_template/` 建议保留作为文档参考

### 🔵 P4-5：chat_history 持久化（或删除孤儿表）

**文件**：`server/db/database.js` — 表定义 / `server/routes/ai.js` — chat路由

二选一：
1. 在 chat 路由中写入 `chat_history` 表（让聊天记录可跨会话恢复）
2. 从 database.js 中删除 `chat_history` 表定义（清理孤儿代码）

---

## 📋 执行顺序建议

```
第1天上午（~2h）：
  P0-1 → P0-2 → P0-3 → P0-4    补齐6个占位系统 (最影响评审的第一印象)

第1天下午（~2h）：
  P1-1 → P1-2                   数据层事务+去重 (防崩溃)
  P3-1                           分离刷题题库 (方案设计中强调的功能)

第2天上午（~1.5h）：
  P3-2 → P3-3 → P3-4            回退模式错题+时间线+错误本空状态

第2天下午（时间允许）：
  P4-1 → P4-2 → P4-3 → P4-4    加固与清理
```

---

## ⚙️ 开发环境速查

```bash
# 启动项目
cd D:\NEW FOR COPETITION\anatomy-flashback
npm run dev          # 同时启动 server:3001 + client:5175

# 仅构建检查
cd client && npx vite build

# 仅服务端
cd server && node index.js

# 运行测试截图 (需先启动 dev server)
cd _screenshots && node test-bgroup.mjs
cd _screenshots && node test-agroup.mjs
```

| 服务 | 地址 |
|---|---|
| 客户端 (Vite) | `http://localhost:5175` |
| 服务端 (Express) | `http://localhost:3001` |
| API示例 | `GET /api/progress` / `POST /api/ai/chat` |

---

## 📂 关键文件速查

| 文件 | 用途 |
|---|---|
| `server/routes/quiz.js` | 测验提交、错题记录、事务修复 |
| `server/routes/ai.js` | AI诊断/出题/聊天、UNIT_NAMES映射 |
| `server/db/database.js` | 数据库Schema、chat_history表 |
| `client/src/features/study/StudyPage.jsx` | 五步学习主流程、刷题题库 |
| `client/src/features/portrait/PortraitPage.jsx` | 学习画像、时间线 |
| `client/src/features/errorbook/ErrorBookPage.jsx` | 错题本、空状态 |
| `client/src/components/ChatPanel/ChatPanel.jsx` | 妍学姐聊天面板、TTS自动播放 |
| `content/manifest.json` | 章节注册——P0关键文件 |
| `content/SCHEMA.md` | 内容数据结构定义 |
| `content/chapter-02-_template/` | 新系统模板——P0复制基准 |

---

*计划由项目检查生成，所有发现基于 2026-07-27 代码快照。*
