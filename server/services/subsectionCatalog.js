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

// 每次调用都重新构建（buildRegistry 每次读盘），内容新增/修改后无需重启服务生效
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
    if (unitTotals.has(unit.unitId)) {
      console.warn('[catalog] unitId 重复，已跳过:', unit.unitId)
      continue
    }
    const subs = unit.subsections || []
    let added = 0
    for (const sub of subs) {
      if (map.has(sub.id)) {
        console.warn('[catalog] subId 重复，已跳过:', sub.id)
        continue
      }
      map.set(sub.id, { subId: sub.id, title: sub.title, unitId: unit.unitId, unitTitle: unit.title })
      added += 1
    }
    unitTotals.set(unit.unitId, { title: unit.title, total: added })
  }
  return { map, unitTotals }
}

export function getCatalog() {
  return buildCatalog()
}

export function getSubsectionMap() {
  return buildCatalog().map
}

export function getUnitTotals() {
  return buildCatalog().unitTotals
}

export function getTotalSubsections() {
  return getSubsectionMap().size
}
