import { chromium } from 'playwright'

const BASE = 'http://localhost:5175'
const log = (...a) => console.log('[debug]', ...a)

const SUB = 'sub-01-01'
const seed = {
  subProgress: { [SUB]: { step: 'quiz', flashcardDone: 3, quizScore: null, errors: [] } },
  points: 0, streakDays: 0, lastStudyDate: null, awardedSteps: {},
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 480, height: 900 } })
await ctx.addInitScript((s) => {
  localStorage.setItem('anatomy-flashback-progress-v2', JSON.stringify(s))
  localStorage.setItem('anatomy-flashback-introduced', 'true')
}, seed)
const page = await ctx.newPage()

const errors = []
page.on('pageerror', e => { log('PAGE ERROR:', e.message); errors.push(e.message) })
page.on('console', m => { if (m.type() === 'error') log('CONSOLE ERROR:', m.text()) })

try {
  await page.goto(`${BASE}/study/bone/${SUB}`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.study-quiz', { timeout: 12000 })
  await page.waitForTimeout(800)

  log('submit blank quiz')
  await page.getByRole('button', { name: '提交答案' }).click()
  await page.waitForTimeout(2000)
  await page.waitForSelector('.study-quiz-result', { timeout: 15000 })

  const hasHeader = await page.locator('.study-quiz-result__header').count()
  const hasRunner = await page.locator('.practice-runner').count()
  const hasPerfect = await page.locator('.study-quiz-result__perfect').count()
  const bodyText = await page.locator('.study-quiz-result').innerText().catch(() => '(could not read)')

  log(`header=${hasHeader} runner=${hasRunner} perfect=${hasPerfect}`)
  log(`body (first 200 chars):`, bodyText.slice(0, 200))

  if (errors.length > 0) {
    log('ERRORS FOUND:', errors.join(' | '))
    process.exit(1)
  }

  if (hasRunner === 0 && hasPerfect === 0) {
    log('FAIL: retest section is empty')
    await page.screenshot({ path: 'D:/NEW FOR COPETITION/anatomy-flashback/_screenshots/debug-retest-fail.png', fullPage: true })
    process.exit(1)
  }

  log('OK: retest rendering is not blank')
  process.exit(0)
} catch (e) {
  log('FATAL:', e.message)
  process.exit(1)
} finally {
  await browser.close()
}
