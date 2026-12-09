/**
 * 文本展示工具测试（node --test）
 * 运行：node --test client/src/utils/text.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { stripMarkdown } from './text.js'

test('去掉加粗/斜体/行内代码，保留引用编号', () => {
  assert.equal(stripMarkdown('**结论**：食管有三个狭窄 [K1]。'), '结论：食管有三个狭窄 [K1]。')
  assert.equal(stripMarkdown('__重点__和`代码`'), '重点和代码')
})

test('去掉标题井号', () => {
  assert.equal(stripMarkdown('## 错因分析\n原因如下'), '错因分析\n原因如下')
})

test('普通文本不变', () => {
  assert.equal(stripMarkdown('食管有三个生理性狭窄。'), '食管有三个生理性狭窄。')
})
