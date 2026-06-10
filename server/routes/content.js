import { Router } from 'express'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CONTENT_DIR = path.join(__dirname, '../../content')

const router = Router()

// GET /api/content/:unitId/flashcards — 获取闪卡数据
router.get('/:unitId/flashcards', (req, res) => {
  try {
    const { unitId } = req.params
    const chapterDir = findChapterDir()

    if (!chapterDir) {
      return res.json([])
    }

    const flashcardPath = path.join(chapterDir, 'flashcards', 'flashcards.json')
    if (fs.existsSync(flashcardPath)) {
      let data = JSON.parse(fs.readFileSync(flashcardPath, 'utf-8'))
      // 按 section 过滤
      if (unitId === 'bone') {
        data = data.filter(c => c.section === '骨学' || c.section === '关节学')
      } else if (unitId === 'muscle') {
        data = data.filter(c => c.section === '肌学')
      }
      return res.json(data)
    }

    res.json([])
  } catch (err) {
    console.error('Flashcards get error:', err)
    res.status(500).json({ message: '获取闪卡失败' })
  }
})

// GET /api/content/:unitId/atlas — 获取图谱数据
router.get('/:unitId/atlas', (req, res) => {
  try {
    const { unitId } = req.params
    const chapterDir = findChapterDir()

    if (!chapterDir) {
      return res.json([])
    }

    const atlasPath = path.join(chapterDir, 'atlas', 'atlas_cards.json')
    if (fs.existsSync(atlasPath)) {
      let data = JSON.parse(fs.readFileSync(atlasPath, 'utf-8'))
      // 按 section 过滤，添加图片 URL
      if (unitId === 'bone') {
        data = data.filter(c => c.section === '骨学' || c.section === '关节学')
      } else if (unitId === 'muscle') {
        data = data.filter(c => c.section === '肌学')
      }
      // 为每张图谱卡片注入图片 URL
      data = data.map(card => ({
        ...card,
        imageUrls: (card.images || []).map(img => `/api/content/atlas-images/${img}`),
      }))
      return res.json(data)
    }

    res.json([])
  } catch (err) {
    console.error('Atlas get error:', err)
    res.status(500).json({ message: '获取图谱失败' })
  }
})

// GET /api/content/atlas-images/:filename — 静态提供图谱图片
router.get('/atlas-images/:filename', (req, res) => {
  try {
    const chapterDir = findChapterDir()
    if (!chapterDir) return res.status(404).send('Not found')

    const imgPath = path.join(chapterDir, 'atlas', req.params.filename)
    if (!fs.existsSync(imgPath)) return res.status(404).send('Not found')

    res.sendFile(imgPath)
  } catch (err) {
    res.status(500).send('Error')
  }
})

// — Helpers —
function findChapterDir() {
  if (!fs.existsSync(CONTENT_DIR)) return null
  const dirs = fs.readdirSync(CONTENT_DIR)
  const match = dirs.find(d => d.includes('运动系统'))
  return match ? path.join(CONTENT_DIR, match) : null
}

export default router
