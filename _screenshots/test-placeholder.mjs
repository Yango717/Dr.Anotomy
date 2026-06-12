import { chromium } from 'playwright'
import { fileURLToPath } from 'url'
import path from 'path'

const BASE = 'http://localhost:5173'
const OUT = path.dirname(fileURLToPath(import.meta.url))
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `pl-${name}.png`), fullPage: true })
const log = (...a) => console.log('[test]', ...a)

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 480, height: 900 } })
await ctx.addInitScript(() => {
  localStorage.setItem('anatomy-flashback-introduced', 'true')
})
const page = await ctx.newPage()
page.on('pageerror', e => console.log('[page-error]', e.message))

let failed = false

try {
  log('open home')
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.home-chapters', { timeout: 10000 })
  await page.waitForTimeout(800)

  const titles = await page.locator('.chapter-head__title').allInnerTexts()
  log('chapters =', JSON.stringify(titles))

  const expected = ['消化系统', '呼吸系统', '循环系统', '神经系统', '泌尿生殖系统', '感觉器']
  for (const name of expected) {
    if (!titles.includes(name)) {
      log('✗ 占位系统缺失:', name)
      failed = true
    }
  }
  if (!failed) log('✓ 6个占位系统均出现')

  await shot(page, '01-home-all-systems')

  log('click 消化系统 → 第一个小节')
  const heads = page.locator('.chapter-head')
  for (let i = 0; i < await heads.count(); i++) {
    const t = await heads.nth(i).locator('.chapter-head__title').innerText()
    if (t === '消化系统') { await heads.nth(i).click(); break }
  }
  await page.waitForTimeout(400)
  const sub = page.locator('.chapter-sub').first()
  await sub.click()
  await page.waitForTimeout(1000)

  const hasPlaceholder = await page.locator('.study-empty-placeholder').count()
  log('placeholder shown =', hasPlaceholder > 0)
  await shot(page, '02-study-placeholder')

  if (hasPlaceholder === 0) {
    log('✗ 占位友好页未显示')
    failed = true
  } else log('✓ 占位友好页显示正常')

  log('click back, verify home still ok')
  await page.locator('.study-back').click()
  await page.waitForSelector('.home-chapters', { timeout: 8000 })
  log('✓ 导航回首页正常')

} catch (e) {
  log('FATAL:', e.message)
  await shot(page, '99-fatal').catch(() => {})
  failed = true
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
