import { Router } from 'express'
import fs from 'fs'
import path from 'path'
import { buildRegistry, legacyDir, readJsonSafe } from '../services/contentRegistry.js'

const router = Router()

// GET /api/content/units — 新系统学习单元（供客户端动态合并；内置运动系统不在此列表）
router.get('/units', (req, res) => {
  try {
    const reg = buildRegistry()
    res.json(reg.units.map((u) => ({
      unitId: u.unitId,
      title: u.title,
      subtitle: u.subtitle,
      icon: u.icon,
      subsections: u.subsections.map((s) => ({
        id: s.id, title: s.title, subsection: s.subsection, atlas: s.atlas,
      })),
    })))
  } catch (err) {
    console.error('Units get error:', err)
    res.json([])
  }
})

// GET /api/content/atlas-images/:filename — 静态提供图谱图片（内置 + 所有新章节目录中查找）
router.get('/atlas-images/:filename', (req, res) => {
  try {
    const { filename } = req.params
    // 只允许 atlas 目录下的纯文件名，拒绝 ../、..\、绝对路径等路径穿越
    const safeName = path.basename(String(filename || '').replace(/\\/g, '/'))
    if (!safeName || safeName !== filename || safeName.startsWith('.')) {
      return res.status(400).send('Invalid filename')
    }

    const dirs = []
    const lg = legacyDir()
    if (lg) dirs.push(lg)
    buildRegistry().units.forEach((u) => { if (!dirs.includes(u.chapterDir)) dirs.push(u.chapterDir) })
    for (const d of dirs) {
      const atlasDir = path.join(d, 'atlas')
      const imgPath = path.join(atlasDir, safeName)
      const rel = path.relative(atlasDir, imgPath)
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue
      if (fs.existsSync(imgPath)) return res.sendFile(imgPath)
    }
    res.status(404).send('Not found')
  } catch (err) {
    res.status(500).send('Error')
  }
})

// GET /api/content/:unitId/flashcards — 获取闪卡数据
router.get('/:unitId/flashcards', (req, res) => {
  try {
    const { unitId } = req.params
    const unit = buildRegistry().byUnit[unitId]

    // 新系统：按 unit.sections 过滤
    if (unit) {
      const data = readJsonSafe(path.join(unit.chapterDir, 'flashcards', 'flashcards.json'), [])
      const list = Array.isArray(data) ? data.filter((c) => unit.sections.includes(c.section)) : []
      return res.json(list)
    }

    // 内置运动系统：旧逻辑保持不变
    const dir = legacyDir()
    if (!dir) return res.json([])
    let data = readJsonSafe(path.join(dir, 'flashcards', 'flashcards.json'), [])
    if (!Array.isArray(data)) data = []
    if (unitId === 'bone') data = data.filter((c) => c.section === '骨学' || c.section === '关节学')
    else if (unitId === 'muscle') data = data.filter((c) => c.section === '肌学')
    return res.json(data)
  } catch (err) {
    console.error('Flashcards get error:', err)
    res.status(500).json({ message: '获取闪卡失败' })
  }
})

// GET /api/content/:unitId/atlas — 获取图谱数据
router.get('/:unitId/atlas', (req, res) => {
  try {
    const { unitId } = req.params
    const unit = buildRegistry().byUnit[unitId]

    let dir, sections
    if (unit) {
      dir = unit.chapterDir
      sections = unit.sections
    } else {
      dir = legacyDir()
      sections = unitId === 'bone' ? ['骨学', '关节学'] : unitId === 'muscle' ? ['肌学'] : null
    }
    if (!dir) return res.json([])

    let data = readJsonSafe(path.join(dir, 'atlas', 'atlas_cards.json'), [])
    if (!Array.isArray(data)) data = []
    if (sections) data = data.filter((c) => sections.includes(c.section))

    data = data.map((card) => ({
      ...card,
      imageUrls: (card.images || []).map((img) => `/api/content/atlas-images/${encodeURIComponent(img)}`),
    }))
    return res.json(data)
  } catch (err) {
    console.error('Atlas get error:', err)
    res.status(500).json({ message: '获取图谱失败' })
  }
})

export default router
