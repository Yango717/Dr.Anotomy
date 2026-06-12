import { Router } from 'express'
import { recognize } from '../services/sttService.js'

const router = Router()

/**
 * POST /api/stt/recognize — 语音识别
 *
 * 接收 base64 编码的音频数据（支持 PCM/WAV/WebM/OGG），
 * 转换为 PCM 16kHz 16bit mono 后调用火山引擎 ASR，返回识别文本。
 *
 * Body: { audio: string (base64), format?: string }
 * Response: { text: string, duration?: number }
 */
router.post('/recognize', async (req, res) => {
  try {
    const { audio, format } = req.body

    if (!audio || typeof audio !== 'string') {
      return res.status(400).json({ message: 'audio 参数必填（base64 编码）' })
    }

    // 解码 base64
    let audioBuffer
    try {
      // 去掉 data:audio/xxx;base64, 前缀
      const base64Data = audio.includes(',') ? audio.split(',')[1] : audio
      audioBuffer = Buffer.from(base64Data, 'base64')
    } catch {
      return res.status(400).json({ message: 'audio base64 解码失败' })
    }

    if (audioBuffer.length === 0) {
      return res.status(400).json({ message: '音频数据为空' })
    }

    // 如果是 WAV 格式，跳过 WAV header（44字节标准头）
    // 检测 RIFF 标记
    let pcmBuffer = audioBuffer
    if (audioBuffer.length > 44 &&
        audioBuffer[0] === 0x52 && audioBuffer[1] === 0x49 &&
        audioBuffer[2] === 0x46 && audioBuffer[3] === 0x46) {
      // 是 WAV 文件，提取 PCM data chunk
      pcmBuffer = extractPcmFromWav(audioBuffer)
    }

    // 调用 ASR
    const result = await recognize(pcmBuffer, { enablePunc: true })

    if (result.error) {
      return res.status(500).json({ message: result.error, text: '' })
    }

    res.json({ text: result.text, duration: result.duration })
  } catch (err) {
    console.error('STT recognize error:', err)
    res.status(500).json({ message: '语音识别失败', text: '' })
  }
})

/**
 * 从 WAV buffer 中提取 PCM 数据
 * 支持标准 WAV 和带额外 chunk 的 WAV
 */
function extractPcmFromWav(wavBuffer) {
  // 寻找 'data' chunk
  let offset = 12 // 跳过 RIFF header (12 bytes)
  while (offset < wavBuffer.length - 8) {
    const chunkId = wavBuffer.toString('ascii', offset, offset + 4)
    const chunkSize = wavBuffer.readUInt32LE(offset + 4)

    if (chunkId === 'data') {
      return wavBuffer.slice(offset + 8, offset + 8 + chunkSize)
    }

    offset += 8 + chunkSize
  }

  // fallback: 跳过标准 44 字节 header
  return wavBuffer.slice(44)
}

export default router
