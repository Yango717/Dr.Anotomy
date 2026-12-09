import { create } from 'zustand'

/**
 * AI 对话 Store
 * 管理妍学姐的聊天面板状态和对话历史
 * isFirstVisit 持久化到 localStorage
 */

// 从 localStorage 恢复首次访问标记
const STORED_INTRODUCED = localStorage.getItem('anatomy-flashback-introduced')
const HAS_INTRODUCED = STORED_INTRODUCED === 'true'

// 聊天记录持久化：刷新/重新打开后不再“失忆”
const MESSAGES_KEY = 'anatomy-flashback-chat-v1'
const MAX_STORED_MESSAGES = 60
function loadMessages() {
  try {
    const saved = JSON.parse(localStorage.getItem(MESSAGES_KEY) || '[]')
    return Array.isArray(saved) ? saved.slice(-MAX_STORED_MESSAGES) : []
  } catch {
    return []
  }
}

const useChatStore = create((set, get) => ({
  // 对话面板是否展开
  isOpen: false,

  // 对话历史 [{ role: 'user' | 'assistant', content, sources, type?, data?, timestamp }]
  messages: loadMessages(),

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

  // 添加 AI 回复（sources = 知识库来源，渲染为可点击引用）
  addAssistantMessage: (content, sources = []) =>
    set((state) => ({
      messages: [...state.messages, { role: 'assistant', content, sources, timestamp: Date.now() }],
      isGenerating: false,
    })),

  // 添加富消息（诊断卡 / 出题卡 / 提醒卡等）
  // type: 'diagnosis' | 'quiz' | 'reminder'，data 为对应载荷
  addRichMessage: (type, data, content = '', sources = []) =>
    set((state) => ({
      messages: [...state.messages, { role: 'assistant', type, data, content, sources, timestamp: Date.now() }],
      isGenerating: false,
    })),

  // 错题本「问这道题」的待处理请求
  pendingAsk: null,

  askQuestion: (payload) => set({ pendingAsk: payload, isOpen: true }),

  clearPendingAsk: () => set({ pendingAsk: null }),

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

// 自动保存聊天记录（只存消息，不存面板开关状态）
useChatStore.subscribe((state) => {
  try {
    localStorage.setItem(MESSAGES_KEY, JSON.stringify(state.messages.slice(-MAX_STORED_MESSAGES)))
  } catch {
    // 隐私模式/配额不足时静默忽略
  }
})

export default useChatStore
