/**
 * 教师学情看板端到端检查（Playwright）
 * 自己拉起已构建的单服务（临时数据库），验证 /teacher 登录 → 总览 → 学生详情。
 * 前置：已执行 npm run build 生成 client/dist
 * 运行：node scripts/teacher.e2e.mjs
 */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
if (!fs.existsSync(path.join(ROOT, 'client', 'dist', 'index.html'))) {
  console.error('未找到 client/dist/index.html，请先执行 npm run build 生成前端构建产物')
  process.exit(1)
}
const PASSWORD = 'e2e-teacher-secret'
const port = 4400 + Math.floor(Math.random() * 300)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anatomy-teacher-e2e-'))

const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(port), DB_PATH: path.join(dir, 'e2e.db'), TEACHER_PASSWORD: PASSWORD },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let logs = ''
let spawnError = ''
child.stdout.on('data', (d) => { logs += d })
child.stderr.on('data', (d) => { logs += d })
child.on('error', (err) => { spawnError = String(err) })

const base = `http://127.0.0.1:${port}`
let failed = 0
function check(cond, msg, extra = '') {
  if (cond) console.log(`PASS  ${msg}`)
  else { failed++; console.error(`FAIL  ${msg}${extra ? ` — ${extra}` : ''}`) }
}

async function waitReady() {
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    if (spawnError) throw new Error(`服务启动失败：${spawnError}\n${logs}`)
    if (child.exitCode !== null) throw new Error(`服务启动失败：\n${logs}`)
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) return
    } catch { /* 等待启动 */ }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`服务启动超时：\n${logs}`)
}

let browser
try {
  await waitReady()

  // 造数据：张三答错一份测验，李四只上报名字
  const learnerA = `e2e-a-${Date.now()}`
  const learnerB = `e2e-b-${Date.now()}`
  const profile = (id, name) => fetch(`${base}/api/learner/profile`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Learner-Id': id },
    body: JSON.stringify({ name }),
  })
  const resA = await profile(learnerA, '张三')
  const resB = await profile(learnerB, '李四')
  check(resA.ok && resB.ok, '接口造数据：上报两名学生姓名')

  const quizRes = await fetch(
    `${base}/api/quiz/digestive-overview?subsection=${encodeURIComponent('消化系统总论')}&subId=sub-dig-01`,
    { headers: { 'X-Learner-Id': learnerA } },
  )
  const quiz = await quizRes.json()
  const answers = {}
  for (const q of quiz.questions) answers[q.id] = 'WRONG_ANSWER'
  const submitRes = await fetch(`${base}/api/quiz/digestive-overview/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Learner-Id': learnerA },
    body: JSON.stringify({ answers, questionIds: quiz.questions.map((q) => q.id) }),
  })
  check(submitRes.ok, '接口造数据：张三提交全错测验')

  const progressRes = await fetch(`${base}/api/learner/progress`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Learner-Id': learnerA },
    body: JSON.stringify({
      items: [
        { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 100 },
        { id: 'sub-dig-01', step: 'atlas', flashcardDone: 6, quizScore: null },
      ],
      streakDays: 3,
      lastStudyDate: '2027-01-01',
      points: 120,
    }),
  })
  check(progressRes.ok, '接口造数据：张三上报学习进度')

  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(String(e)))

  // 无效 token 应先回到口令界面
  await page.goto(`${base}/teacher`, { waitUntil: 'networkidle' })
  await page.evaluate(() => sessionStorage.setItem('anatomy-flashback-teacher-token', 'bogus-token'))
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.teacher-login__card')
  check(await page.locator('.teacher-login__card').isVisible(), '无效 token 回到口令界面')

  await page.fill('.teacher-login__input', 'wrong-password')
  await page.click('.teacher-btn--primary')
  await page.waitForSelector('.teacher-login__error')
  check((await page.textContent('.teacher-login__error')).includes('不正确'), '错误口令给出提示')

  await page.fill('.teacher-login__input', PASSWORD)
  await page.click('.teacher-btn--primary')
  await page.waitForSelector('.teacher-table')
  const tableText = await page.textContent('.teacher-table')
  check(tableText.includes('张三'), '总览表格显示学生张三')
  check(tableText.includes('李四'), '总览表格显示学生李四')
  check((await page.locator('.teacher-summary').textContent()).includes('学生数'), '汇总卡片显示')
  const zhangCells = page.locator('.teacher-table tbody tr', { hasText: '张三' }).locator('td')
  const liCells = page.locator('.teacher-table tbody tr', { hasText: '李四' }).locator('td')
  const zhangProgress = (await zhangCells.nth(1).textContent()).trim()
  const zhangCurrent = (await zhangCells.nth(2).textContent()).trim()
  const zhangAccuracy = (await zhangCells.nth(4).textContent()).trim()
  const liProgress = (await liCells.nth(1).textContent()).trim()
  const liCurrent = (await liCells.nth(2).textContent()).trim()
  const liAccuracy = (await liCells.nth(4).textContent()).trim()

  check(zhangProgress === '1/137 · 1%', '张三学习进度显示 1/137 · 1%', zhangProgress)
  check(zhangCurrent.includes('消化系统的组成与功能') && zhangCurrent.includes('图谱闪卡'), '张三当前学习显示小节与步骤', zhangCurrent)
  check(zhangAccuracy === '0%', '张三正确率显示 0%（答题数据已汇总）', zhangAccuracy)
  check(liProgress === '0/137 · 0%', '李四学习进度显示 0/137 · 0%', liProgress)
  check(liCurrent === '—', '李四当前学习显示占位符', liCurrent)
  check(liAccuracy === '—', '李四正确率显示占位符（无答题记录）', liAccuracy)

  fs.mkdirSync(path.join(ROOT, '_screenshots'), { recursive: true })
  await page.screenshot({ path: path.join(ROOT, '_screenshots', 'teacher-e2e-overview.png'), fullPage: true })

  await page.locator('.teacher-table tbody tr', { hasText: '张三' }).click()
  await page.waitForSelector('.teacher-detail-head')
  const detailText = await page.textContent('.teacher-page')
  check(detailText.includes('各小节掌握情况'), '进入学生详情')
  check(detailText.includes('错题明细'), '详情包含错题明细')
  check(detailText.includes('最近答题记录'), '详情包含答题记录')
  check(detailText.includes('错题明细（') && !detailText.includes('错题明细（0）'), '详情错题明细数量非零')
  check(!detailText.includes('暂无错题'), '张三详情无空错题状态')
  check(!detailText.includes('还没有答题记录'), '张三详情无空进度状态')
  check(detailText.includes('错误'), '最近答题记录显示错误状态')
  const progressSection = page.locator('.teacher-section').filter({ has: page.locator('h3.teacher-section__title', { hasText: '学习进度' }) })
  const progressText = (await progressSection.textContent()).replace(/\s+/g, ' ')
  check(progressText.includes('已完成 1/137（1%）'), '详情学习进度显示已完成 1/137（1%）', progressText.slice(0, 80))
  check(progressText.includes('连续学习 3 天'), '详情显示连续学习 3 天')
  check(progressText.includes('积分 120'), '详情显示积分 120')

  const currentText = (await page.locator('.teacher-current').textContent()).replace(/\s+/g, ' ')
  check(currentText.includes('当前正在学') && currentText.includes('消化系统的组成与功能') && currentText.includes('图谱闪卡'), '详情当前正在学卡片显示小节与步骤', currentText)

  const boneUnitText = (await progressSection.locator('.teacher-unit', { hasText: '骨学' }).textContent()).replace(/\s+/g, ' ')
  check(boneUnitText.includes('1/31 · 3%'), '详情显示内置骨学单元进度 1/31 · 3%', boneUnitText.slice(0, 60))
  const digUnitText = (await progressSection.locator('.teacher-unit', { hasText: '消化系统总论' }).textContent()).replace(/\s+/g, ' ')
  check(digUnitText.includes('0/6 · 0%'), '详情显示消化系统总论单元进度 0/6 · 0%', digUnitText.slice(0, 60))

  const boneSubText = (await progressSection.locator('.teacher-subrow', { hasText: '骨的分类' }).textContent()).replace(/\s+/g, ' ')
  check(boneSubText.includes('已完成') && boneSubText.includes('闪卡 5') && boneSubText.includes('测验 100%'), '详情骨的分类行显示已完成徽章/闪卡/测验', boneSubText)
  const digSubText = (await progressSection.locator('.teacher-subrow', { hasText: '消化系统的组成与功能' }).textContent()).replace(/\s+/g, ' ')
  check(digSubText.includes('图谱闪卡') && digSubText.includes('闪卡 6') && digSubText.includes('测验 —'), '详情消化系统的组成与功能行显示图谱闪卡/闪卡/测验占位', digSubText)
  await page.screenshot({ path: path.join(ROOT, '_screenshots', 'teacher-e2e-detail.png'), fullPage: true })

  // 返回列表，查看只有姓名的李四（空状态）
  await page.locator('.teacher-topbar button', { hasText: '返回学生列表' }).click()
  await page.waitForSelector('.teacher-table')
  await page.locator('.teacher-table tbody tr', { hasText: '李四' }).click()
  await page.waitForSelector('.teacher-detail-head')
  const emptyDetailText = await page.textContent('.teacher-page')
  check(emptyDetailText.includes('还没有答题记录'), '李四详情显示答题空状态')
  check(emptyDetailText.includes('暂无错题'), '李四详情显示错题空状态')
  check(emptyDetailText.includes('暂无答题记录'), '李四详情显示最近答题空状态')
  check(emptyDetailText.includes('还没有学习进度'), '李四详情显示学习进度空状态')

  // 退出回到口令界面
  await page.locator('.teacher-topbar button', { hasText: '退出' }).click()
  await page.waitForSelector('.teacher-login__card')
  check(await page.locator('.teacher-login__card').isVisible(), '退出后回到口令界面')

  check(pageErrors.length === 0, '页面无 JS 报错', pageErrors.join('; '))

  await page.screenshot({ path: path.join(ROOT, '_screenshots', 'teacher-e2e.png'), fullPage: true })
} catch (err) {
  failed++
  console.error('FAIL  运行异常 —', err.message)
} finally {
  try { if (browser) await browser.close() } catch { /* 忽略 */ }
  try {
    child.kill()
    if (child.exitCode === null) {
      await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))])
    }
  } catch { /* 忽略 */ }
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  } catch { /* 忽略 */ }
}

if (failed) {
  console.error(`\n${failed} 项失败`)
  process.exitCode = 1
} else {
  console.log('\n全部通过')
}
