import { chromium } from 'playwright'
import { fileURLToPath } from 'url'
import path from 'path'

const BASE = 'http://localhost:5173'
const OUT = path.dirname(fileURLToPath(import.meta.url))
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `bgroup-${name}.png`) })
const log = (...a) => console.log('[test]', ...a)

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 480, height: 900 } })
// 标记已介绍，避免首屏自动弹聊天 + 阻塞在问候语 DeepSeek 请求
await ctx.addInitScript(() => {
  localStorage.setItem('anatomy-flashback-introduced', 'true')
})
const page = await ctx.newPage()
page.on('console', m => { if (m.type() === 'error') console.log('[browser-error]', m.text()) })
page.on('pageerror', e => console.log('[page-error]', e.message))

let failed = false
try {
  log('open home')
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForTimeout(800)
  await shot(page, '01-home')

  log('open chat via avatar')
  await page.locator('.ai-avatar').click({ force: true })
  await page.waitForSelector('.chat-panel', { timeout: 8000 })
  await page.waitForTimeout(1500) // 等 B4 主动提醒可能出现
  await shot(page, '02-chat-open')

  // 检查快捷动作栏
  const chips = await page.locator('.chat-action-chip').count()
  log('quick-action chips:', chips)

  log('click 智能诊断')
  await page.locator('.chat-action-chip', { hasText: '智能诊断' }).click()
  try {
    await page.waitForSelector('.chat-card--diagnosis', { timeout: 40000 })
    await page.waitForTimeout(800)
    await shot(page, '03-diagnosis')
    log('diagnosis card rendered ✓')
  } catch (e) {
    log('diagnosis card NOT rendered:', e.message)
    await shot(page, '03-diagnosis-fail')
    failed = true
  }

  log('click 出题练习')
  await page.locator('.chat-action-chip', { hasText: '出题练习' }).click()
  try {
    await page.waitForSelector('.chat-card--quiz', { timeout: 45000 })
    await page.waitForTimeout(800)
    await shot(page, '04-quiz')
    log('quiz card rendered ✓')

    // 答第一题第一个选项
    const firstOpt = page.locator('.chat-card--quiz .quiz-opt').first()
    await firstOpt.click()
    await page.waitForSelector('.quiz-q__feedback', { timeout: 5000 })
    await page.waitForTimeout(500)
    await shot(page, '05-quiz-answered')
    log('quiz interaction ✓')
  } catch (e) {
    log('quiz card issue:', e.message)
    await shot(page, '04-quiz-fail')
    failed = true
  }

  log('done')
} catch (e) {
  log('FATAL:', e.message)
  await shot(page, '99-fatal').catch(() => {})
  failed = true
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
