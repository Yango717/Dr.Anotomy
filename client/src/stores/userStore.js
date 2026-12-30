import { create } from 'zustand'
import { learnerApi } from '../utils/api'
import { markProfileSynced } from '../utils/learner'

/**
 * 用户信息 Store（A1 个性化称呼）
 * 仅存用户昵称，持久化到 localStorage
 */
const STORAGE_KEY = 'anatomy-flashback-username'

const STORED_NAME = (() => {
  try { return localStorage.getItem(STORAGE_KEY) || '' } catch { return '' }
})()

const useUserStore = create((set) => ({
  // 用户昵称（空字符串表示尚未设置）
  name: STORED_NAME,

  // 是否已设置过名字
  hasName: !!STORED_NAME,

  // 设置昵称
  setName: (name) => {
    const trimmed = (name || '').trim().slice(0, 12)
    try {
      if (trimmed) localStorage.setItem(STORAGE_KEY, trimmed)
    } catch { /* 忽略 */ }
    set({ name: trimmed, hasName: !!trimmed })
    if (trimmed) {
      learnerApi.syncProfile(trimmed)
        .then(() => markProfileSynced(trimmed))
        .catch(() => { /* 同步失败不影响学习 */ })
    }
  },
}))

export default useUserStore
