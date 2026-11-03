/**
 * 火山引擎 大模型流式语音识别服务（WebSocket v3 协议 — Seed ASR）
 *
 * 接入方式：wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async
 * 协议：二进制帧（4字节header + 4字节payload长度 + JSON/PCM payload）
 * 认证：HTTP header（X-Api-App-Key, X-Api-Access-Key, X-Api-Resource-Id, X-Api-Connect-Id）
 *
 * 参考：火山引擎语音技术 > 大模型语音识别 > 流式语音识别
 */

import WebSocket from 'ws'
import { randomUUID } from 'crypto'

const WS_URL = 'wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async'
const APP_KEY = process.env.VOLCANO_ASR_APP_KEY || process.env.VOLCANO_TTS_APPID || ''
const ACCESS_KEY = process.env.VOLCANO_ASR_ACCESS_KEY || process.env.VOLCANO_TTS_TOKEN || ''
const RESOURCE_ID = process.env.VOLCANO_ASR_RESOURCE_ID || 'volc.seedasr.sauc.duration'

// ─── 二进制协议常量 ───
const PROTOCOL_VERSION = 0x01
const DEFAULT_HEADER_SIZE = 0x01 // 1 * 4 = 4 字节

// 消息类型
const MSG_FULL_CLIENT_REQUEST = 0x01
const MSG_AUDIO_ONLY_REQUEST = 0x02
const MSG_FULL_SERVER_RESPONSE = 0x09
const MSG_SERVER_ACK = 0x0b
const MSG_SERVER_ERROR = 0x0f

// 消息标志（注意：flags=1/2/3 时，header 与 payload_size 之间存在 4 字节 sequence 字段）
const FLAG_NO_SEQUENCE = 0x00   // 无序列号字段
const FLAG_POS_SEQUENCE = 0x01  // 正序列号（含 sequence 字段）
const FLAG_LAST_PACKET = 0x02   // 最后一包（含 sequence 字段）
const FLAG_NEG_SEQUENCE = 0x03  // 负序列号=流结束（含 sequence 字段）

// flags 含 sequence 字段的判断
function hasSeqField(msgFlags) {
  return (msgFlags & 0x03) !== FLAG_NO_SEQUENCE
}

// 序列化
const SERIAL_NONE = 0x00
const SERIAL_JSON = 0x01

// 压缩
const COMPRESS_NONE = 0x00

/**
 * 编码协议头（4字节）
 */
function encodeHeader(msgType, msgFlags, serialMethod = SERIAL_JSON, compression = COMPRESS_NONE) {
  return Buffer.from([
    (PROTOCOL_VERSION << 4) | DEFAULT_HEADER_SIZE, // byte 0: version + headerSize
    (msgType << 4) | msgFlags,                      // byte 1: msgType + msgFlags
    (serialMethod << 4) | compression,               // byte 2: serial + compress
    0x00,                                             // byte 3: reserved
  ])
}

/**
 * 解码协议头
 */
function decodeHeader(buf) {
  if (buf.length < 4) return null
  return {
    version: (buf[0] >> 4) & 0x0f,
    headerSize: buf[0] & 0x0f,
    msgType: (buf[1] >> 4) & 0x0f,
    msgFlags: buf[1] & 0x0f,
    serialMethod: (buf[2] >> 4) & 0x0f,
    compression: buf[2] & 0x0f,
  }
}

/**
 * 构建完整客户端请求帧（JSON payload）
 */
function buildFullClientRequest(payload) {
  const jsonStr = JSON.stringify(payload)
  const payloadBuf = Buffer.from(jsonStr, 'utf-8')
  const header = encodeHeader(MSG_FULL_CLIENT_REQUEST, FLAG_NO_SEQUENCE, SERIAL_JSON, COMPRESS_NONE)

  const frame = Buffer.alloc(4 + 4 + payloadBuf.length)
  header.copy(frame, 0)
  frame.writeUInt32BE(payloadBuf.length, 4)
  payloadBuf.copy(frame, 8)

  return frame
}

/**
 * 构建音频帧（PCM payload）
 */
function buildAudioFrame(audioData, isLast = false) {
  const header = encodeHeader(
    MSG_AUDIO_ONLY_REQUEST,
    isLast ? FLAG_LAST_PACKET : FLAG_NO_SEQUENCE,
    SERIAL_NONE,
    COMPRESS_NONE,
  )

  const frame = Buffer.alloc(4 + 4 + audioData.length)
  header.copy(frame, 0)
  frame.writeUInt32BE(audioData.length, 4)
  audioData.copy(frame, 8)

  return frame
}

/**
 * 解析服务端响应
 * @returns {{ header: object, response?: object }}
 */
function parseServerResponse(buf) {
  if (buf.length < 4) return { header: null }

  const header = decodeHeader(buf)
  if (!header) return { header: null }

  const headerBytes = header.headerSize * 4

  // 关键：flags=1/2/3 时，header 与 payload_size 之间有一个 4 字节的 sequence 字段。
  // 若不跳过，payload_size 会读错，真实识别文本被当成垃圾丢弃。
  const seqBytes = hasSeqField(header.msgFlags) ? 4 : 0

  // ACK 或无 payload
  if (buf.length < headerBytes + seqBytes + 4) {
    return { header }
  }

  const payloadSize = buf.readUInt32BE(headerBytes + seqBytes)
  if (payloadSize === 0) {
    return { header }
  }

  const payloadStart = headerBytes + seqBytes + 4
  const payloadEnd = payloadStart + payloadSize

  if (buf.length < payloadEnd) {
    return { header }
  }

  const payloadBuf = buf.slice(payloadStart, payloadEnd)

  // 完整响应或错误响应 → 解析 JSON
  if (header.msgType === MSG_FULL_SERVER_RESPONSE || header.msgType === MSG_SERVER_ERROR) {
    try {
      const response = JSON.parse(payloadBuf.toString('utf-8'))
      return { header, response }
    } catch {
      return { header }
    }
  }

  return { header }
}

/**
 * 从 ASR 响应中健壮地提取识别文本。
 * 兼容不同返回路径：result.text / result.body.result.text / utterances 数组。
 */
function extractText(response) {
  if (!response || typeof response !== 'object') return ''
  const r = response.result
  if (!r) return ''

  const fromUtterances = (obj) => {
    if (obj && Array.isArray(obj.utterances)) {
      return obj.utterances.map(u => u && u.text ? u.text : '').join('')
    }
    return ''
  }

  const candidates = [
    r.text,
    r.body?.result?.text,
    fromUtterances(r),
    fromUtterances(r.body?.result),
    r.body?.result?.utterances?.map(u => u.text || '').join(''),
  ]
  return candidates.find(c => typeof c === 'string' && c.trim().length > 0) || ''
}

/**
 * 语音识别：将 PCM 音频发送给火山引擎 ASR，返回识别文本
 *
 * @param {Buffer} pcmAudio - PCM 16bit 16kHz mono 音频数据
 * @param {Object} options - 可选参数 { language, enablePunc }
 * @returns {Promise<{ text: string, duration?: number }>}
 */
export async function recognize(pcmAudio, options = {}) {
  if (!ACCESS_KEY) {
    throw new Error('火山引擎 ASR 未配置，请设置 VOLCANO_ASR_ACCESS_KEY')
  }

  const connectId = randomUUID()

  // 构建 ASR 请求参数
  const asrRequest = {
    user: { uid: 'yan-xuejie' },
    audio: {
      format: 'pcm',
      rate: 16000,
      bits: 16,
      channel: 1,
    },
    request: {
      model_name: 'bigmodel',
      enable_itn: true,
      enable_punc: options.enablePunc ?? true,
      result_type: 'full',
    },
  }

  return new Promise((resolve, reject) => {
    let fullText = ''
    let audioDuration = null
    let resolved = false

    const finish = (result) => {
      if (resolved) return
      resolved = true
      resolve(result)
    }

    // 构建 WebSocket 连接请求（带认证 header）
    const wsUrl = new URL(WS_URL)
    const request = {
      hostname: wsUrl.hostname,
      port: wsUrl.port || 443,
      path: wsUrl.pathname,
      headers: {
        'Host': wsUrl.hostname,
        'Connection': 'Upgrade',
        'Upgrade': 'websocket',
        'Sec-WebSocket-Version': '13',
        'X-Api-App-Key': APP_KEY,
        'X-Api-Access-Key': ACCESS_KEY,
        'X-Api-Resource-Id': RESOURCE_ID,
        'X-Api-Connect-Id': connectId,
      },
    }

    const ws = new WebSocket(WS_URL, { headers: request.headers })

    ws.on('open', () => {
      // 1. 发送初始化帧
      const initFrame = buildFullClientRequest(asrRequest)
      ws.send(initFrame)

      // 2. 分片发送音频数据（每片 3200 字节 = 100ms 的 16kHz 16bit mono PCM）
      const CHUNK_SIZE = 3200
      let offset = 0

      while (offset < pcmAudio.length) {
        const end = Math.min(offset + CHUNK_SIZE, pcmAudio.length)
        const chunk = pcmAudio.slice(offset, end)
        const isLast = end >= pcmAudio.length
        const frame = buildAudioFrame(chunk, isLast)
        ws.send(frame)
        offset = end
      }

      // 如果音频为空，直接发送结束帧
      if (pcmAudio.length === 0) {
        const lastFrame = buildAudioFrame(Buffer.alloc(0), true)
        ws.send(lastFrame)
      }
    })

    ws.on('message', (data) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data)
      const { header, response } = parseServerResponse(buf)

      if (!header) return

      // 服务端错误
      if (header.msgType === MSG_SERVER_ERROR && response) {
        ws.close()
        finish({
          text: '',
          error: response.message || `ASR错误(code=${response.code || 'unknown'})`,
        })
        return
      }

      // ACK，忽略
      if (header.msgType === MSG_SERVER_ACK) {
        return
      }

      // 识别结果
      if (header.msgType === MSG_FULL_SERVER_RESPONSE && response) {
        // 错误码检查
        if (response.code && response.code !== 1000) {
          ws.close()
          finish({
            text: '',
            error: response.message || `ASR错误(code=${response.code})`,
          })
          return
        }

        // 提取文本
        const t = extractText(response)
        if (t) {
          fullText = t
        }

        // 提取时长
        if (response.audio_info?.duration) {
          audioDuration = response.audio_info.duration
        }

        // 最后一包 → 完成（LastPacket=0x02 或 NegativeSequence=0x03）
        const isLast = header.msgFlags === FLAG_LAST_PACKET ||
          header.msgFlags === FLAG_NEG_SEQUENCE

        if (isLast) {
          ws.close()
          finish({ text: fullText, duration: audioDuration })
        }
      }
    })

    ws.on('error', (err) => {
      if (!resolved) {
        resolved = true
        reject(new Error(`ASR WebSocket 连接失败: ${err.message}`))
      }
    })

    ws.on('close', (code) => {
      // 如果还没 resolve，说明收到了所有数据但没有 last package 标记
      if (!resolved) {
        finish({ text: fullText, duration: audioDuration })
      }
    })

    // 超时保护（20秒）
    setTimeout(() => {
      if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) {
        ws.close()
      }
      if (!resolved) {
        resolved = true
        finish({ text: fullText, duration: audioDuration, timeout: true })
      }
    }, 20000)
  })
}

/**
 * 流式语音识别：返回 WebSocket 连接，可以持续发送音频并接收部分识别结果
 *
 * @param {Object} options - 可选参数 { language, enablePunc, onPartial, onFinal, onError }
 * @returns {Promise<{ sendAudio(pcmChunk: Buffer), finish(), close() }>}
 */
export function createStreamingSession(options = {}) {
  if (!ACCESS_KEY) {
    throw new Error('火山引擎 ASR 未配置，请设置 VOLCANO_ASR_ACCESS_KEY')
  }

  const connectId = randomUUID()
  const asrRequest = {
    user: { uid: 'yan-xuejie' },
    audio: {
      format: 'pcm',
      rate: 16000,
      bits: 16,
      channel: 1,
    },
    request: {
      model_name: 'bigmodel',
      enable_itn: true,
      enable_punc: options.enablePunc ?? true,
      result_type: 'full',
    },
  }

  const ws = new WebSocket(WS_URL, {
    headers: {
      'Host': 'openspeech.bytedance.com',
      'X-Api-App-Key': APP_KEY,
      'X-Api-Access-Key': ACCESS_KEY,
      'X-Api-Resource-Id': RESOURCE_ID,
      'X-Api-Connect-Id': connectId,
    },
  })

  let initSent = false

  ws.on('open', () => {
    const initFrame = buildFullClientRequest(asrRequest)
    ws.send(initFrame)
    initSent = true
  })

  ws.on('message', (data) => {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data)
    const { header, response } = parseServerResponse(buf)

    if (!header) return

    if (header.msgType === MSG_SERVER_ERROR && response) {
      options.onError?.(response.message || 'ASR错误')
      return
    }

    if (header.msgType === MSG_FULL_SERVER_RESPONSE && response) {
      if (response.code && response.code !== 1000) {
        options.onError?.(response.message || `ASR错误(code=${response.code})`)
        return
      }

      const text = extractText(response)
      const isLast = header.msgFlags === FLAG_LAST_PACKET || header.msgFlags === FLAG_NEG_SEQUENCE

      if (isLast) {
        options.onFinal?.(text, response.audio_info?.duration)
      } else if (text) {
        options.onPartial?.(text)
      }
    }
  })

  ws.on('error', (err) => {
    options.onError?.(`ASR WebSocket 连接失败: ${err.message}`)
  })

  return {
    /** 发送一块 PCM 音频数据 */
    sendAudio(pcmChunk) {
      if (ws.readyState === ws.OPEN && initSent) {
        const frame = buildAudioFrame(Buffer.from(pcmChunk), false)
        ws.send(frame)
      }
    },
    /** 发送结束标记 */
    finish() {
      if (ws.readyState === ws.OPEN) {
        const frame = buildAudioFrame(Buffer.alloc(0), true)
        ws.send(frame)
      }
    },
    /** 关闭连接 */
    close() {
      if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) {
        ws.close()
      }
    },
    /** WebSocket 实例（用于高级用法） */
    ws,
  }
}
