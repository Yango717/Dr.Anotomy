/**
 * 图谱卡 ↔ 知识点 对应关系校验
 *
 * - 新系统：以 units.json 的 subsections[].atlas 为权威
 * - 运动系统：以 client/src/utils/atlasSubsectionMap.js 为权威
 *
 * 硬错误（退出码 1）：引用了不存在的图谱卡 / 不存在的小节
 * 警告（退出码仍为 0）：图谱卡没有被任何小节引用（不会进入知识库索引）
 *
 * 运行：node scripts/validate-atlas-mapping.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LEGACY_ATLAS_SUBSECTION_MAP, legacyAtlasSubIds } from '../client/src/utils/atlasSubsectionMap.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CONTENT = path.join(ROOT, 'content')

const errors = []
const warnings = []

function readJson(p, fallback) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf-8'))
  } catch {
    return fallback
  }
}

function validateNewSystem(dirName) {
  const dir = path.join(CONTENT, dirName)
  const unitsFile = path.join(dir, 'units.json')
  if (!fs.existsSync(unitsFile)) return
  const units = readJson(unitsFile, { units: [] }).units || []
  const cards = readJson(path.join(dir, 'atlas', 'atlas_cards.json'), [])
  if (!Array.isArray(cards)) return

  const cardIds = new Set(cards.map(c => c.id).filter(Boolean))
  const refs = new Map()

  for (const unit of units) {
    for (const sub of unit.subsections || []) {
      for (const atlasId of sub.atlas || []) {
        if (!cardIds.has(atlasId)) {
          errors.push(`${dirName}: 小节 ${sub.id} 引用了不存在的图谱卡 ${atlasId}`)
          continue
        }
        if (!refs.has(atlasId)) refs.set(atlasId, [])
        refs.get(atlasId).push(`${unit.unitId}/${sub.id}`)
      }
    }
  }

  for (const card of cards) {
    const list = refs.get(card.id) || []
    if (list.length === 0) {
      warnings.push(`${dirName}: 图谱卡 ${card.id}（${card.title || ''}）未被任何小节引用，不进入检索`)
    } else if (list.length > 1) {
      warnings.push(`${dirName}: 图谱卡 ${card.id} 被 ${list.length} 个小节引用（${list.join(', ')}），引用时取第一个`)
    }
  }
}

function validateLegacy() {
  const dirName = fs.readdirSync(CONTENT).find(d => d.includes('运动系统'))
  if (!dirName) {
    errors.push('未找到运动系统章节目录')
    return
  }
  const dir = path.join(CONTENT, dirName)
  const meta = readJson(path.join(dir, 'meta.json'), null)
  const cards = readJson(path.join(dir, 'atlas', 'atlas_cards.json'), [])
  if (!Array.isArray(cards)) return

  const metaSubIds = new Set()
  for (const section of meta?.sections || []) {
    for (const sub of section.subsections || []) metaSubIds.add(sub.id)
  }
  const cardIds = new Set(cards.map(c => c.id).filter(Boolean))

  for (const card of cards) {
    const subIds = legacyAtlasSubIds(card.id)
    if (subIds.length === 0) {
      warnings.push(`${dirName}: 图谱卡 ${card.id}（${card.title || ''}）没有映射到可见小节，不进入检索`)
    }
    for (const subId of subIds) {
      if (!metaSubIds.has(subId)) {
        errors.push(`${dirName}: 图谱卡 ${card.id} 映射到不存在的小节 ${subId}`)
      }
    }
  }

  for (const [subId, ids] of Object.entries(LEGACY_ATLAS_SUBSECTION_MAP)) {
    if (!metaSubIds.has(subId)) {
      errors.push(`${dirName}: 映射表引用了不存在的小节 ${subId}`)
    }
    for (const atlasId of ids) {
      if (!cardIds.has(atlasId)) {
        errors.push(`${dirName}: 映射表引用不存在的图谱卡 ${atlasId}（小节 ${subId}）`)
      }
    }
  }
}

const manifest = readJson(path.join(CONTENT, 'manifest.json'), { chapters: [] })
for (const dirName of manifest.chapters || []) validateNewSystem(dirName)
validateLegacy()

for (const w of warnings) console.warn(`WARN  ${w}`)
for (const e of errors) console.error(`ERROR ${e}`)

if (errors.length > 0) {
  console.error(`\n❌ 图谱映射校验失败：${errors.length} 个错误，${warnings.length} 个警告`)
  process.exit(1)
}

console.log(`✅ 图谱映射校验通过：0 个硬错误，${warnings.length} 个警告（未归属卡不会进入检索）`)
