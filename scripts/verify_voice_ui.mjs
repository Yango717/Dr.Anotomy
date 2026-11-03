// 浏览器端语音实测：TTS播放 + STT录音
import { chromium } from 'playwright'

const BASE = 'http://localhost:5173'
const browser = await chromium.launch()
const ctx = await browser.newContext({ permissions: ['microphone'] })
await ctx.addInitScript(() => {
  localStorage.setItem('anatomy-flashback-username', '演示同学')
})
const page = await ctx.newPage()
const logs = []
page.on('console', m => logs.push(`[${m.type()}] ${m.text().slice(0, 130)}`))
page.on('pageerror', e => logs.push(`[pageerror] ${String(e).slice(0, 130)}`))

await page.goto(BASE, { waitUntil: 'networkidle' })
await page.waitForTimeout(5000) // 等问候+面板自动打开

// 打开聊天面板
if (!(await page.locator('.chat-panel').isVisible({ timeout: 1500 }).catch(() => false))) {
  await page.locator('.ai-avatar').first().click({ force: true }).catch(() => {})
  await page.waitForTimeout(1000)
}

// 1) 发一条消息给妍学姐，触发AI回复 + TTS自动朗读
await page.locator('.chat-panel__input').fill('给我打个招呼吧')
await page.locator('.chat-panel__send').click()
await page.waitForTimeout(6000)

// 检查AI回复是否出现
const replyCount = await page.locator('.chat-msg--assistant').count()
console.log('AI回复消息数:', replyCount)

// 检查TTS按钮是否存在（每条AI回复都有TTSButton）
const ttsBtn = page.locator('.chat-msg--assistant .tts-btn, .chat-msg--assistant button[title*="朗读"], .chat-msg--assistant button[aria-label*="播放"]').first()
console.log('TTS按钮存在:', await ttsBtn.count() > 0)

// 点击TTS按钮播放
if (await ttsBtn.count() > 0) {
  try {
    await ttsBtn.click()
    await page.waitForTimeout(4000)
    console.log('✅ 点击TTS播放按钮（4秒后无JS报错=播放尝试正常）')
  } catch (e) { console.log('❌ TTS按钮点击异常:', e.message.slice(0, 100)) }
}

// 2) STT：点麦克风录音
const micBtn = page.locator('.chat-panel__mic').first()
if (await micBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
  try {
    await micBtn.click()
    await page.waitForTimeout(1500)
    const recording = await page.locator('text=正在录音').count()
    console.log('录音状态指示:', recording > 0 ? '✅ 已开始录音' : '❌ 未进入录音状态')
    await micBtn.click() // 停止
    await page.waitForTimeout(5000) // 等ASR返回
    const err = await page.locator('.chat-panel__voice-error').count()
    if (err > 0) {
      const errText = await page.locator('.chat-panel__voice-error').innerText()
      console.log('❌ 语音识别报错:', errText.slice(0, 120))
    } else {
      const inputVal = await page.locator('.chat-panel__input').inputValue()
      console.log(inputVal ? `✅ 识别结果填入输入框: "${inputVal.slice(0,30)}"` : 'ℹ️ 录音停止，无识别文本（麦克风无输入或未识别到语音）')
    }
  } catch (e) { console.log('❌ 麦克风操作异常:', e.message.slice(0, 100)) }
} else {
  console.log('❌ 未找到麦克风按钮')
}

console.log('\n=== 浏览器控制台日志（含错误） ===')
const errs = logs.filter(l => l.includes('error') || l.includes('Error') || l.includes('failed') || l.includes('denied') || l.includes('Permission'))
console.log(errs.length ? errs.slice(0, 8).join('\n') : '(无错误日志)')

await browser.close()
