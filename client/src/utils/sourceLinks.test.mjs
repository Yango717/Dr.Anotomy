/**
 * 来源跳转测试（node --test）
 * 运行：node --test client/src/utils/sourceLinks.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSourceLink } from './sourceLinks.js'

const chapters = {
  bone: {
    id: 'bone',
    subsections: [
      { id: 'sub-01-01', title: '骨的分类', subsection: '骨的概述' },
      { id: 'sub-01-32', title: '股骨的结构', subsection: '附肢骨-下肢' },
    ],
  },
  digestive: {
    id: 'digestive',
    subsections: [
      { id: 'sub-dig-07', title: '食管的位置与三个狭窄', subsection: '食管' },
    ],
  },
}

test('有 subId 时直接跳对应小节', () => {
  assert.equal(
    resolveSourceLink({ unitId: 'digestive', subId: 'sub-dig-07' }, chapters),
    '/study/digestive/sub-dig-07'
  )
})

test('旧数据没有 subId 时按 subsection 找可见小节', () => {
  assert.equal(
    resolveSourceLink({ unitId: 'bone', subsection: '骨的概述' }, chapters),
    '/study/bone/sub-01-01'
  )
})

test('旧图谱通过 atlasId 映射到可见小节', () => {
  assert.equal(
    resolveSourceLink({ unitId: 'bone', atlasId: 'atlas-016' }, chapters),
    '/study/bone/sub-01-32'
  )
})

test('找不到对应小节时返回 null，不生成坏链接', () => {
  assert.equal(resolveSourceLink({ unitId: 'bone', subsection: '不存在的小节' }, chapters), null)
  assert.equal(resolveSourceLink({ unitId: 'unknown', subId: 'x' }, chapters), null)
  assert.equal(resolveSourceLink({}, chapters), null)
})
