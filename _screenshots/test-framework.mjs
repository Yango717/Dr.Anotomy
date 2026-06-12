import { chromium } from 'playwright'
import { fileURLToPath } from 'url'
import path from 'path'

const BASE = 'http://localhost:5173'
const OUT = path.dirname(fileURLToPath(import.meta.url))
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `fw-${name}.png`), fullPage: true })
const log = (...a) => console.log('[test]', ...a)

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 480, height: 900 } })
await ctx.addInitScript(() => {
  localStorage.setItem('anatomy-flashback-username', '测试同学')
  localStorage.setItem('anatomy-flashback-introduced', 'true')
})
const page = await ctx.newPage()
page.on('pageerror', e => console.log('[page-error]', e.message))

let failed = false
const fail = (m) => { log('✗', m); failed = true }

try {
  log('open home')
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.home-chapters', { timeout: 10000 })
  await page.waitForTimeout(1500) // 等 loadUnits 合并新系统

  const titles = await page.locator('.chapter-head__title').allInnerTexts()
  log('chapters =', JSON.stringify(titles))

  // 回归：运动系统两个单元仍在
  if (!titles.includes('骨学') || !titles.includes('肌学')) fail('运动系统单元缺失（回归失败！）')
  else log('✓ 回归：骨学/肌学 仍在')

  // 扩展：模板新系统出现
  if (!titles.includes('示例单元')) fail('新系统单元未出现（扩展失败）')
  else log('✓ 扩展：示例单元 已出现')
  await shot(page, '01-home')

  if (titles.includes('示例单元')) {
    log('open 示例单元 → 第一个小节')
    // 展开"示例单元"章节
    const heads = page.locator('.chapter-head')
    const n = await heads.count()
    for (let i = 0; i < n; i++) {
      const t = await heads.nth(i).locator('.chapter-head__title').innerText()
      if (t === '示例单元') { await heads.nth(i).click(); break }
    }
    await page.waitForTimeout(400)
    const sub = page.locator('.chapter-sub').first()
    await sub.click()
    // 进入学习页，加载新系统闪卡
    await page.waitForSelector('.study-content', { timeout: 10000 })
    await page.waitForTimeout(1000)
    const hasFc = await page.locator('.study-flashcards').count()
    const bodyTxt = await page.locator('.study-content').innerText()
    log('study flashcards block =', hasFc, '| 含示例内容:', /示例/.test(bodyTxt))
    if (hasFc === 0 && !/示例/.test(bodyTxt)) fail('新系统学习页未加载到数据')
    else log('✓ 新系统学习页加载数据成功')
    await shot(page, '02-study-template')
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
