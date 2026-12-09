/**
 * 运动系统（chapter-01）图谱卡 → 可见小节 的唯一映射。
 *
 * 为什么需要它：
 * - 旧版 atlas_cards.json 的 subsection 字段统一写成「图谱」，无法定位知识点；
 * - 页面展示、服务端检索、图谱映射校验都需要同一份对应关系。
 *
 * 注意：这里只放运动系统的旧数据；新系统以各章 units.json 的
 * subsections[].atlas 为权威映射，不要重复维护。
 */
export const LEGACY_ATLAS_SUBSECTION_MAP = {
  // 骨学概述
  'sub-01-02': ['atlas-001', 'atlas-002'],   // 骨的构造
  // 躯干骨-椎骨
  'sub-01-05': ['atlas-003', 'atlas-004', 'atlas-005'],  // 椎骨的一般形态
  'sub-01-06': ['atlas-006'],                              // 骶骨和尾骨
  // 躯干骨-胸骨和肋
  'sub-01-08': ['atlas-007'],                              // 胸骨的整体形态
  'sub-01-09': ['atlas-008'],                              // 肋骨的类型与结构
  // 颅骨
  'sub-01-20': ['atlas-009'],                              // 颅底内面的结构
  // 附肢骨-上肢
  'sub-01-24': ['atlas-010'],                              // 锁骨的结构
  'sub-01-25': ['atlas-011'],                              // 肩胛骨的结构
  'sub-01-26': ['atlas-012', 'atlas-013'],                 // 肱骨的结构 + 桡尺骨
  'sub-01-29': ['atlas-014'],                              // 腕骨的组成与排列
  // 附肢骨-下肢
  'sub-01-31': ['atlas-015'],                              // 髋骨的组成
  'sub-01-32': ['atlas-016'],                              // 股骨的结构
  'sub-01-34': ['atlas-017'],                              // 胫骨和腓骨的结构
  'sub-01-35': ['atlas-018'],                              // 足骨的组成
  // 关节概述
  'sub-01-36': ['atlas-019'],                              // 关节的基本构造
  'sub-01-37': ['atlas-019'],                              // 关节的辅助结构
  // 脊柱和胸廓
  'sub-01-40': ['atlas-020'],                              // 椎骨间的连结
  'sub-01-41': ['atlas-021'],                              // 脊柱的整体观与功能
  'sub-01-45': ['atlas-022'],                              // 胸廓的组成与形态
  // 上肢关节
  'sub-01-48': ['atlas-023'],                              // 肩关节的结构与运动
  'sub-01-49': ['atlas-024'],                              // 肘关节的结构与运动
  // 下肢关节
  'sub-01-55': ['atlas-025', 'atlas-027'],                 // 髋关节 + 骨盆
  'sub-01-56': ['atlas-026'],                              // 膝关节的结构与运动
  // 肌的概述
  'sub-02-01': ['atlas-028'],                              // 骨骼肌的构造与分类
  'sub-02-02': ['atlas-029'],                              // 骨骼肌的辅助结构
  // 头肌
  'sub-02-05': ['atlas-030'],                              // 面肌
  'sub-02-06': ['atlas-030'],                              // 咀嚼肌
  // 颈肌
  'sub-02-08': ['atlas-030'],                              // 颈浅肌群（头肌图含胸锁乳突肌）
  // 躯干肌
  'sub-02-11': ['atlas-031'],                              // 背浅肌群
  'sub-02-14': ['atlas-031'],                              // 胸大肌
  'sub-02-15': ['atlas-031'],                              // 胸小肌与前锯肌
  'sub-02-18': ['atlas-031'],                              // 膈
  // 上肢肌
  'sub-02-22': ['atlas-032'],                              // 肩带肌
  'sub-02-23': ['atlas-032'],                              // 臂肌前群
  'sub-02-24': ['atlas-032'],                              // 臂肌后群
  // 下肢肌
  'sub-02-28': ['atlas-033'],                              // 臀大肌
  'sub-02-30': ['atlas-033'],                              // 股四头肌
  'sub-02-32': ['atlas-033'],                              // 腘绳肌
  'sub-02-35': ['atlas-033'],                              // 小腿三头肌
}

/** atlasId → 第一个可见小节 ID（用于引用跳转） */
export function legacyAtlasSubId(atlasId) {
  for (const [subId, ids] of Object.entries(LEGACY_ATLAS_SUBSECTION_MAP)) {
    if (ids.includes(atlasId)) return subId
  }
  return null
}

/** atlasId → 全部可见小节 ID（用于校验/多知识点引用） */
export function legacyAtlasSubIds(atlasId) {
  return Object.entries(LEGACY_ATLAS_SUBSECTION_MAP)
    .filter(([, ids]) => ids.includes(atlasId))
    .map(([subId]) => subId)
}
