# 内容扩展规范（新增系统数据填充指南）

> 目标：**只新增/编辑 JSON 数据文件 + 改 manifest 一行，不改任何代码**，即可把一个新解剖系统接入 App，且不影响已有「运动系统」。
>
> 运动系统（`chapter-01-运动系统`）为**内置**，走旧路径，请勿改动。本指南用于**新增**系统（消化/呼吸/循环/神经…）。

---

## 一、加一个新系统的 3 步

1. 在 `content/` 下新建目录：`chapter-02-消化系统/`（命名：`chapter-序号-中文系统名`）。
2. 在该目录内按「二、目录结构」放好数据文件。
3. 打开 `content/manifest.json`，把目录名加进 `chapters` 数组：
   ```json
   { "builtinLegacyDir": "chapter-01-运动系统", "chapters": ["chapter-02-消化系统"] }
   ```
   重启服务端即生效，首页会自动出现该系统的学习单元。

> 想先做模板：复制 `content/chapter-02-_template/` 改名即可（该模板未登记进 manifest，不会显示）。

---

## 二、目录结构

```
chapter-02-消化系统/
├── units.json                      （必需）定义"学习单元(tab)"与其小节列表
├── flashcards/
│   └── flashcards.json             （必需）知识闪卡
├── quiz/
│   └── practice-pool.json          （必需）题库
└── atlas/                          （可选）图谱；没有则"图谱闪卡"步骤自动跳过
    ├── atlas_cards.json
    └── *.jpg                        图谱图片，文件名与 atlas_cards.json 的 images 一致
```

---

## 三、各文件字段规范

### 1. units.json（必需）
定义首页展示的「学习单元」（相当于"骨学""肌学"这种 tab）及其小节。

```json
{
  "units": [
    {
      "unitId": "digestive-tract",
      "title": "消化管",
      "subtitle": "口腔到肛门",
      "icon": "🍽️",
      "sections": ["消化管"],
      "subsections": [
        { "id": "sub-d-01", "title": "食管的狭窄", "subsection": "食管", "atlas": ["atlas-d-01"] },
        { "id": "sub-d-02", "title": "胃的分部", "subsection": "胃" }
      ]
    }
  ]
}
```

| 字段 | 必需 | 说明 |
|---|---|---|
| `unitId` | ✅ | **全局唯一**，英文小写+连字符。不可与 `bone`/`muscle` 或其他系统重复 |
| `title` | ✅ | 单元名（首页显示） |
| `subtitle` | ✅ | 副标题 |
| `icon` | ⬜ | emoji，可选 |
| `sections` | ✅ | 字符串数组。用来从本章 flashcards/quiz/atlas 里**认领**数据：数据条目的 `section` 字段命中其中之一，就归到这个 unit |
| `subsections` | ✅ | 小节数组，决定学习地图里的条目 |
| `subsections[].id` | ✅ | **全局唯一**小节 ID，建议带系统前缀（如 `sub-d-01`），不可与运动系统的 `sub-01-xx`/`sub-02-xx` 冲突 |
| `subsections[].title` | ✅ | 小节标题 |
| `subsections[].subsection` | ✅ | **分组标签**。flashcards/quiz 用它精确匹配到本小节（见下） |
| `subsections[].atlas` | ⬜ | 图谱卡 id 数组。不写或留空 → 该小节图谱步骤自动跳过 |

### 2. flashcards/flashcards.json（必需）
知识闪卡数组：
```json
[
  { "id": "dig-001", "front": "食管有几个生理性狭窄？", "back": "3个：起始处、与左主支气管交叉处、穿膈处",
    "tags": ["食管","狭窄"], "section": "消化管", "subsection": "食管" }
]
```
| 字段 | 必需 | 说明 |
|---|---|---|
| `id` | ✅ | 全局唯一 |
| `front` / `back` | ✅ | 问题 / 答案 |
| `section` | ✅ | 必须等于某 unit 的 `sections` 之一 → 决定归属哪个 unit |
| `subsection` | ✅ | 必须等于该 unit 某小节的 `subsection` 值 → 决定归属哪个小节 |
| `tags` | ⬜ | 可选 |

### 3. quiz/practice-pool.json（必需）
```json
{
  "questions": [
    {
      "id": "dig-q-001",
      "type": "multiple_choice",
      "section": "消化管",
      "subsection": "食管",
      "stem": "食管第二个狭窄位于？",
      "options": [
        { "key": "A", "text": "起始处" },
        { "key": "B", "text": "与左主支气管交叉处" },
        { "key": "C", "text": "穿膈处" },
        { "key": "D", "text": "贲门处" }
      ],
      "answer": "B",
      "explanation": "第二狭窄距中切牙约25cm，与左主支气管交叉。"
    }
  ]
}
```
| 字段 | 必需 | 说明 |
|---|---|---|
| `id` | ✅ | 全局唯一 |
| `type` | ✅ | 见下方题型表 |
| `section` | ✅ | 等于某 unit 的 `sections` 之一 |
| `subsection` | ✅ | 等于该 unit 某小节的 `subsection` 值（决定测验筛到哪个小节） |
| `stem` | ✅ | 题干 |
| `options` | 选择题✅ | `[{key,text}]`，单选/多选必填 |
| `answer` | ✅ | 见题型表 |
| `blanks` | 填空⬜ | `[{index,answer}]`，多空填空可选 |
| `explanation` | ⬜ | 解析（错题复测/刷题会显示） |

**题型表（type 必须用这些值）**：
| type | 含义 | answer 格式 | 是否自动判分 |
|---|---|---|---|
| `multiple_choice` | 单选 | 单个字母，如 `"B"` | ✅ |
| `multi_select` | 多选 | `"AC"` 或 `"A,C"` | ✅ |
| `fill_blank` | 填空 | `"答案1、答案2"`（可配 blanks） | ✅（含60%匹配） |
| `term_explanation` | 名词解释 | 参考答案文本 | ❌ 自评 |
| `short_answer` | 简答 | 参考答案文本 | ❌ 自评 |
| `essay` | 论述 | 参考答案文本 | ❌ 自评 |

### 4. atlas/atlas_cards.json（可选）
```json
[
  {
    "id": "atlas-d-01",
    "title": "食管的位置与狭窄",
    "section": "消化管",
    "subsection": "食管",
    "images": ["atlas-d-01.jpg"],
    "structures": [ { "label": "第一狭窄", "desc": "食管起始处" } ],
    "tags": ["食管"]
  }
]
```
- `images` 里的文件名必须真实存在于本章 `atlas/` 目录。
- `id` 被 units.json 的 `subsections[].atlas` 引用。
- 没有图谱就**不建 atlas 目录**，对应小节图谱步骤会自动跳过。

---

## 四、不出 Bug 的硬性校验清单（填完务必自检）

- [ ] 每个 `unitId`、每个 `subsections[].id`、每个闪卡/题目 `id` **全局唯一**，不与运动系统或其他系统重复。
- [ ] flashcards / quiz / atlas 里每个条目的 `section` 都能在某 unit 的 `sections` 里找到。
- [ ] flashcards / quiz / atlas 里每个条目的 `subsection` 都能在对应 unit 的某个 `subsections[].subsection` 里找到（否则学不到/测不到那条数据）。
- [ ] 选择题 `answer` 的字母确实是 `options` 里存在的 key。
- [ ] 所有 JSON 文件用 UTF-8、能被 `JSON.parse` 正确解析（无尾逗号、引号配对）。
- [ ] manifest.json 的 `chapters` 里加了新目录名，且拼写与真实目录一致。

> 服务端对缺字段/坏数据做了**容错跳过**（不会崩，但坏条目不显示），所以"宁缺勿错"——字段对不上顶多那条不出现，不会影响其他系统。
