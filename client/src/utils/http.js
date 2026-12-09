/**
 * 带超时的 fetch 封装
 *
 * 浏览器原生 fetch 没有默认超时。后端/AI 卡住时，请求会一直挂着，
 * 界面永远停在“正在输入”。所有 API 请求统一走这里，超时后抛出可读错误。
 */

export const DEFAULT_TIMEOUT_MS = 15000

/**
 * @param {string} url
 * @param {RequestInit} options
 * @param {number} timeoutMs
 * @returns {Promise<Response>}
 */
export async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController()
  const callerSignal = options.signal
  const onCallerAbort = () => controller.abort()

  if (callerSignal) {
    if (callerSignal.aborted) controller.abort()
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true })
  }

  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error(`请求超时（${Math.round(timeoutMs / 1000)} 秒），请稍后再试`)
    }
    throw err
  } finally {
    clearTimeout(timer)
    if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort)
  }
}
