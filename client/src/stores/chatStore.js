import { create } from 'zustand'

/**
 * AI 对话 Store
 * 管理妍学姐的聊天面板状态和对话历史
 * isFirstVisit 持久化到 localStorage
 */

// 从 localStorage 恢复首次访问标记
const STORED_INTRODUCED = localStorage.getItem('anatomy-flashback-introduced')
const HAS_INTRODUCED = STORED_INTRODUCED === 'true'

const useChatStore = create((set, get) => ({
  // 对话面板是否展开
  isOpen: false,

  // 对话历史 [{ role: 'user' | 'assistant', content, timestamp }]
  messages: [],

  // 是否正在生成回复
  isGenerating: false,

  // 是否已完成首次自我介绍（持久化）
  hasIntroduced: HAS_INTRODUCED,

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

  // 添加富消息（诊断卡 / 出题卡 / 提醒卡等）
  // type: 'diagnosis' | 'quiz' | 'reminder'，data 为对应载荷
  addRichMessage: (type, data, content = '') =>
    set((state) => ({
      messages: [...state.messages, { role: 'assistant', type, data, content, timestamp: Date.now() }],
      isGenerating: false,
    })),

  // 设置生成状态
  setGenerating: (val) => set({ isGenerating: val }),

  // 标记已完成首次自我介绍
  markIntroduced: () => {
    localStorage.setItem('anatomy-flashback-introduced', 'true')
    set({ hasIntroduced: true })
  },

  // 清空对话
  clearMessages: () => set({ messages: [] }),
}))

export default useChatStore
