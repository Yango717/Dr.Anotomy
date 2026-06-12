/**
 * 内容 registry — 解析 content/manifest.json + 各新系统章节的 units.json
 * 供 content.js / quiz.js 共用。运动系统(chapter-01)为内置，走 legacyDir()，不在 registry 内。
 *
 * 设计：每次调用都读盘（文件小），这样填数据/加章节后浏览器刷新即可生效，无需重启。
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CONTENT_DIR = path.join(__dirname, '../../content')

export function readJsonSafe(p, fallback) {
  try {
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf-8'))
  } catch (e) {
    console.warn('[content] JSON 读取/解析失败:', p, '-', e.message)
  }
  return fallback
}

/** 内置「运动系统」目录（绝对路径），找不到返回 null */
export function legacyDir() {
  try {
    if (!fs.existsSync(CONTENT_DIR)) return null
    const dirs = fs.readdirSync(CONTENT_DIR)
    const match = dirs.find(d => d.includes('运动系统'))
    return match ? path.join(CONTENT_DIR, match) : null
  } catch {
    return null
  }
}

/**
 * 构建新系统 registry。
 * @returns {{ byUnit: Object, units: Array }} byUnit[unitId] = { unitId, chapterDir, sections, subsections, title, subtitle, icon }
 */
export function buildRegistry() {
  const reg = { byUnit: {}, units: [] }
  const manifestPath = path.join(CONTENT_DIR, 'manifest.json')
  const manifest = readJsonSafe(manifestPath, null)
  if (!manifest || !Array.isArray(manifest.chapters)) return reg

  manifest.chapters.forEach((dirName) => {
    if (!dirName || typeof dirName !== 'string') return
    const chapterDir = path.join(CONTENT_DIR, dirName)
    const unitsPath = path.join(chapterDir, 'units.json')
    if (!fs.existsSync(unitsPath)) {
      console.warn('[content] 章节缺 units.json，跳过:', dirName)
      return
    }
    const parsed = readJsonSafe(unitsPath, null)
    const units = parsed && Array.isArray(parsed.units) ? parsed.units : []
    units.forEach((u) => {
      if (!u || !u.unitId) return
      if (reg.byUnit[u.unitId]) {
        console.warn('[content] unitId 重复，已跳过:', u.unitId)
        return
      }
      const subsections = Array.isArray(u.subsections)
        ? u.subsections
            .filter((s) => s && s.id && s.title)
            .map((s) => ({
              id: s.id,
              title: s.title,
              subsection: s.subsection || '',
              atlas: Array.isArray(s.atlas) ? s.atlas : [],
            }))
        : []
      const entry = {
        unitId: u.unitId,
        chapterDir,
        sections: Array.isArray(u.sections) ? u.sections : [],
        subsections,
        title: u.title || u.unitId,
        subtitle: u.subtitle || '',
        icon: u.icon || '',
      }
      reg.byUnit[u.unitId] = entry
      reg.units.push(entry)
    })
  })
  return reg
}
