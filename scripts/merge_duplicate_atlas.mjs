/**
 * 合并 6 张“同一图片、标题不符”的重复图谱卡：
 * 保留与图片内容一致的卡，移除错误重复卡，并把小节引用改为保留卡。
 *
 * 依据人工核对图片：
 * - resp-atlas-009（侧面观）实际是前面观/后面观 → 合并到 resp-atlas-008
 * - urog-atlas-004（体表投影）实际是肾的位置图 → 合并到 urog-atlas-003
 * - urog-atlas-018（膀胱后面观）实际是前列腺矢状切面 → 合并到 urog-atlas-019
 * - nerv-atlas-014（胸部水平切面）实际是颈膨大切面 → 合并到 nerv-atlas-013
 * - nerv-atlas-026（小脑下面）实际是小脑正中矢状切面 → 合并到 nerv-atlas-027
 * - nerv-atlas-042（Brodmann 内侧面）实际是外侧面 → 合并到 nerv-atlas-041
 *
 * 舌的两张图（矢状切面/舌外肌）都能由同一图表达，保留。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CONTENT = path.join(ROOT, 'content')
const MANIFEST = JSON.parse(fs.readFileSync(path.join(CONTENT, 'manifest.json'), 'utf-8'))

const MERGE = {
  'resp-atlas-009': 'resp-atlas-008',
  'urog-atlas-004': 'urog-atlas-003',
  'urog-atlas-018': 'urog-atlas-019',
  'nerv-atlas-014': 'nerv-atlas-013',
  'nerv-atlas-026': 'nerv-atlas-027',
  'nerv-atlas-042': 'nerv-atlas-041',
}

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf-8')) }
function writeJson(p, data) { fs.writeFileSync(p, JSON.stringify(data, null, 2) + '\n', 'utf-8') }

let replaced = 0
let removedCards = 0

for (const dirName of MANIFEST.chapters) {
  const unitsPath = path.join(CONTENT, dirName, 'units.json')
  const atlasPath = path.join(CONTENT, dirName, 'atlas', 'atlas_cards.json')
  let changed = false

  if (fs.existsSync(unitsPath)) {
    const unitsData = readJson(unitsPath)
    for (const unit of unitsData.units || []) {
      for (const sub of unit.subsections || []) {
        if (!Array.isArray(sub.atlas)) continue
        const next = []
        for (const id of sub.atlas) {
          const mapped = MERGE[id] || id
          if (mapped !== id) { replaced++; changed = true }
          if (!next.includes(mapped)) next.push(mapped)
        }
        sub.atlas = next
      }
    }
    if (changed) writeJson(unitsPath, unitsData)
  }

  if (fs.existsSync(atlasPath)) {
    const cards = readJson(atlasPath)
    if (Array.isArray(cards)) {
      const filtered = cards.filter(c => !MERGE[c.id])
      removedCards += cards.length - filtered.length
      if (filtered.length !== cards.length) writeJson(atlasPath, filtered)
    }
  }
}

console.log(`✅ 已替换 ${replaced} 处小节引用，移除 ${removedCards} 张错误重复图谱卡`)
