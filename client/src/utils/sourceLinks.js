/**
 * 把知识库来源（source）解析成学习页链接。
 *
 * 优先级：
 * 1. 新系统 / 旧题：source.subId 直接对应可见小节
 * 2. 旧图谱：atlasId 通过共享映射找可见小节
 * 3. 旧闪卡 / 旧题：按 subsection 名找第一个可见小节
 *
 * 找不到时返回 null，前端显示为不可点击的引用标签，绝不生成坏链接。
 */
import { legacyAtlasSubId } from './atlasSubsectionMap.js'

export function resolveSourceLink(source, chapters) {
  if (!source || !source.unitId || !chapters) return null
  const chapter = chapters[source.unitId]
  if (!chapter || !Array.isArray(chapter.subsections)) return null

  if (source.subId && chapter.subsections.some(s => s.id === source.subId)) {
    return `/study/${source.unitId}/${source.subId}`
  }

  if (source.atlasId) {
    const subId = legacyAtlasSubId(source.atlasId)
    if (subId && chapter.subsections.some(s => s.id === subId)) {
      return `/study/${source.unitId}/${subId}`
    }
  }

  if (source.subsection) {
    const sub = chapter.subsections.find(s => s.subsection === source.subsection)
    if (sub) return `/study/${source.unitId}/${sub.id}`
  }

  return null
}
