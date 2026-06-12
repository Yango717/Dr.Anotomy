import useTTS from '../../hooks/useTTS'
import './TTSButton.css'

/**
 * TTSButton — AI 文本旁的内联朗读按钮
 * 无文本 / TTS 不可用时自动隐藏（优雅降级）
 */
export default function TTSButton({ text, className = '' }) {
  const { play, stop, isPlaying, isLoading, error } = useTTS()

  // TTS 不可用或无文本时不渲染
  if (error) return null
  if (!text || !text.trim()) return null

  const handleClick = (e) => {
    e.stopPropagation()
    if (isPlaying) {
      stop()
    } else {
      play(text)
    }
  }

  return (
    <button
      className={`tts-btn${isPlaying ? ' tts-btn--playing' : ''}${isLoading ? ' tts-btn--loading' : ''} ${className}`}
      onClick={handleClick}
      disabled={isLoading}
      aria-label={isPlaying ? '停止播放' : '朗读'}
      title={isPlaying ? '停止播放' : '朗读'}
    >
      {isLoading ? (
        <span className="tts-btn__spinner" />
      ) : isPlaying ? (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
          <rect x="6" y="4" width="4" height="16" rx="1" />
          <rect x="14" y="4" width="4" height="16" rx="1" />
        </svg>
      ) : (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
        </svg>
      )}
    </button>
  )
}
