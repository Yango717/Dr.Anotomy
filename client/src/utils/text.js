/**
 * 聊天/结果页的最小 Markdown 清理。
 * 只去掉会直接暴露在界面上的标记，保留 [K1] 这类来源引用。
 */
export function stripMarkdown(text) {
  return String(text || '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
}
