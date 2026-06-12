import { useState, useRef, useCallback } from 'react'
import { ttsApi } from '../utils/api'

// 模块级缓存：text → base64 音频，跨组件/跨渲染共享
const audioCache = new Map()

// 模块级队列：管理播放顺序，避免多个 TTS 同时播放
let currentPlayingAudio = null
const playQueue = []

function processQueue() {
  if (currentPlayingAudio || playQueue.length === 0) return

  const { audio, resolve, reject } = playQueue.shift()
  currentPlayingAudio = audio

  audio.onended = () => {
    currentPlayingAudio = null
    resolve()
    processQueue()
  }
  audio.onerror = () => {
    currentPlayingAudio = null
    reject(new Error('播放失败'))
    processQueue()
  }

  audio.play().catch(() => {
    currentPlayingAudio = null
    reject(new Error('播放失败'))
    processQueue()
  })
}

/**
 * useTTS — 可复用语音合成 Hook（增强版）
 *
 * 返回：{ play(text), stop(), isPlaying, isLoading, error, autoPlay }
 * - play(text)：查缓存 → 未命中则 fetch → Audio 播放
 * - stop()：停止当前播放
 * - autoPlay：自动朗读模式开关
 * - error 时消费组件可据此隐藏按钮（优雅降级）
 */
export default function useTTS() {
  const [isPlaying, setIsPlaying] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)
  const [autoPlay, setAutoPlay] = useState(false)
  const audioRef = useRef(null)

  const stop = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.currentTime = 0
      audioRef.current = null
    }
    setIsPlaying(false)
  }, [])

  const play = useCallback(async (text, options = {}) => {
    if (!text || !text.trim()) return

    // 停止当前播放
    stop()
    setError(null)

    try {
      // 查缓存
      let audioData = audioCache.get(text)

      if (!audioData) {
        setIsLoading(true)
        const result = await ttsApi.synthesize(
          text,
          options.speaker,
          options.speed,
          options.volume,
        )
        audioData = result.audio
        audioCache.set(text, audioData)
      }

      setIsLoading(false)

      // 创建并播放
      const audio = new Audio(`data:audio/mp3;base64,${audioData}`)
      audioRef.current = audio

      // 使用队列播放
      await new Promise((resolve, reject) => {
        playQueue.push({ audio, resolve, reject })
        setIsPlaying(true)
        processQueue()
      })

      setIsPlaying(false)
      audioRef.current = null
    } catch (err) {
      setIsLoading(false)
      setError(err.message || '语音合成失败')
      setIsPlaying(false)
    }
  }, [stop])

  /**
   * 自动朗读文本（当 autoPlay 开启时调用）
   */
  const autoPlayText = useCallback((text) => {
    if (autoPlay && text) {
      play(text)
    }
  }, [autoPlay, play])

  const toggleAutoPlay = useCallback(() => {
    setAutoPlay(prev => {
      if (prev) {
        // 关闭时停止播放
        stop()
      }
      return !prev
    })
  }, [stop])

  return { play, stop, isPlaying, isLoading, error, autoPlay, autoPlayText, toggleAutoPlay }
}
