/**
 * 知识库检索回归测试（node --test）
 * 运行：node --test server/services/knowledgeBase.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { searchKnowledge, getKnowledgeStats, toSourceMeta } from './knowledgeBase.js'

const ids = (docs) => docs.map(d => d.sourceId)

test('索引覆盖闪卡/习题/图谱/知识点四类数据', () => {
  const stats = getKnowledgeStats()
  assert.ok(stats.total > 1000, `文档数应大于 1000，实际 ${stats.total}`)
  assert.ok(stats.byType.flashcard > 300)
  assert.ok(stats.byType.quiz > 300)
  assert.ok(stats.byType.atlas > 200)
  assert.ok(stats.byType.knowledge > 50)
})

test('食管狭窄：命中食管小节，不串到输尿管', () => {
  const docs = searchKnowledge('食管有几个生理性狭窄', { limit: 5 })
  assert.ok(docs.length > 0)
  assert.ok(ids(docs).includes('dig-015'), `应命中 dig-015，实际 ${ids(docs)}`)
  assert.ok(docs.every(d => d.unitId === 'digestive-esophagus-stomach'))
  assert.ok(!ids(docs).includes('urog-008'), '不应命中输尿管的相似卡')
  assert.ok(docs.every(d => !d.subId || d.subId === 'sub-dig-07'))
})

test('成人骨数量：最相关闪卡排在第一位', () => {
  const docs = searchKnowledge('成人有多少块骨', { limit: 4 })
  assert.equal(docs[0]?.sourceId, 'bone-002')
})

test('黄骨髓：第一张卡是红/黄骨髓对比卡', () => {
  const docs = searchKnowledge('黄骨髓存在于哪里', { limit: 4 })
  assert.ok(ids(docs).includes('bone-014'))
  assert.ok(docs[0].text.includes('黄骨髓'))
})

test('股骨：结果全部与股骨相关', () => {
  const docs = searchKnowledge('股骨的结构', { limit: 4 })
  assert.ok(docs.length > 0)
  assert.ok(docs.every(d => /股骨/.test(d.title + d.text)))
})

test('知识库外问题返回空，不硬凑结果', () => {
  assert.deepEqual(searchKnowledge('量子纠缠是什么', { limit: 4 }), [])
  assert.deepEqual(searchKnowledge('今天天气怎么样', { limit: 4 }), [])
})

test('三叉神经：命中的资料都在神经系统', () => {
  const docs = searchKnowledge('三叉神经', { limit: 4 })
  assert.ok(docs.length > 0)
  assert.ok(docs.every(d => d.unitId === 'nerv-peripheral'))
})

test('多主题问题拆分检索：骨和肌都能覆盖', () => {
  const docs = searchKnowledge('骨的分类和构造', { unitId: 'bone', limit: 4 })
  assert.ok(docs.length > 0)
  assert.ok(docs.every(d => d.unitId === 'bone'))
})

test('总结当前小节：只返回当前小节资料', () => {
  const docs = searchKnowledge('总结一下这节', {
    unitId: 'digestive-overview',
    subId: 'sub-dig-01',
    subsection: '消化系统总论',
    limit: 5,
  })
  assert.ok(docs.length > 0)
  assert.ok(docs.every(d => d.subId === 'sub-dig-01' || d.subsection === '消化系统总论'))
})

test('指定题目：题目置顶，并带出题目直接引用的闪卡', () => {
  const docs = searchKnowledge('这道题为什么错', { questionId: 'YD-DX-046', limit: 6 })
  assert.equal(docs[0]?.sourceId, 'YD-DX-046')
  assert.ok(ids(docs).includes('muscle-030'), `应带出 muscle-030，实际 ${ids(docs)}`)
})

test('来源元数据可安全下发到前端', () => {
  const docs = searchKnowledge('三叉神经', { limit: 2 })
  const meta = toSourceMeta(docs[0])
  assert.ok(meta.type)
  assert.ok(meta.typeLabel)
  assert.ok(meta.sourceId)
  assert.ok(meta.title)
  assert.ok(!('text' in meta), '不应把完整索引文本下发给前端')
})
