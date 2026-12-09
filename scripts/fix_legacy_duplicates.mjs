/**
 * 修正运动系统题库中重复/错配的题：
 * - YD-DX-029：选项 C 混入 D，补全 C/D
 * - YD-DX-030 / 029：同题干不同答案，改成不同题干
 * - YD-DX-050 / 125：同题干单选/多选，区分题干
 * - YD-DX-132 / 139：同题干多选，区分题干并补解析
 * - YD-MJ-004：题干“骨性口腔”与答案“骺软骨”错配，改成骺软骨题
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const poolPath = path.join(ROOT, 'content', 'chapter-01-运动系统', 'quiz', 'practice-pool.json')
const data = JSON.parse(fs.readFileSync(poolPath, 'utf-8'))
const byId = Object.fromEntries(data.questions.map(q => [q.id, q]))

// YD-DX-029：修复被合并的选项 C/D
const q29 = byId['YD-DX-029']
if (q29) {
  q29.stem = '关于椎骨一般形态的叙述，正确的是'
  q29.options = [
    { key: 'A', text: '分颈、胸、腰、骶、尾椎，5块腰椎融合成一块腰骨' },
    { key: 'B', text: '椎骨由前面的椎体、后部的椎弓组成，两者围成椎孔' },
    { key: 'C', text: '相邻椎骨的椎弓板之间围成椎间孔' },
    { key: 'D', text: '椎间孔上下贯连形成椎管' },
    { key: 'E', text: '从椎弓上发出棘突、横突、上关节突、下关节突各1对' },
  ]
}

// 同题干拆分
if (byId['YD-DX-030']) byId['YD-DX-030'].stem = '关于各段椎骨特征的叙述，正确的是'
if (byId['YD-DX-125']) byId['YD-DX-125'].stem = '关于桡腕关节的叙述，正确的有'
if (byId['YD-DX-132']) byId['YD-DX-132'].stem = '膝关节的组成和基本特点包括'
if (byId['YD-DX-139']) byId['YD-DX-139'].stem = '关于膝关节韧带和运动特点，正确的有'

// 补全未覆盖到的多选解析
if (byId['YD-DX-125']) {
  byId['YD-DX-125'].explanation = 'A 对：桡腕关节即腕关节；B 错：属椭圆关节；C 错：关节头由手舟骨、月骨、三角骨（3块）构成；D 对：尺骨不直接参与关节窝，由关节盘隔开；E 对：关节窝由桡骨腕关节面和关节盘构成。'
}
if (byId['YD-DX-132']) {
  byId['YD-DX-132'].explanation = 'A 对：由股骨、胫骨、髌骨构成；B 对：属滑车关节（屈戌关节）；C 对：关节囊广阔松弛；D 错：有囊外韧带（髌韧带、腓侧副韧带、胫侧副韧带等）；E 对：半月板不完全分隔关节腔。'
}
if (byId['YD-DX-139']) {
  byId['YD-DX-139'].explanation = 'A 错：腓侧副韧带与关节囊不紧密结合；B 对：髌韧带止于胫骨粗隆；C 对：屈膝时小腿可旋内、旋外；D 对：胫侧副韧带与内侧半月板紧密结合；E 对：关节囊周围有韧带加强。'
}

// 题干与答案错配：改成与“骺软骨”答案一致的问题
if (byId['YD-MJ-004']) {
  byId['YD-MJ-004'].stem = '骺软骨的作用是什么？'
}

fs.writeFileSync(poolPath, JSON.stringify(data, null, 2) + '\n', 'utf-8')
console.log('✅ 已修正重复/错配题')
