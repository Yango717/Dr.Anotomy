import { chromium } from 'playwright'
import { fileURLToPath } from 'url'
import path from 'path'

const BASE = 'http://localhost:5173'
const OUT = path.dirname(fileURLToPath(import.meta.url))
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `agroup-${name}.png`) })
const log = (...a) => console.log('[test]', ...a)

// 今日日期 YYYY-MM-DD
const d = new Date()
const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// 注入种子进度，让画像页有真实数据可视化
const seed = {
  subProgress: {
    'sub-01-01': { step: 'complete', flashcardDone: 3, quizScore: 92, errors: [] },
    'sub-01-02': { step: 'complete', flashcardDone: 3, quizScore: 78, errors: [] },
    'sub-01-03': { step: 'complete', flashcardDone: 3, quizScore: 65, errors: [] },
    'sub-01-05': { step: 'complete', flashcardDone: 3, quizScore: 88, errors: [] },
    'sub-01-25': { step: 'quiz', flashcardDone: 2, quizScore: 50, errors: [] },
    'sub-01-26': { step: 'atlas', flashcardDone: 2, quizScore: null, errors: [] },
    'sub-02-01': { step: 'complete', flashcardDone: 3, quizScore: 95, errors: [] },
    'sub-02-05': { step: 'complete', flashcardDone: 3, quizScore: 70, errors: [] },
  },
  points: 160,
  streakDays: 5,
  lastStudyDate: today,
  todayStats: { unitsCompleted: 2, quizzesTaken: 2, correctRate: 85, completedIds: ['sub-01-01', 'sub-01-02'], scores: [92, 78] },
  awardedSteps: {},
  dailyPlan: null,
  aiSuggestion: '继续保持哦～',
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 480, height: 900 } })
await ctx.addInitScript((seedData) => {
  localStorage.setItem('anatomy-flashback-progress-v2', JSON.stringify(seedData))
  localStorage.removeItem('anatomy-flashback-username')   // 触发名字弹窗
  localStorage.removeItem('anatomy-flashback-introduced') // 首次访问
}, seed)
const page = await ctx.newPage()
page.on('pageerror', e => console.log('[page-error]', e.message))

let failed = false
try {
  log('open home (expect name modal)')
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.name-modal', { timeout: 8000 })
  await page.waitForTimeout(400)
  await shot(page, '01-name-modal')
  log('name modal shown ✓')

  log('submit name')
  await page.locator('.name-modal__input').fill('晓明')
  await page.locator('.name-modal__actions .btn-primary').click()
  await page.waitForSelector('.name-modal', { state: 'detached', timeout: 5000 })

  // 校验首页统计
  await page.waitForSelector('.home-stats', { timeout: 5000 })
  await page.waitForTimeout(500)
  const streak = await page.locator('.home-stat').nth(0).locator('.home-stat__value').textContent()
  const pts = await page.locator('.home-stat').nth(1).locator('.home-stat__value').textContent()
  log('home streak/points =', streak, '/', pts)
  if (streak?.trim() !== '5' || pts?.trim() !== '160') { log('WARN unexpected stats'); failed = true }
  const title = await page.locator('.home-section-title').first().textContent()
  log('home title =', title)
  await shot(page, '02-home-stats')

  log('go portrait')
  await page.goto(BASE + '/portrait', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.portrait-kpis', { timeout: 6000 })
  await page.waitForTimeout(600)
  const bars = await page.locator('.chart-bar').count()
  const tags = await page.locator('.heat-tag').count()
  const tl = await page.locator('.timeline__item').count()
  log(`portrait: bars=${bars} heat-tags=${tags} timeline=${tl}`)
  if (bars < 1 || tl < 1) { log('WARN portrait viz missing'); failed = true }
  await page.evaluate(() => window.scrollTo(0, 0))
  await shot(page, '03-portrait-top')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.waitForTimeout(400)
  await shot(page, '04-portrait-bottom')
  log('portrait rendered ✓')

  log('done')
} catch (e) {
  log('FATAL:', e.message)
  await shot(page, '99-fatal').catch(() => {})
  failed = true
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
