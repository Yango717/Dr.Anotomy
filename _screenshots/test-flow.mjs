import { chromium } from 'playwright'
import { fileURLToPath } from 'url'
import path from 'path'

const BASE = 'http://localhost:5173'
const OUT = path.dirname(fileURLToPath(import.meta.url))
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `flow-${name}.png`), fullPage: true })
const log = (...a) => console.log('[test]', ...a)

const SUB = 'sub-01-01' // 直接落到该小节的"测验"步骤
const seed = {
  subProgress: { [SUB]: { step: 'quiz', flashcardDone: 3, quizScore: null, errors: [] } },
  points: 0, streakDays: 0, lastStudyDate: null, awardedSteps: {},
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 480, height: 900 } })
await ctx.addInitScript((s) => {
  localStorage.setItem('anatomy-flashback-progress-v2', JSON.stringify(s))
  localStorage.setItem('anatomy-flashback-username', '测试同学')
  localStorage.setItem('anatomy-flashback-introduced', 'true')
}, seed)
const page = await ctx.newPage()
page.on('pageerror', e => console.log('[page-error]', e.message))

let failed = false
const fail = (msg) => { log('✗', msg); failed = true }

try {
  log('goto study quiz step')
  await page.goto(`${BASE}/study/bone/${SUB}`, { waitUntil: 'domcontentloaded' })
  // 等测验题或闪卡回问模式出现
  await page.waitForSelector('.study-quiz', { timeout: 12000 })
  await page.waitForTimeout(1200)
  const itemCount = await page.locator('.study-quiz-item').count()
  log('quiz items =', itemCount)
  await shot(page, '01-quiz')

  log('submit BLANK (一题不做直接交)')
  await page.getByRole('button', { name: '提交答案' }).click()
  await page.waitForSelector('.study-quiz-result__header', { timeout: 12000 })
  await page.waitForTimeout(600)
  const headerTxt = await page.locator('.study-quiz-result__header').innerText()
  log('result header =', headerTxt.replace(/\n/g, ' '))

  // Bug1 断言：空白交卷不应判全对
  const m = headerTxt.match(/(\d+)\s*\/\s*(\d+)/)
  if (m) {
    const [c, t] = [parseInt(m[1]), parseInt(m[2])]
    if (t > 0 && c === t) fail(`空白交卷仍判全对 ${c}/${t}`)
    else log('✓ Bug1 空白交卷未判全对：', `${c}/${t}`)
  } else {
    log('! 无法解析得分，header=', headerTxt)
  }

  // Bug2 断言：错题复测应出现可交互练习
  const hasRunner = await page.locator('.practice-runner').count()
  await shot(page, '02-retest')
  if (itemCount > 0 && hasRunner === 0) fail('错题复测未出现交互练习 PracticeRunner')
  else log('✓ Bug2 复测交互存在 (runner=' + hasRunner + ')')

  // 作答复测的每一题以解锁"完成复测"
  if (hasRunner > 0) {
    const cards = await page.locator('.practice-runner .practice-q').count()
    log('retest questions =', cards)
    for (let i = 0; i < cards; i++) {
      const card = page.locator('.practice-runner .practice-q').nth(i)
      const opts = await card.locator('.practice-opt').count()
      if (opts > 0) {
        await card.locator('.practice-opt').first().click()
        // 多选：若仍有"确认作答"按钮则点击
        const confirm = card.getByRole('button', { name: '确认作答' })
        if (await confirm.count()) await confirm.click().catch(() => {})
      } else {
        // 填空/主观：对照参考答案
        const ref = card.getByRole('button', { name: '对照参考答案' })
        if (await ref.count()) await ref.click().catch(() => {})
      }
      await page.waitForTimeout(120)
    }
    await page.waitForTimeout(400)
    await shot(page, '03-retest-answered')
    // 完成按钮应可用
    const completeBtn = page.locator('.practice-runner button.btn-primary')
    const disabled = await completeBtn.isDisabled()
    if (disabled) fail('全部作答后"完成复测"仍不可点')
    else log('✓ 复测完成按钮已解锁')
    await completeBtn.click()
  }

  // Bug3 断言：刷题巩固应给真题（或回退闪卡）
  await page.waitForTimeout(800)
  await page.waitForSelector('.study-drill', { timeout: 8000 })
  const drillRunner = await page.locator('.study-drill .practice-runner').count()
  const drillCards = await page.locator('.study-drill .study-drill-card').count()
  log(`drill: practice-runner=${drillRunner} fallback-flashcards=${drillCards}`)
  if (drillRunner === 0 && drillCards === 0) fail('刷题巩固既无题也无闪卡')
  else log('✓ Bug3 刷题巩固有内容')
  await shot(page, '04-drill')

  log('done')
} catch (e) {
  log('FATAL:', e.message)
  await shot(page, '99-fatal').catch(() => {})
  failed = true
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
