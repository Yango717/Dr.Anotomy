/**
 * 功能补齐回归测试：
 * 1. 已完成小节可以「重新学习本节」
 * 2. AI 每日计划失败时，首页仍有本地兜底计划
 * 3. 错题本按真实单元标题分组（不再全部归到“其他”）
 *
 * 前置：npm run dev 已运行
 * 运行：node scripts/features.e2e.mjs
 */
import { chromium } from 'playwright'
import { setLearner, seedErrors } from './e2e-helpers.mjs'

const BASE = 'http://localhost:5173'
let failed = 0
function assert(cond, msg, extra = '') {
  if (cond) console.log(`PASS  ${msg}`)
  else { failed++; console.error(`FAIL  ${msg}${extra ? ` — ${extra}` : ''}`) }
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 480, height: 900 } })

try {
  // 1. 已完成小节重学
  {
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(String(e)))

    await page.goto(`${BASE}/study/digestive-overview/sub-dig-02`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(800)
    await page.evaluate(() => {
      const key = 'anatomy-flashback-progress-v2'
      const data = JSON.parse(localStorage.getItem(key) || '{}')
      data.subProgress = {
        ...(data.subProgress || {}),
        'sub-dig-02': { step: 'complete', flashcardDone: 9, quizScore: 80, errors: [] },
      }
      localStorage.setItem(key, JSON.stringify(data))
    })
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForTimeout(1000)

    assert((await page.locator('body').innerText()).includes('本单元学习完成'), '完成页正常显示')
    const restart = page.getByRole('button', { name: '重新学习本节' })
    assert(await restart.isVisible().catch(() => false), '完成页出现「重新学习本节」')
    if (await restart.isVisible().catch(() => false)) {
      await restart.click()
      await page.waitForTimeout(900)
      const text = await page.locator('body').innerText()
      assert(!text.includes('本单元学习完成'), '重学后离开完成页')
      assert(text.includes('点击翻转') || text.includes('完成闪卡'), '重学后回到知识闪卡步骤')
    }
    assert(errors.length === 0, '重学流程无页面异常', errors.slice(0, 2).join(' | '))
    await page.close()
  }

  // 2. 每日计划本地兜底
  {
    const page = await ctx.newPage()
    await page.route('**/api/ai/greeting', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ greeting: '你好呀～' }),
    }))
    await page.route('**/api/ai/daily-plan', route => route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'AI unavailable' }),
    }))

    await page.goto(BASE, { waitUntil: 'networkidle' })
    const skip = page.getByText('先跳过')
    if (await skip.isVisible().catch(() => false)) await skip.click()
    await page.waitForTimeout(1800)

    const text = await page.locator('body').innerText()
    assert(text.includes('今日学习计划'), 'AI 计划失败时首页仍显示计划区')
    assert(text.includes('今天先完成') || text.includes('所有学习内容已完成'), '显示本地兜底计划文案')
    assert(await page.locator('.home-plan').count() > 0, '计划卡片正常渲染')
    await page.close()
  }

  // 3. 错题本按单元分组
  {
    const page = await ctx.newPage()
    const learnerId = `e2e-features-${Date.now()}`
    await setLearner(page, learnerId)
    await seedErrors(BASE, page.request, learnerId)
    await page.goto(`${BASE}/errorbook`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1200)
    const text = await page.locator('body').innerText()
    assert(text.includes('错题本'), '错题本正常加载')
    assert(
      text.includes('消化系统总论') || text.includes('骨学') || text.includes('肌学') || text.includes('食管与胃'),
      '错题分组显示真实单元标题，而不是全部“其他”'
    )
    assert(/\d+ 题/.test(text), '错题数量正常显示')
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
