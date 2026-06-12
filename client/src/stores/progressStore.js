import { create } from 'zustand'

/**
 * 全局学习进度 Store
 * 支持小单元（subsection）级别的5步学习流程
 *
 * 学习闭环：闪卡 → 图谱 → 测验 → 错题复测 → 刷题
 */

// 5步学习阶段
export const STEPS = {
  FLASHCARD: 'flashcard',   // ① 知识闪卡
  ATLAS: 'atlas',           // ② 图谱闪卡
  QUIZ: 'quiz',             // ③ 章节测验
  RETEST: 'retest',         // ④ 错题复测
  DRILL: 'drill',           // ⑤ 刷题巩固
  COMPLETE: 'complete',     // ✓ 已完成
}

export const STEP_ORDER = [
  STEPS.FLASHCARD,
  STEPS.ATLAS,
  STEPS.QUIZ,
  STEPS.RETEST,
  STEPS.DRILL,
  STEPS.COMPLETE,
]

export const STEP_LABELS = {
  [STEPS.FLASHCARD]: '知识闪卡',
  [STEPS.ATLAS]: '图谱闪卡',
  [STEPS.QUIZ]: '章节测验',
  [STEPS.RETEST]: '错题复测',
  [STEPS.DRILL]: '刷题巩固',
  [STEPS.COMPLETE]: '已完成',
}

// 从 meta.json 提取的骨学子单元列表
const BONE_SUBSECTIONS = [
  { id: 'sub-01-01', title: '骨的分类', subsection: '骨的概述' },
  { id: 'sub-01-02', title: '骨的构造', subsection: '骨的概述' },
  { id: 'sub-01-03', title: '骨的化学成分', subsection: '骨的概述' },
  { id: 'sub-01-05', title: '椎骨的一般形态', subsection: '躯干骨-椎骨' },
  { id: 'sub-01-06', title: '骶骨和尾骨', subsection: '躯干骨-椎骨' },
  { id: 'sub-01-08', title: '胸骨的整体形态', subsection: '躯干骨-胸骨和肋' },
  { id: 'sub-01-09', title: '肋骨的类型与结构', subsection: '躯干骨-胸骨和肋' },
  { id: 'sub-01-11', title: '脑颅骨的组成', subsection: '颅骨' },
  { id: 'sub-01-13', title: '筛骨的结构', subsection: '颅骨' },
  { id: 'sub-01-14', title: '蝶骨的结构', subsection: '颅骨' },
  { id: 'sub-01-15', title: '颞骨的结构', subsection: '颅骨' },
  { id: 'sub-01-16', title: '面颅骨的组成', subsection: '颅骨' },
  { id: 'sub-01-18', title: '下颌骨的结构', subsection: '颅骨' },
  { id: 'sub-01-20', title: '颅底内面的结构', subsection: '颅骨' },
  { id: 'sub-01-24', title: '锁骨的结构', subsection: '附肢骨-上肢' },
  { id: 'sub-01-25', title: '肩胛骨的结构', subsection: '附肢骨-上肢' },
  { id: 'sub-01-26', title: '肱骨的结构', subsection: '附肢骨-上肢' },
  { id: 'sub-01-29', title: '腕骨的组成与排列', subsection: '附肢骨-上肢' },
  { id: 'sub-01-31', title: '髋骨的组成', subsection: '附肢骨-下肢' },
  { id: 'sub-01-32', title: '股骨的结构', subsection: '附肢骨-下肢' },
  { id: 'sub-01-34', title: '胫骨和腓骨的结构', subsection: '附肢骨-下肢' },
  { id: 'sub-01-35', title: '足骨的组成', subsection: '附肢骨-下肢' },
  { id: 'sub-01-36', title: '关节的基本构造', subsection: '关节概述' },
  { id: 'sub-01-37', title: '关节的辅助结构', subsection: '关节概述' },
  { id: 'sub-01-40', title: '椎骨间的连结', subsection: '脊柱和胸廓' },
  { id: 'sub-01-41', title: '脊柱的整体观与功能', subsection: '脊柱和胸廓' },
  { id: 'sub-01-45', title: '胸廓的组成与形态', subsection: '脊柱和胸廓' },
  { id: 'sub-01-48', title: '肩关节的结构与运动', subsection: '上肢关节' },
  { id: 'sub-01-49', title: '肘关节的结构与运动', subsection: '上肢关节' },
  { id: 'sub-01-55', title: '髋关节的结构与运动', subsection: '下肢关节' },
  { id: 'sub-01-56', title: '膝关节的结构与运动', subsection: '下肢关节' },
]

const MUSCLE_SUBSECTIONS = [
  { id: 'sub-02-01', title: '骨骼肌的构造与分类', subsection: '肌的概述' },
  { id: 'sub-02-02', title: '骨骼肌的辅助结构', subsection: '肌的概述' },
  { id: 'sub-02-05', title: '面肌的名称与分布', subsection: '头肌' },
  { id: 'sub-02-06', title: '咀嚼肌的名称位置与作用', subsection: '头肌' },
  { id: 'sub-02-08', title: '颈浅肌群', subsection: '颈肌' },
  { id: 'sub-02-11', title: '背浅肌群', subsection: '躯干肌' },
  { id: 'sub-02-14', title: '胸大肌的位置与作用', subsection: '躯干肌' },
  { id: 'sub-02-15', title: '胸小肌与前锯肌', subsection: '躯干肌' },
  { id: 'sub-02-18', title: '膈的功能与临床', subsection: '躯干肌' },
  { id: 'sub-02-22', title: '肩带肌（肩袖）', subsection: '上肢肌' },
  { id: 'sub-02-23', title: '臂肌（前群）', subsection: '上肢肌' },
  { id: 'sub-02-24', title: '臂肌（后群）与前臂屈肌群', subsection: '上肢肌' },
  { id: 'sub-02-28', title: '臀大肌与髋关节外旋肌群', subsection: '下肢肌' },
  { id: 'sub-02-30', title: '大腿前群肌（股四头肌）', subsection: '下肢肌' },
  { id: 'sub-02-32', title: '大腿后群肌（腘绳肌）', subsection: '下肢肌' },
  { id: 'sub-02-35', title: '小腿三头肌', subsection: '下肢肌' },
]

// ——— 计算整体进度（提前定义以便 init 时复用） ———
function calcOverall(chapters, subProgress) {
  let total = 0, done = 0
  Object.values(chapters).forEach(ch => {
    ch.subsections.forEach(sub => {
      total += STEP_ORDER.length - 1 // 不计 COMPLETE
      const p = subProgress[sub.id]
      if (p) {
        const idx = STEP_ORDER.indexOf(p.step)
        done += Math.min(idx, STEP_ORDER.length - 1)
      }
    })
  })
  return total > 0 ? Math.round((done / total) * 100) : 0
}

// ——— 持久化 key ———
const STORAGE_KEY = 'anatomy-flashback-progress-v2'

// ——— 日期辅助（本地时区，YYYY-MM-DD） ———
function dateStr(d) {
  const x = new Date(d)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}
function todayStr() { return dateStr(new Date()) }
function yesterdayStr() { return dateStr(Date.now() - 86400000) }

// 积分规则
export const POINTS = { FLASHCARD: 10, QUIZ: 20, QUIZ_BONUS: 15 }

// 默认初始化每个子单元的进度
function initSubProgress(subsections) {
  const map = {}
  subsections.forEach(s => {
    map[s.id] = { step: STEPS.FLASHCARD, flashcardDone: 0, quizScore: null, errors: [] }
  })
  return map
}

// 占位小节生成器（临时撑场面用）
function makePlaceholderSubs(unitPrefix, count = 4) {
  return Array.from({ length: count }, (_, i) => ({
    id: `${unitPrefix}-${String(i + 1).padStart(2, '0')}`,
    title: `示例小节 ${i + 1}`,
    subsection: `占位分组`,
  }))
}

const useProgressStore = create((set, get) => ({
  // 章节定义
  chapters: {
    bone: {
      id: 'bone',
      title: '骨学',
      subtitle: '中轴骨与附肢骨',
      subsections: BONE_SUBSECTIONS,
    },
    muscle: {
      id: 'muscle',
      title: '肌学',
      subtitle: '头肌、躯干肌与四肢肌',
      subsections: MUSCLE_SUBSECTIONS,
    },

    // —— 以下为占位系统（撑场面用，后续填数据时替换真实 subsections）——
    digestive: {
      id: 'digestive',
      title: '消化系统',
      subtitle: '消化管与消化腺',
      subsections: makePlaceholderSubs('sub-dig', 6),
    },
    respiratory: {
      id: 'respiratory',
      title: '呼吸系统',
      subtitle: '鼻、咽、喉、气管、支气管、肺',
      subsections: makePlaceholderSubs('sub-res', 5),
    },
    circulatory: {
      id: 'circulatory',
      title: '循环系统',
      subtitle: '心与血管',
      subsections: makePlaceholderSubs('sub-cir', 5),
    },
    nervous: {
      id: 'nervous',
      title: '神经系统',
      subtitle: '中枢与周围神经',
      subsections: makePlaceholderSubs('sub-nrv', 7),
    },
    urogenital: {
      id: 'urogenital',
      title: '泌尿生殖系统',
      subtitle: '肾、输尿管、膀胱、尿道与生殖器官',
      subsections: makePlaceholderSubs('sub-uro', 5),
    },
    sensory: {
      id: 'sensory',
      title: '感觉器',
      subtitle: '眼、耳与皮肤',
      subsections: makePlaceholderSubs('sub-sen', 4),
    },
  },

  // 子单元级别进度 { [subId]: { step, flashcardDone, quizScore, errors } }
  subProgress: {
    ...initSubProgress(BONE_SUBSECTIONS),
    ...initSubProgress(MUSCLE_SUBSECTIONS),
  },

  // 整体进度
  overallProgress: 0,

  // AI 建议
  aiSuggestion: '欢迎开始学习运动系统！点击骨学下的第一个小单元开始吧。',

  // 每日学习计划
  dailyPlan: null, // { date, dayNumber, totalDays, targetPerDay, todayTarget: [...subIds], planText: '' }

  // 今日学习统计
  todayStats: {
    unitsCompleted: 0,   // 完成的子单元数
    quizzesTaken: 0,     // 做过的测验数
    correctRate: null,    // 正确率 0-100
    completedIds: [],     // 今日完成的子单元 ID
  },

  // ——— A2 连续学习打卡 ———
  streakDays: 0,        // 连续学习天数
  lastStudyDate: null,  // 最近一次学习日期 YYYY-MM-DD

  // ——— A3 学习积分 ———
  points: 0,                 // 总积分
  awardedSteps: {},          // { [subId]: { flashcard:true, quiz:true, bonus:true } } 防止重复计分

  // 获取某个章节的子单元列表（带进度）
  getSubsectionsForChapter: (chapterId) => {
    const state = get()
    const chapter = state.chapters[chapterId]
    if (!chapter) return []
    return chapter.subsections.map(sub => ({
      ...sub,
      progress: state.subProgress[sub.id] || { step: STEPS.FLASHCARD },
    }))
  },

  // 获取某个子单元的进度
  getSubProgress: (subId) => {
    return get().subProgress[subId] || { step: STEPS.FLASHCARD }
  },

  // 推进子单元到下一步
  advanceSubStep: (subId) =>
    set((state) => {
      const current = state.subProgress[subId]
      if (!current) return state
      const idx = STEP_ORDER.indexOf(current.step)
      const nextStep = idx < STEP_ORDER.length - 1 ? STEP_ORDER[idx + 1] : STEPS.COMPLETE
      const newProgress = { ...current, step: nextStep }
      const newSubProgress = { ...state.subProgress, [subId]: newProgress }
      const overall = calcOverall(state.chapters, newSubProgress)
      return { subProgress: newSubProgress, overallProgress: overall }
    }),

  // 更新子单元进度细节
  updateSubProgress: (subId, updates) =>
    set((state) => {
      const current = state.subProgress[subId] || { step: STEPS.FLASHCARD }
      const newSubProgress = { ...state.subProgress, [subId]: { ...current, ...updates } }
      const overall = calcOverall(state.chapters, newSubProgress)
      return { subProgress: newSubProgress, overallProgress: overall }
    }),

  // 更新 AI 建议
  setAiSuggestion: (suggestion) => set({ aiSuggestion: suggestion }),

  // 设置每日学习计划
  setDailyPlan: (plan) => set({ dailyPlan: plan }),

  // 记录今日完成一个子单元（同时维护连续打卡 A2）
  recordTodayComplete: (subId, quizScore) =>
    set((state) => {
      const today = todayStr()
      const isNewDay = state.lastStudyDate !== today

      // —— A2 连续打卡 ——
      let streakDays = state.streakDays || 0
      if (isNewDay) {
        streakDays = state.lastStudyDate === yesterdayStr() ? streakDays + 1 : 1
      } else if (streakDays === 0) {
        streakDays = 1
      }

      // —— 今日统计（跨天自动重置） ——
      const prev = isNewDay
        ? { unitsCompleted: 0, quizzesTaken: 0, correctRate: null, completedIds: [], scores: [] }
        : state.todayStats

      const completedIds = [...(prev.completedIds || []), subId]
      const unitsCompleted = completedIds.length
      const quizzesTaken = quizScore != null ? (prev.quizzesTaken || 0) + 1 : (prev.quizzesTaken || 0)
      const allScores = prev.scores || []
      const scores = quizScore != null ? [...allScores, quizScore] : allScores
      const correctRate = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null

      return {
        todayStats: { unitsCompleted, quizzesTaken, correctRate, completedIds, scores },
        streakDays,
        lastStudyDate: today,
      }
    }),

  // —— A3 积分：按 (subId, key) 去重计分，避免重复学习重复加分 ——
  awardPoints: (subId, key, amount) =>
    set((state) => {
      const awarded = state.awardedSteps[subId] || {}
      if (awarded[key]) return state // 已计分
      const newAwarded = { ...state.awardedSteps, [subId]: { ...awarded, [key]: true } }
      return { points: (state.points || 0) + amount, awardedSteps: newAwarded }
    }),

  // 获取下一个未完成的子单元
  getNextToStudy: () => {
    const state = get()
    const allSubs = []
    Object.values(state.chapters).forEach(ch => {
      ch.subsections.forEach(sub => allSubs.push({ ...sub, chapterId: ch.id }))
    })
    // 返回第一个未完成的
    const next = allSubs.find(s => {
      const p = state.subProgress[s.id]
      return !p || p.step !== STEPS.COMPLETE
    })
    return next || null
  },

  // 获取今日计划中下一个未完成的
  getNextPlanItem: () => {
    const state = get()
    const plan = state.dailyPlan
    if (!plan || !plan.todayTarget) return null
    const nextId = plan.todayTarget.find(id => {
      const p = state.subProgress[id]
      return !p || p.step !== STEPS.COMPLETE
    })
    if (!nextId) return null
    // 找到对应的子单元信息
    let result = null
    Object.values(state.chapters).forEach(ch => {
      const sub = ch.subsections.find(s => s.id === nextId)
      if (sub) result = { ...sub, chapterId: ch.id }
    })
    return result
  },

  // ——— 动态加载新系统单元（方案一：服务端单一数据源）———
  // 把 /api/content/units 返回的、当前还没有的 unit 合并进 chapters。
  // 已存在的 unit（如内置 bone/muscle）一律跳过，绝不覆盖现有功能。
  // 失败或为空时静默保持现状。
  loadUnits: async () => {
    let units
    try {
      const res = await fetch('/api/content/units')
      if (!res.ok) return
      units = await res.json()
    } catch {
      return
    }
    if (!Array.isArray(units) || units.length === 0) return

    set((state) => {
      const chapters = { ...state.chapters }
      const subProgress = { ...state.subProgress }
      let changed = false

      units.forEach((u) => {
        if (!u || !u.unitId || chapters[u.unitId]) return // 已存在则跳过
        const subsections = (u.subsections || [])
          .filter((s) => s && s.id && s.title)
          .map((s) => ({ id: s.id, title: s.title, subsection: s.subsection || '', atlas: Array.isArray(s.atlas) ? s.atlas : [] }))
        if (subsections.length === 0) return
        chapters[u.unitId] = { id: u.unitId, title: u.title || u.unitId, subtitle: u.subtitle || '', subsections }
        subsections.forEach((s) => {
          if (!subProgress[s.id]) {
            subProgress[s.id] = { step: STEPS.FLASHCARD, flashcardDone: 0, quizScore: null, errors: [] }
          }
        })
        changed = true
      })

      if (!changed) return state
      return { chapters, subProgress, overallProgress: calcOverall(chapters, subProgress) }
    })
  },
}))

// ——— 持久化：从 localStorage 恢复 ———
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
  if (saved?.subProgress && Object.keys(saved.subProgress).length > 0) {
    const state = useProgressStore.getState()
    useProgressStore.setState({
      subProgress: { ...state.subProgress, ...saved.subProgress },
      dailyPlan: saved.dailyPlan || null,
      todayStats: saved.todayStats || state.todayStats,
      aiSuggestion: saved.aiSuggestion || state.aiSuggestion,
      streakDays: saved.streakDays || 0,
      lastStudyDate: saved.lastStudyDate || null,
      points: saved.points || 0,
      awardedSteps: saved.awardedSteps || {},
      overallProgress: calcOverall(state.chapters, saved.subProgress),
    })
  }
} catch {
  // localStorage 不可用（隐私模式等），静默忽略
}

// ——— 持久化：自动保存到 localStorage ———
useProgressStore.subscribe((state) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      subProgress: state.subProgress,
      dailyPlan: state.dailyPlan,
      todayStats: state.todayStats,
      aiSuggestion: state.aiSuggestion,
      streakDays: state.streakDays,
      lastStudyDate: state.lastStudyDate,
      points: state.points,
      awardedSteps: state.awardedSteps,
    }))
  } catch {
    // 写入失败静默忽略
  }
})

export default useProgressStore
