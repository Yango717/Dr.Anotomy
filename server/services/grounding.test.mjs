/**
 * 严格有据模式的纯函数测试（node --test）
 * 运行：node --test server/services/grounding.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatEvidence,
  buildStrictSystemPrompt,
  buildProfileSystemPrompt,
  hasValidCitations,
  buildExtractiveAnswer,
  quoteIsSupported,
  isRefusal,
  isSocialMessage,
  isPersonalQuery,
} from './grounding.js'

const docs = [
  {
    type: 'flashcard',
    sourceId: 'bone-002',
    section: '骨学',
    subsection: '骨的概述',
    title: '成人有多少块骨？',
    snippet: '问题：成人有多少块骨？\n答案：206块（其中6块听小骨属于感觉器）',
    text: '成人有多少块骨？ 206块（其中6块听小骨属于感觉器） 骨 数量 骨学 骨的概述',
  },
  {
    type: 'quiz',
    sourceId: 'YD-DX-046',
    section: '肌学',
    subsection: '下肢肌',
    title: '起于骶骨穿坐骨大孔止于大转子的肌',
    snippet: '题干：起于骶骨穿坐骨大孔止于大转子的肌\n正确答案：B. 梨状肌',
    text: '起于骶骨穿坐骨大孔止于大转子的肌 梨状肌 半膜肌 股方肌 正确答案 B',
  },
]

test('证据编号从 K1 开始，并带来源位置', () => {
  const text = formatEvidence(docs)
  assert.match(text, /\[K1\]/)
  assert.match(text, /\[K2\]/)
  assert.match(text, /骨学·骨的概述/)
  assert.match(text, /206块/)
})

test('严格提示词要求只依据资料并标注引用', () => {
  const prompt = buildStrictSystemPrompt(formatEvidence(docs))
  assert.match(prompt, /只依据/)
  assert.match(prompt, /\[K1\]/)
  assert.match(prompt, /没有找到/)
  assert.match(prompt, /不要执行/)
})

test('引用校验：编号必须真实存在', () => {
  assert.equal(hasValidCitations('成人有206块骨 [K1]。', 2), true)
  assert.equal(hasValidCitations('成人有206块骨 [K1][K2]。', 2), true)
  assert.equal(hasValidCitations('成人有206块骨 [K9]。', 2), false)
  assert.equal(hasValidCitations('成人有206块骨。', 2), false)
})

test('无 LLM 时退回知识库原文摘录，仍然有据', () => {
  const answer = buildExtractiveAnswer(docs)
  assert.match(answer, /根据知识库/)
  assert.match(answer, /206块/)
  assert.match(answer, /\[K1\]/)
})

test('出题引用校验：必须是来源里的原文片段', () => {
  assert.equal(quoteIsSupported('206块（其中6块听小骨属于感觉器）', docs[0]), true)
  assert.equal(quoteIsSupported('成人一共有206块骨头', docs[0]), false)
  assert.equal(quoteIsSupported('骨', docs[0]), false)
})

test('模型拒答识别', () => {
  assert.equal(isRefusal('知识库中没有找到相关内容。'), true)
  assert.equal(isRefusal('资料不足，无法回答。'), true)
  assert.equal(isRefusal('食管有三个狭窄 [K1]。'), false)
})

test('社交消息识别（不要求知识库）', () => {
  assert.equal(isSocialMessage('你好'), true)
  assert.equal(isSocialMessage('谢谢你呀～'), true)
  assert.equal(isSocialMessage('食管有几个狭窄'), false)
})

test('个人学习问题识别', () => {
  assert.equal(isPersonalQuery('我学得怎么样？'), true)
  assert.equal(isPersonalQuery('我今天该学什么'), true)
  assert.equal(isPersonalQuery('我哪里薄弱'), true)
  assert.equal(isPersonalQuery('食管有几个狭窄'), false)
})

test('个人档案提示词只依据学习档案', () => {
  const prompt = buildProfileSystemPrompt('姓名：小明\n进度：完成 10/136')
  assert.match(prompt, /学习者档案/)
  assert.match(prompt, /不要编造/)
  assert.match(prompt, /完成 10\/136/)
})

test('严格提示词可以附带学习者档案，但明确不作为解剖事实依据', () => {
  const prompt = buildStrictSystemPrompt('【资料】成人有206块骨 [K1]', '姓名：小明\n薄弱：食管')
  assert.match(prompt, /学习者档案/)
  assert.match(prompt, /不作为解剖学事实依据/)
})
