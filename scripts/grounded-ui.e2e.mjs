/**
 * 严格有据 UI 回归测试（Playwright + mock AI 响应，不消耗真实模型额度）
 *
 * 覆盖：
 * 1. 聊天回答渲染来源标签，点击跳转对应小节
 * 2. 错题本「问这道题」自动发问并显示来源
 * 3. AI 出题作答后显示依据来源
 *
 * 前置：npm run dev 已运行（5173/3001）
 * 运行：node scripts/grounded-ui.e2e.mjs
 */
import { chromium } from 'playwright'
import { setLearner, seedErrors } from './e2e-helpers.mjs'

const BASE = 'http://localhost:5173'
let failed = 0
function assert(cond, msg, extra = '') {
  if (cond) console.log(`PASS  ${msg}`)
  else { failed++; console.error(`FAIL  ${msg}${extra ? ` — ${extra}` : ''}`) }
}

const chatSource = {
  type: 'flashcard',
  typeLabel: '闪卡',
  sourceId: 'dig-015',
  title: '食管分哪几段？三个生理性狭窄各位于何处？',
  unitId: 'digestive-esophagus-stomach',
  subId: 'sub-dig-07',
  section: '食管',
  subsection: '食管',
  snippet: '问题：食管分哪几段？\n答案：三个生理性狭窄……',
  quality: 'full',
}

async function mockChat(page, reply = '食管有三个生理性狭窄 [K1]。') {
  await page.route('**/api/ai/chat', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      reply,
      sources: [chatSource],
      grounded: true,
      mode: 'llm',
    }),
  }))
}

async function resetChatStorage(page) {
  await page.addInitScript(() => {
    try { localStorage.removeItem('anatomy-flashback-chat-v1') } catch { /* 忽略 */ }
  })
}

async function skipNameModal(page) {
  const skip = page.getByText('先跳过')
  if (await skip.isVisible().catch(() => false)) {
    await skip.click()
    await page.waitForTimeout(300)
  }
}

async function openChat(page) {
  await page.locator('button[aria-label="与妍学姐对话"]').first().click({ force: true })
  await page.locator('.chat-panel').waitFor({ timeout: 10000 })
  await page.waitForTimeout(500)
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 480, height: 900 } })

try {
  // ── 1. 聊天来源标签 + 跳转 ──
  {
    const page = await ctx.newPage()
    await resetChatStorage(page)
    await mockChat(page)
    await page.goto(BASE, { waitUntil: 'networkidle' })
    await skipNameModal(page)
    await openChat(page)
    await page.locator('input.chat-panel__input').fill('食管有几个生理性狭窄？')
    await page.locator('button[aria-label=发送]').click()
    await page.locator('.chat-source-chip').first().waitFor({ timeout: 15000 })

    const chipText = await page.locator('.chat-source-chip').first().innerText()
    assert(chipText.includes('[闪卡]'), '聊天回答显示来源标签', chipText)

    const chip = page.locator('button.chat-source-chip').first()
    assert(await chip.count() === 1, '来源标签可点击')
    await chip.click()
    await page.waitForTimeout(800)
    assert(page.url().includes('/study/digestive-esophagus-stomach/sub-dig-07'), '点击来源跳转到对应小节', page.url())
    await page.close()
  }

  // ── 2. 错题本「问这道题」 ──
  {
    const page = await ctx.newPage()
    await resetChatStorage(page)
    const learnerId = `e2e-grounded-${Date.now()}`
    await setLearner(page, learnerId)
    await seedErrors(BASE, page.request, learnerId)
    await mockChat(page, '这道题应选梨状肌 [K1]。')
    await page.goto(`${BASE}/errorbook`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(800)

    const items = await page.locator('.errorbook-item').count()
    assert(items > 0, '错题本有题目')
    if (items > 0) {
      await page.locator('.errorbook-item__header').first().click()
      await page.waitForTimeout(300)
      await page.locator('.errorbook-item__ask-btn').first().click()
      await page.locator('.chat-panel').waitFor({ timeout: 10000 })
      await page.locator('.chat-source-chip').first().waitFor({ timeout: 15000 })

      const text = await page.locator('.chat-panel__messages').innerText()
      assert(text.includes('这道题怎么理解'), '点击后自动发出题目提问', text.slice(0, 80))
      assert((await page.locator('.chat-source-chip').count()) > 0, '错题解释显示知识库来源')
    }
    await page.close()
  }

  // ── 3. AI 出题作答后显示依据 ──
  {
    const page = await ctx.newPage()
    await resetChatStorage(page)
    await mockChat(page)
    await page.route('**/api/ai/generate-quiz', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        topic: '食管的位置与三个狭窄',
        mode: 'llm',
        questions: [{
          id: 'gen-0',
          stem: '食管的第二个狭窄位于何处？',
          options: [
            { key: 'A', text: '食管起始处' },
            { key: 'B', text: '与左主支气管交叉处' },
            { key: 'C', text: '穿膈食管裂孔处' },
          ],
          answer: 'B',
          explanation: '第二狭窄与左主支气管交叉。',
          sources: [chatSource],
        }],
      }),
    }))

    await page.goto(BASE, { waitUntil: 'networkidle' })
    await skipNameModal(page)
    await openChat(page)
    await page.locator('button.chat-action-chip').filter({ hasText: '出题练习' }).click()
    await page.locator('.quiz-q').first().waitFor({ timeout: 15000 })
    await page.locator('.quiz-q .quiz-opt').nth(1).click()
    await page.waitForTimeout(400)

    assert((await page.locator('.quiz-q .chat-source-chip').count()) > 0, '出题作答后显示依据来源')
    await page.close()
  }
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
