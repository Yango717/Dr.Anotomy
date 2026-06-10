import { create } from 'zustand'

/**
 * AI 对话 Store
 * 管理妍学姐的聊天面板状态和对话历史
 */

const useChatStore = create((set, get) => ({
  // 对话面板是否展开
  isOpen: false,

  // 对话历史 [{ role: 'user' | 'assistant', content, timestamp }]
  messages: [],

  // 是否正在生成回复
  isGenerating: false,

  // 打开面板
  openChat: () => set({ isOpen: true }),

  // 关闭面板
  closeChat: () => set({ isOpen: false }),

  // 切换面板
  toggleChat: () => set((state) => ({ isOpen: !state.isOpen })),

  // 添加用户消息
  addUserMessage: (content) =>
    set((state) => ({
      messages: [...state.messages, { role: 'user', content, timestamp: Date.now() }],
      isGenerating: true,
    })),

  // 添加 AI 回复
  addAssistantMessage: (content) =>
    set((state) => ({
      messages: [...state.messages, { role: 'assistant', content, timestamp: Date.now() }],
      isGenerating: false,
    })),

  // 设置生成状态
  setGenerating: (val) => set({ isGenerating: val }),

  // 清空对话
  clearMessages: () => set({ messages: [] }),
}))

export default useChatStore
