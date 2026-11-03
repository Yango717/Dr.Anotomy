/**
 * 火山引擎 语音合成服务（TTS 2.0 大模型 + V1 WebSocket 协议）
 *
 * 接入方式：wss://openspeech.bytedance.com/api/v1/tts/ws_binary
 * 协议：二进制帧（4字节header + 4字节payload长度 + gzip压缩的JSON）
 * 认证：HTTP header Authorization: Bearer;${token}
 * Cluster: volcano_tts（TTS 2.0 大模型音色）
 *
 * TTS 2.0 音色以 ICL_ 开头，cluster 固定为 volcano_tts
 * 旧音色（如 zh_female_xxx_jupiter_bigtts）不适用于 TTS 2.0
 */

import WebSocket from 'ws'
import { randomUUID } from 'crypto'
import { gzipSync, gunzipSync } from 'zlib'

const WS_URL = 'wss://openspeech.bytedance.com/api/v1/tts/ws_binary'
const APPID = process.env.VOLCANO_TTS_APPID || ''
const TOKEN = process.env.VOLCANO_TTS_TOKEN || ''

// 二进制协议 header: version=1, headerSize=1, msgType=1(Full client request),
// flags=0, serialization=1(JSON), compression=1(gzip), reserved=0x00
const BINARY_HEADER = Buffer.from([0x11, 0x10, 0x11, 0x00])

/**
 * 调用火山引擎 TTS（WebSocket query 模式）
 * @param {string} text - 要合成的文本
 * @param {Object} options - 可选参数 { speaker, speed, volume }
 * @returns {Promise<string>} base64 编码的音频（mp3/wav/pcm）
 */
export async function synthesize(text, options = {}) {
  if (!TOKEN) {
    throw new Error('火山引擎 TTS 未配置，请设置 VOLCANO_TTS_TOKEN')
  }

  // 默认音色：小何（台湾甜美女生，可传 speaker 覆盖）
  const voiceType = options.speaker || 'zh_female_xiaohe_uranus_bigtts'
  const speed = options.speed ?? 1.0
  const volume = options.volume ?? 1.0
  const encoding = options.encoding || 'mp3'

  // cluster 选择：
  //  - S_ 开头    → 大模型音色 → volcano_icl
  //  - 其他（TTS2.0 ICL_ 音色 + 旧版 bigtts 音色如 zh_female_vv_uranus_bigtts）→ volcano_tts
  //    （实测 volcano_tts 对 zh_female_vv_uranus_bigtts 可用，volcano_mega 不可用）
  const cluster = options.cluster || (
    voiceType.startsWith('S_') ? 'volcano_icl' : 'volcano_tts'
  )

  // 构建 JSON 请求体
  const requestJson = {
    app: {
      appid: APPID,
      token: TOKEN,
      cluster,
    },
    user: { uid: 'yan-xuejie' },
    audio: {
      voice_type: voiceType,
      encoding,
      speed_ratio: speed,
      volume_ratio: volume,
    },
    request: {
      reqid: randomUUID(),
      text: text.slice(0, 1024),
      text_type: 'plain',
      operation: 'submit',
    },
  }

  // gzip 压缩 JSON
  const jsonStr = JSON.stringify(requestJson)
  const payload = gzipSync(Buffer.from(jsonStr, 'utf-8'))

  // 组装二进制帧: header(4) + payload_size(4) + payload
  const frame = Buffer.alloc(4 + 4 + payload.length)
  BINARY_HEADER.copy(frame, 0)
  frame.writeUInt32BE(payload.length, 4)
  payload.copy(frame, 8)

  return new Promise((resolve, reject) => {
    const audioChunks = []
    let resolved = false

    const ws = new WebSocket(WS_URL, {
      headers: { Authorization: `Bearer; ${TOKEN}` },
    })

    ws.on('open', () => {
      ws.send(frame)
    })

    ws.on('message', (data) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data)
      const result = parseResponse(buf)

      if (result.error) {
        if (!resolved) { resolved = true; ws.close(); reject(new Error(result.error)) }
        return
      }

      if (result.audio) {
        audioChunks.push(result.audio)
      }

      if (result.done) {
        if (!resolved) {
          resolved = true
          ws.close()
          const fullAudio = Buffer.concat(audioChunks)
          resolve(fullAudio.toString('base64'))
        }
      }
    })

    ws.on('error', (err) => {
      if (!resolved) { resolved = true; reject(new Error(`WebSocket 连接失败: ${err.message}`)) }
    })

    ws.on('close', (code) => {
      if (!resolved) {
        if (audioChunks.length > 0) {
          const fullAudio = Buffer.concat(audioChunks)
          resolve(fullAudio.toString('base64'))
        } else {
          reject(new Error(`WebSocket 关闭: code=${code}`))
        }
      }
    })

    // 超时保护（15秒）
    setTimeout(() => {
      if (!resolved) {
        resolved = true
        if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) {
          ws.close()
        }
        if (audioChunks.length > 0) {
          const fullAudio = Buffer.concat(audioChunks)
          resolve(fullAudio.toString('base64'))
        } else {
          reject(new Error('TTS 合成超时'))
        }
      }
    }, 15000)
  })
}

/**
 * 解析火山引擎二进制响应
 * 返回 { audio?: Buffer, done?: boolean, error?: string }
 */
function parseResponse(buf) {
  if (buf.length < 4) {
    return { error: '响应过短' }
  }

  const headerSize = (buf[0] & 0x0f) * 4
  const messageType = buf[1] >> 4
  const messageFlags = buf[1] & 0x0f
  const compression = buf[2] & 0x0f

  // 0xb = audio-only server response
  if (messageType === 0x0b) {
    if (messageFlags === 0) {
      // ACK, no audio data
      return { done: false }
    }

    // 有音频数据
    const payload = buf.slice(headerSize)
    if (payload.length < 8) return { done: false }

    const sequenceNumber = payload.readInt32BE(0)
    const payloadSize = payload.readUInt32BE(4)
    const audioData = payload.slice(8, 8 + payloadSize)

    const done = sequenceNumber < 0
    return { audio: audioData, done }
  }

  // 0xf = error message
  if (messageType === 0x0f) {
    const payload = buf.slice(headerSize)
    if (payload.length < 8) return { error: '未知错误' }

    const code = payload.readUInt32BE(0)
    const msgSize = payload.readUInt32BE(4)
    let errorMsg = payload.slice(8, 8 + msgSize)

    if (compression === 1) {
      try {
        errorMsg = gunzipSync(errorMsg)
      } catch (e) {
        // 解压失败，用原始数据
      }
    }

    const msgStr = errorMsg.toString('utf-8')
    console.error(`Volcano TTS WebSocket error (${code}): ${msgStr}`)
    return { error: `TTS错误(${code}): ${msgStr}`, done: true }
  }

  // 0x9 = frontend server response (TTS 2.0 返回时间戳等信息)
  if (messageType === 0x09) {
    return { done: false }
  }

  // 0xc = frontend server response
  if (messageType === 0x0c) {
    return { done: false }
  }

  return { done: false }
}
