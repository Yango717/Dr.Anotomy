import { useState, useRef, useCallback } from 'react'
import { sttApi } from '../utils/api'

/**
 * useSTT — 语音识别 Hook
 *
 * 使用 Web Audio API 录制麦克风音频，转为 PCM 16kHz 16bit mono，
 * 发送到后端调用火山引擎 ASR 获取识别文本。
 *
 * 返回：{
 *   startRecording(), stopRecording(), isRecording, isRecognizing,
 *   transcript, error, resetTranscript()
 * }
 */
export default function useSTT() {
  const [isRecording, setIsRecording] = useState(false)
  const [isRecognizing, setIsRecognizing] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [error, setError] = useState(null)

  const audioContextRef = useRef(null)
  const streamRef = useRef(null)
  const processorRef = useRef(null)
  const chunksRef = useRef([])
  const sourceRef = useRef(null)

  /**
   * 开始录音
   */
  const startRecording = useCallback(async () => {
    try {
      setError(null)
      setTranscript('')

      // 请求麦克风权限
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
        },
      })

      streamRef.current = stream

      // 创建 AudioContext（强制 16kHz 采样率）
      const audioContext = new (window.AudioContext || window.webkitAudioContext)({
        sampleRate: 16000,
      })
      audioContextRef.current = audioContext

      // 创建音频源
      const source = audioContext.createMediaStreamSource(stream)
      sourceRef.current = source

      // 使用 ScriptProcessorNode 采集 PCM 数据
      // bufferSize 4096 → 约 256ms 的 16kHz 音频
      const processor = audioContext.createScriptProcessor(4096, 1, 1)
      processorRef.current = processor

      const pcmChunks = []
      chunksRef.current = pcmChunks

      processor.onaudioprocess = (e) => {
        const float32Data = e.inputBuffer.getChannelData(0)
        // 转为 Int16 PCM
        const int16Data = float32ToInt16(float32Data)
        pcmChunks.push(int16Data)
      }

      source.connect(processor)
      processor.connect(audioContext.destination)

      setIsRecording(true)
    } catch (err) {
      console.error('麦克风启动失败:', err)
      setError(err.message || '无法访问麦克风，请检查权限设置')
      setIsRecording(false)
    }
  }, [])

  /**
   * 停止录音并发送识别
   */
  const stopRecording = useCallback(async () => {
    // 停止录音
    if (processorRef.current) {
      processorRef.current.disconnect()
      processorRef.current = null
    }
    if (sourceRef.current) {
      sourceRef.current.disconnect()
      sourceRef.current = null
    }
    if (audioContextRef.current) {
      await audioContextRef.current.close().catch(() => {})
      audioContextRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop())
      streamRef.current = null
    }

    setIsRecording(false)

    // 合并 PCM 数据
    const pcmChunks = chunksRef.current
    if (pcmChunks.length === 0) {
      setError('录音时长过短，请重试')
      return
    }

    const totalLength = pcmChunks.reduce((sum, c) => sum + c.length, 0)
    const pcmData = new Int16Array(totalLength)
    let offset = 0
    for (const chunk of pcmChunks) {
      pcmData.set(chunk, offset)
      offset += chunk.length
    }

    // 编码为 WAV 格式（方便传输和后端解析）
    const wavBuffer = encodeWAV(pcmData, 16000)
    const base64Audio = arrayBufferToBase64(wavBuffer)

    // 发送到后端识别
    setIsRecognizing(true)
    try {
      const result = await sttApi.recognize(base64Audio)
      if (result.text) {
        setTranscript(result.text)
      } else {
        setError('未识别到语音内容')
      }
    } catch (err) {
      setError(err.message || '语音识别失败')
    } finally {
      setIsRecognizing(false)
    }
  }, [])

  /**
   * 重置识别文本
   */
  const resetTranscript = useCallback(() => {
    setTranscript('')
    setError(null)
  }, [])

  return {
    startRecording,
    stopRecording,
    isRecording,
    isRecognizing,
    transcript,
    error,
    resetTranscript,
  }
}

/**
 * Float32 音频数据转 Int16
 */
function float32ToInt16(float32Array) {
  const int16Array = new Int16Array(float32Array.length)
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]))
    int16Array[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return int16Array
}

/**
 * 编码 PCM 数据为 WAV 格式
 */
function encodeWAV(pcmData, sampleRate) {
  const numChannels = 1
  const bitsPerSample = 16
  const byteRate = sampleRate * numChannels * bitsPerSample / 8
  const blockAlign = numChannels * bitsPerSample / 8
  const dataSize = pcmData.length * 2 // Int16 = 2 bytes
  const bufferLength = 44 + dataSize

  const buffer = new ArrayBuffer(bufferLength)
  const view = new DataView(buffer)

  // RIFF header
  writeString(view, 0, 'RIFF')
  view.setUint32(4, bufferLength - 8, true)
  writeString(view, 8, 'WAVE')

  // fmt chunk
  writeString(view, 12, 'fmt ')
  view.setUint32(16, 16, true) // chunk size
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, bitsPerSample, true)

  // data chunk
  writeString(view, 36, 'data')
  view.setUint32(40, dataSize, true)

  // PCM data
  const pcmOffset = 44
  for (let i = 0; i < pcmData.length; i++) {
    view.setInt16(pcmOffset + i * 2, pcmData[i], true)
  }

  return buffer
}

/**
 * 写入 ASCII 字符串到 DataView
 */
function writeString(view, offset, str) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i))
  }
}

/**
 * ArrayBuffer 转 base64
 */
function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunkSize = 0x8000 // 防止栈溢出
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode.apply(null, chunk)
  }
  return btoa(binary)
}
