/**
 * AI 记忆连续性回归测试：
 * 1. 聊天记录刷新后不丢失
 * 2. 每次聊天请求带学习者档案（进度/薄弱点/计划）
 *
 * 前置：npm run dev 已运行
 * 运行：node scripts/memory.e2e.mjs
 */
import { chromium } from 'playwright'

const BASE = 'http://localhost:5173'
let failed = 0
function assert(cond, msg, extra = '') {
  if (cond) console.log(`PASS  ${msg}`)
  else { failed++; console.error(`FAIL  ${msg}${extra ? ` — ${extra}` : ''}`) }
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 480, height: 900 } })
const page = await ctx.newPage()
const pageErrors = []
page.on('pageerror', e => pageErrors.push(String(e)))

let capturedBody = null
await page.route('**/api/ai/greeting', route => route.fulfill({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify({ greeting: '欢迎回来～' }),
}))
await page.route('**/api/ai/chat', route => {
  capturedBody = route.request().postDataJSON()
  route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      reply: '这是记住后的回答 [K1]。',
      sources: [{
        type: 'flashcard',
        typeLabel: '闪卡',
        sourceId: 'dig-015',
        title: '食管分哪几段？',
        unitId: 'digestive-esophagus-stomach',
        subId: 'sub-dig-07',
      }],
      grounded: true,
      mode: 'llm',
    }),
  })
})

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.evaluate(() => {
    localStorage.removeItem('anatomy-flashback-chat-v1')
    localStorage.setItem('anatomy-flashback-introduced', 'true')
    localStorage.setItem('anatomy-flashback-username', '测试同学')
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(500)

  await page.locator('button[aria-label="与妍学姐对话"]').first().click({ force: true })
  await page.locator('.chat-panel').waitFor({ timeout: 10000 })
  await page.locator('input.chat-panel__input').fill('食管有几个狭窄？')
  await page.locator('button[aria-label=发送]').click()
  await page.locator('.chat-source-chip').first().waitFor({ timeout: 15000 })

  assert(capturedBody?.learnerProfileText?.includes('学习者档案'), '聊天请求携带学习者档案')
  assert(capturedBody?.learnerProfileText?.includes('进度'), '学习者档案包含进度')
  assert(capturedBody?.learnerProfileText?.includes('连续学习'), '学习者档案包含连续学习/学情')

  const before = await page.locator('.chat-msg').count()
  assert(before >= 2, `发送后聊天有消息（${before}）`)

  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('button[aria-label="与妍学姐对话"]').first().click({ force: true })
  await page.locator('.chat-panel').waitFor({ timeout: 10000 })
  await page.waitForTimeout(500)

  const textAfter = await page.locator('.chat-panel__messages').innerText()
  assert(textAfter.includes('食管有几个狭窄？'), '刷新后用户问题仍在')
  assert(textAfter.includes('这是记住后的回答'), '刷新后 AI 回答仍在')
  const stored = await page.evaluate(() => localStorage.getItem('anatomy-flashback-chat-v1'))
  assert(Boolean(stored && stored.length > 10), '聊天记录写入 localStorage')
  assert(pageErrors.length === 0, '记忆流程无页面异常', pageErrors.slice(0, 2).join(' | '))
} catch (err) {
  failed++
  console.error('FAIL  测试执行异常:', err.message)
} finally {
  await browser.close()
}

if (failed > 0) {
  console.error(`\n${failed} 项失败`)
  process.exit(1)
}
console.log('\n全部通过')
