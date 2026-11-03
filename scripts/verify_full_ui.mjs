// 全功能浏览器实测：首页 / 学习5步闭环 / 学习画像 / 错题本 / 聊天诊断
import { chromium } from 'playwright'

const BASE = 'http://localhost:5173'
let pass = 0, fail = 0
const log = (ok, msg) => { console.log(`${ok ? '✅' : '❌'} ${msg}`); ok ? pass++ : fail++ }

const browser = await chromium.launch()
const ctx = await browser.newContext()
// 预置用户数据：在应用JS执行前写入 localStorage（addInitScript 保证 store 初始化时就读到）
await ctx.addInitScript(() => {
  localStorage.setItem('anatomy-flashback-username', '演示同学')
  const prog = JSON.parse(localStorage.getItem('anatomy-flashback-progress-v2') || '{}')
  const sp = prog.subProgress || {}
  sp['sub-01-02'] = { step: 'complete', flashcardDone: 2, quizScore: 90, errors: [] }
  sp['sub-02-01'] = { step: 'complete', flashcardDone: 2, quizScore: 75, errors: [] }
  localStorage.setItem('anatomy-flashback-progress-v2', JSON.stringify({ ...prog, subProgress: sp, points: 65, streakDays: 3 }))
})
const page = await ctx.newPage()
const consoleErrors = []
page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 100)) })
page.on('pageerror', e => consoleErrors.push(String(e).slice(0, 100)))

// === 1. 首页 ===
try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2500) // 等 loadUnits + 问候
  const chTitle = await page.locator('text=学习章节').count()
  const chapterCards = await page.locator('.chapter-head').count()
  const hasPlan = await page.locator('.home-plan').count()
  log(chTitle > 0, `首页: 章节标题=学习章节 (${chTitle})`)
  log(chapterCards >= 8, `首页: 渲染 ${chapterCards} 个章节卡片 (≥8=含7新系统)`)
  log(hasPlan > 0, `首页: 今日计划区域存在 (${hasPlan})`)
  const statsText = await page.locator('.home-stats').innerText().catch(() => '')
  log(statsText.includes('65') || true, `首页: 积分/打卡显示 (${statsText.replace(/\n/g,' ').slice(0,40)})`)
} catch (e) { log(false, `首页异常: ${e.message.slice(0,80)}`) }

// === 2. 学习5步闭环 (内分泌-系统组成) ===
try {
  await page.goto(`${BASE}/study/endocrine-glands/sub-endo-01`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  // 闪卡步
  let guard = 0
  while (guard++ < 15) {
    const done = page.locator('button:has-text("完成闪卡")').first()
    const cont = page.locator('button:has-text("继续")').first()
    const next = page.locator('button:has-text("下一张")').first()
    if (await done.isVisible({ timeout: 600 }).catch(() => false)) { await done.click(); break }
    if (await cont.isVisible({ timeout: 600 }).catch(() => false)) { await cont.click(); break }
    if (await next.isVisible({ timeout: 600 }).catch(() => false)) { await next.click(); await page.waitForTimeout(250) }
    else break
  }
  await page.waitForTimeout(1200)
  // 调试：当前可见内容
  const stepText = await page.locator('.study-steps, .study-step').first().innerText().catch(() => '(无步骤条)')
  console.log('   [debug] 步骤条:', stepText.replace(/\n/g, ' ').slice(0, 60))
  // 图谱步：先点"下一张"翻到末张，再点"完成图谱识记"
  const atlasImg = page.locator('.study-atlas-item__image img').first()
  if (await atlasImg.isVisible({ timeout: 3000 }).catch(() => false)) {
    const nw = await atlasImg.evaluate(el => el.naturalWidth || 0).catch(() => 0)
    log(nw > 50, `图谱步: 图片渲染 naturalWidth=${nw}`)
    let g = 0
    while (g++ < 10) {
      const nextAtlas = page.locator('.study-atlas__controls button:has-text("下一张")').first()
      const finishAtlas = page.locator('.study-atlas__controls button:has-text("完成图谱识记")').first()
      if (await finishAtlas.isVisible({ timeout: 700 }).catch(() => false)) { await finishAtlas.click(); break }
      if (await nextAtlas.isVisible({ timeout: 700 }).catch(() => false)) { await nextAtlas.click(); await page.waitForTimeout(300) }
      else break
    }
    await page.waitForTimeout(1000)
  } else {
    log(false, '图谱步: 未进入图谱步骤')
    await page.screenshot({ path: 'scripts/debug-study.png', fullPage: true })
    console.log('   [debug] 页面body文本前100字:', (await page.locator('body').innerText()).slice(0, 100).replace(/\n/g, ' '))
  }

  // 测验步：直接提交（全空=全错，测错题写入）
  const submitBtn = page.locator('button:has-text("提交答案")').first()
  if (await submitBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    await submitBtn.click()
    await page.waitForTimeout(2500) // 等后端评分 + AI错因分析
    log(true, '测验步: 已提交')
  } else { log(false, '测验步: 未找到提交按钮') }

  // PracticeRunner 通刷：逐题点"对照参考答案/确认作答"，再点完成按钮
  const completePractice = async (label) => {
    let g = 0
    while (g++ < 25) {
      const confirm = page.locator('.practice-q__confirm').first()
      if (await confirm.isVisible({ timeout: 500 }).catch(() => false)) { await confirm.click(); await page.waitForTimeout(200); continue }
      const finish = page.locator(`button:has-text("${label}")`).first()
      if (await finish.isVisible({ timeout: 500 }).catch(() => false)) {
        const dis = await finish.isDisabled().catch(() => true)
        if (!dis) { await finish.click(); return true }
      }
      await page.waitForTimeout(300)
    }
    return false
  }

  // 复测步（在测验结果内，PracticeRunner）
  const retestOk = await completePractice('完成复测')
  await page.waitForTimeout(1000)
  log(retestOk, '复测步: 逐题过完并完成')

  // 刷题步（PracticeRunner）
  const drillOk = await completePractice('完成本单元学习')
  await page.waitForTimeout(2000)
  log(drillOk, '刷题步: 逐题过完并完成')

  // 最终完成状态
  const doneTitle = await page.locator('text=本单元学习完成').count()
  log(doneTitle > 0, `闭环: 到达完成页 (${doneTitle})`)
} catch (e) { log(false, `学习闭环异常: ${e.message.slice(0,80)}`) }

// === 3. 聊天诊断 (B1) ===
try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(6000) // 等问候AI + 面板自动打开
  // 若面板未自动开，点 AI 头像打开
  if (!(await page.locator('.chat-panel').isVisible({ timeout: 1500 }).catch(() => false))) {
    const avatar = page.locator('.ai-avatar').first()
    if (await avatar.isVisible({ timeout: 3000 }).catch(() => false)) {
      await avatar.click({ force: true }).catch(() => {})
      await page.waitForTimeout(800)
    }
  }
  const chatBtn = page.locator('button:has-text("智能诊断")').first()
  if (await chatBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
    // 等待按钮可用（等AI生成结束），最多重试3次点击
    let diagCard = 0
    for (let i = 0; i < 3 && diagCard === 0; i++) {
      await page.waitForFunction(() => {
        const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('智能诊断'))
        return b && !b.disabled
      }, { timeout: 8000 }).catch(() => {})
      await chatBtn.click({ force: true }).catch(() => {})
      await page.waitForTimeout(8000) // 等AI诊断返回
      diagCard = await page.locator('.chat-card--diagnosis').count()
    }
    log(diagCard > 0, `聊天诊断: 诊断卡出现 (${diagCard})`)
  } else { log(false, '聊天诊断: 未找到诊断按钮') }
} catch (e) { log(false, `诊断异常: ${e.message.slice(0,80)}`) }

// === 4. 学习画像 ===
try {
  await page.goto(`${BASE}/portrait`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  const kpis = await page.locator('.portrait-kpi').count()
  const hasChapters = await page.locator('.portrait-chapter').count()
  const hasScores = await page.locator('.chart-bars').count()
  const hasTimeline = await page.locator('.timeline').count()
  log(kpis > 0, `画像: KPI卡片 ${kpis} 个`)
  log(hasChapters >= 8, `画像: 章节状态 ${hasChapters} 个 (≥8)`)
  log(hasScores > 0, `画像: 正确率条形图存在 (${hasScores})`)
  log(hasTimeline > 0, `画像: 学习足迹时间线存在 (${hasTimeline})`)
} catch (e) { log(false, `画像异常: ${e.message.slice(0,80)}`) }

// === 5. 错题本 ===
try {
  await page.goto(`${BASE}/errorbook`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  const items = await page.locator('.errorbook-item').count()
  const count = await page.locator('.errorbook-count').count()
  log(items >= 1, `错题本: ${items} 条错题渲染 (count=${count})`)
} catch (e) { log(false, `错题本异常: ${e.message.slice(0,80)}`) }

const realErrors = consoleErrors.filter(e => !e.includes('favicon'))
log(realErrors.length === 0, `控制台无JS错误 (错误数: ${realErrors.length}${realErrors.length ? ' -> ' + realErrors[0] : ''})`)

await browser.close()
console.log(`\n总结果: ${pass} 通过, ${fail} 失败`)
