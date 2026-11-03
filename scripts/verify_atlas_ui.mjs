// 验证图谱步骤在前端真实渲染图片
import { chromium } from 'playwright'

const BASE = 'http://localhost:5173'
const checks = [
  { path: '/study/endocrine-glands/sub-endo-01', label: '内分泌-系统组成' },
  { path: '/study/digestive-esophagus-stomach/sub-dig-07', label: '消化-食管狭窄' },
  { path: '/study/nerv-brain/sub-nerv-05', label: '神经-脑干' },
]

const browser = await chromium.launch()
const page = await browser.newPage()
page.on('console', m => { if (m.type() === 'error') console.log('  [console.error]', m.text().slice(0, 120)) })
page.on('pageerror', e => console.log('  [pageerror]', String(e).slice(0, 120)))

let pass = 0, fail = 0
for (const c of checks) {
  try {
    await page.goto(BASE + c.path, { waitUntil: 'networkidle' })
    // 可能弹姓名框
    try {
      const nameInput = page.locator('input, [contenteditable="true"]').first()
      if (await nameInput.isVisible({ timeout: 1500 })) {
        await nameInput.fill('测试')
        await page.getByRole('button').first().click().catch(() => {})
        await page.waitForTimeout(500)
      }
    } catch {}

    // 走到图谱步骤：点"下一张"直到"完成闪卡"，再点它
    let guard = 0
    while (guard++ < 20) {
      const doneBtn = page.locator('button:has-text("完成闪卡")').first()
      const contBtn = page.locator('button:has-text("继续")').first()
      const nextBtn = page.locator('button:has-text("下一张")').first()
      if (await doneBtn.isVisible({ timeout: 800 }).catch(() => false)) { await doneBtn.click(); break }
      if (await contBtn.isVisible({ timeout: 800 }).catch(() => false)) { await contBtn.click(); break }
      if (await nextBtn.isVisible({ timeout: 800 }).catch(() => false)) { await nextBtn.click(); await page.waitForTimeout(300) }
      else break
    }
    await page.waitForTimeout(1200)

    // 检查图谱步骤：找图片元素
    const img = page.locator('.study-atlas-item__image img').first()
    const hasAtlasSection = await page.locator('text=图谱闪卡').count()
    let ok = false
    if (await img.count() > 0) {
      await img.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {})
      const nw = await img.evaluate(el => (el.naturalWidth || 0))
      const src = await img.getAttribute('src')
      ok = nw > 50
      console.log(`${ok ? '✅' : '❌'} ${c.label}: img naturalWidth=${nw} src=${src?.slice(0, 60)} 图谱区块=${hasAtlasSection}`)
    } else {
      console.log(`❌ ${c.label}: 未找到图谱图片元素 (图谱区块=${hasAtlasSection})`)
    }
    ok ? pass++ : fail++
  } catch (e) {
    console.log(`❌ ${c.label}: 异常 ${String(e).slice(0, 150)}`)
    fail++
  }
}
await browser.close()
console.log(`\n结果: ${pass} 通过, ${fail} 失败`)
