/**
 * 匿名 learner ID 测试（node --test）
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createLearnerId, getLearnerId, isProfileSynced, markProfileSynced } from './learner.js'

test('生成唯一、可安全放进请求头的 learnerId', () => {
  const a = createLearnerId()
  const b = createLearnerId()
  assert.notEqual(a, b)
  assert.match(a, /^[A-Za-z0-9_-]{8,64}$/)
})

const PROFILE_SYNC_KEY = 'anatomy-flashback-profile-synced'

function withLocalStorage(fn) {
  const original = globalThis.localStorage
  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)) },
    removeItem: (k) => { store.delete(k) },
    clear: () => { store.clear() },
  }
  try {
    fn(store)
  } finally {
    if (original === undefined) delete globalThis.localStorage
    else globalThis.localStorage = original
  }
}

test('markProfileSynced 后用同一姓名和 learnerId 可命中缓存', () => {
  withLocalStorage(() => {
    markProfileSynced('张三')
    assert.equal(isProfileSynced('张三'), true)
    assert.equal(isProfileSynced('other-name'), false)
  })
})

test('缓存里 learnerId 不一致时不命中', () => {
  withLocalStorage((store) => {
    const id = getLearnerId()
    store.set(PROFILE_SYNC_KEY, JSON.stringify({ name: '张三', learnerId: 'someone-else', at: Date.now() }))
    assert.equal(isProfileSynced('张三'), false)
    // 写回正确 learnerId 后命中
    store.set(PROFILE_SYNC_KEY, JSON.stringify({ name: '张三', learnerId: id, at: Date.now() }))
    assert.equal(isProfileSynced('张三'), true)
  })
})

test('缓存过期（超过 10 分钟）不命中', () => {
  withLocalStorage(() => {
    const id = getLearnerId()
    localStorage.setItem(PROFILE_SYNC_KEY, JSON.stringify({ name: '张三', learnerId: id, at: Date.now() - 11 * 60 * 1000 }))
    assert.equal(isProfileSynced('张三'), false)
  })
})

test('缓存 JSON 损坏时安全返回 false', () => {
  withLocalStorage(() => {
    getLearnerId()
    localStorage.setItem(PROFILE_SYNC_KEY, '{not-json')
    assert.equal(isProfileSynced('张三'), false)
  })
})
