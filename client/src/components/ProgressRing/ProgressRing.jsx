import './ProgressRing.css'

/**
 * SVG 圆环进度指示器
 * @param {number} progress - 0~100 进度百分比
 * @param {number} size - SVG 尺寸 (px)
 * @param {number} strokeWidth - 环线宽 (px)
 */
export default function ProgressRing({ progress = 0, size = 120, strokeWidth = 8 }) {
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (progress / 100) * circumference

  return (
    <div className="progress-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* 背景环 */}
        <circle
          className="progress-ring__bg"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
        />
        {/* 进度环 */}
        <circle
          className="progress-ring__fill"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="progress-ring__text">
        <span className="progress-ring__number">{progress}</span>
        <span className="progress-ring__unit">%</span>
      </div>
    </div>
  )
}
