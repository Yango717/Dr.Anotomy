import { Router } from 'express'
import { synthesize } from '../services/ttsService.js'

const router = Router()

// POST /api/tts/synthesize — 文本转语音
router.post('/synthesize', async (req, res) => {
  try {
    const { text, speaker, speed, volume } = req.body
    if (!text || typeof text !== 'string') {
      return res.status(400).json({ message: 'text 参数必填' })
    }

    // 截断至 500 字，避免 TTS API 上限
    const truncated = text.slice(0, 500)
    const audioBase64 = await synthesize(truncated, { speaker, speed, volume })
    res.json({ audio: audioBase64 })
  } catch (err) {
    console.error('TTS synthesize error:', err)
    res.status(500).json({ message: '语音合成失败' })
  }
})

export default router
