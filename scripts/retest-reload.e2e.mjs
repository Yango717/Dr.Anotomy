/**
 * 回归测试：错题复测刷新后不能丢失题目（P0-1）
 *
 * 前置：npm run dev 已在 3001 + 5173 运行。
 * 运行：node scripts/retest-reload.e2e.mjs
 *
 * 场景：完成闪卡 → 图谱 → 测验故意答错 → 进入错题复测 → 刷新页面。
 * 期望：刷新后仍然能看到同样的错题复测题目和「完成复测」按钮。
 */
import { chromium } from 'playwright'

const BASE = 'http://localhost:5173'
const STUDY_URL = `${BASE}/study/digestive-overview/sub-dig-01`

let failed = 0
function assert(cond, msg, extra = '') {
  if (cond) {
    console.log(`PASS  ${msg}`)
  } else {
    failed++
    console.error(`FAIL  ${msg}${extra ? ` — ${extra}` : ''}`)
  }
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 480, height: 900 } })
const page = await ctx.newPage()
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(String(e)))

// 固定错因分析响应：验证结果页会显示知识库依据，且不依赖真实模型
await page.route('**/api/ai/analyze-errors', route => route.fulfill({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify({
    analysis: '本题错在未区分消化管与消化腺 [K1]。',
    sources: [{
      type: 'flashcard',
      typeLabel: '闪卡',
      sourceId: 'dig-001',
      title: '消化系统由哪两大部分组成？',
      unitId: 'digestive-overview',
      subId: 'sub-dig-01',
      section: '消化系统总论',
      subsection: '消化系统总论',
      snippet: '问题：消化系统由哪两大部分组成？',
    }],
  }),
}))

try {
  await page.goto(STUDY_URL, { waitUntil: 'networkidle' })
  await page.getByText('消化系统总论 · 消化系统的组成与功能').waitFor({ timeout: 15000 })
  await page.waitForTimeout(1200)

  // ① 闪卡：翻转 + 下一张，直到出现「完成闪卡」
  for (let i = 0; i < 20; i++) {
    const flip = page.getByText('点击翻转')
    if (await flip.isVisible().catch(() => false)) {
      await flip.click({ force: true })
    }
    const next = page.getByRole('button', { name: '下一张' })
    if (await next.isVisible().catch(() => false)) {
      await next.click()
      await page.waitForTimeout(200)
    } else {
      break
    }
  }
  const finishFc = page.getByRole('button', { name: /完成闪卡/ })
  assert(await finishFc.isVisible().catch(() => false), '闪卡末尾出现「完成闪卡」')
  await finishFc.click()
  await page.waitForTimeout(900)

  // ② 图谱：完成或跳过
  const atlasDone = page.getByRole('button', { name: /完成图谱识记/ })
  const atlasSkip = page.getByRole('button', { name: /跳过，进入测验/ })
  if (await atlasDone.isVisible().catch(() => false)) {
    await atlasDone.click()
  } else if (await atlasSkip.isVisible().catch(() => false)) {
    await atlasSkip.click()
  }
  await page.waitForTimeout(1200)

  // ③ 测验：每题选第一个选项 / 填空写错，保证至少一道客观题答错
  const items = page.locator('.study-quiz-item')
  const itemCount = await items.count()
  assert(itemCount > 0, `测验题渲染成功（${itemCount} 题）`)
  for (let i = 0; i < itemCount; i++) {
    const item = items.nth(i)
    const opts = item.locator('.study-quiz-option')
    if (await opts.count()) {
      await opts.first().click()
    }
    const input = item.locator('input.study-quiz-item__input, textarea.study-quiz-item__textarea')
    if (await input.count()) {
      await input.first().fill('错误答案')
    }
  }
  await page.getByRole('button', { name: '提交答案' }).click()
  await page.getByText('测验结果').waitFor({ timeout: 20000 })
  await page.waitForTimeout(1200)

  const before = await page.locator('.practice-q').count()
  assert(before > 0, `提交后进入错题复测并显示题目（${before} 道）`)

  await page.locator('.study-analysis-source').first().waitFor({ timeout: 15000 }).catch(() => {})
  assert((await page.locator('.study-analysis-source').count()) > 0, '错因分析显示知识库依据')
  assert((await page.locator('.study-analysis-sources').innerText().catch(() => '')).includes('依据'), '依据区带「依据」标签')

  // ④ 刷新页面：题目必须还在
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(2500)

  const after = await page.locator('.practice-q').count()
  const textAfter = await page.locator('body').innerText()
  assert(after === before, `刷新后错题复测题目数量不变（刷新前 ${before}，刷新后 ${after}）`)
  const completeBtn = page.locator('.practice-runner > button.btn-primary')
  assert(await completeBtn.count() === 1, '刷新后仍存在复测完成按钮（未作答时禁用）')
  assert((await completeBtn.innerText()).includes('还有'), '刷新后完成按钮提示剩余题数，流程未卡死')

  // ⑤ 刷新恢复后仍能完成复测并进入「刷题巩固」
  const retestItems = page.locator('.practice-q')
  const retestCount = await retestItems.count()
  for (let i = 0; i < retestCount; i++) {
    const item = retestItems.nth(i)
    const opt = item.locator('.practice-opt').first()
    if (await opt.count()) {
      await opt.click()
    }
    const confirm = item.getByRole('button', { name: '确认作答' })
    if (await confirm.count()) {
      await confirm.click()
    }
    const textarea = item.locator('textarea.practice-q__input')
    if (await textarea.count()) {
      await textarea.fill('测试答案')
      await item.getByRole('button', { name: '对照参考答案' }).click()
    }
  }
  await page.waitForTimeout(400)
  assert((await completeBtn.innerText()).includes('完成复测'), '作答后完成按钮解锁')
  await completeBtn.click()
  await page.waitForTimeout(1200)
  const step5Text = await page.locator('body').innerText()
  assert(
    step5Text.includes('最后一步') || step5Text.includes('本单元暂无练习题'),
    '复测完成后进入第 5 步「刷题巩固」'
  )

  assert(pageErrors.length === 0, `页面无未捕获异常（${pageErrors.length}）`, pageErrors.slice(0, 2).join(' | '))

  if (after !== before) {
    console.error('刷新后页面文本:', textAfter.replace(/\n+/g, ' | ').slice(0, 500))
  }

  // ⑥ 旧版本遗留的 retest 状态（只有 step，没有复测题）不能空白卡死
  {
    const stale = await ctx.newPage()
    await stale.goto(`${BASE}/study/digestive-overview/sub-dig-02`, { waitUntil: 'networkidle' })
    await stale.evaluate(() => {
      const key = 'anatomy-flashback-progress-v2'
      const data = JSON.parse(localStorage.getItem(key) || '{}')
      data.subProgress = {
        ...(data.subProgress || {}),
        'sub-dig-02': { step: 'retest', flashcardDone: 3, quizScore: 50, errors: ['dig-q-001'] },
      }
      localStorage.setItem(key, JSON.stringify(data))
    })
    await stale.reload({ waitUntil: 'networkidle' })
    await stale.waitForTimeout(1200)

    const recover = stale.getByRole('button', { name: /重新做本节测验/ })
    assert(await recover.isVisible().catch(() => false), '旧版复测状态显示「重新做本节测验」而不是空白')
    if (await recover.isVisible().catch(() => false)) {
      await recover.click()
      await stale.waitForTimeout(800)
      const body = await stale.locator('body').innerText()
      assert(body.includes('提交答案') || body.includes('认真作答'), '重新测验回到测验步骤')
    }
    await stale.close()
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
