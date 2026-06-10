/**
 * DeepSeek AI 服务
 * 封装 DeepSeek API 调用，支持流式/非流式
 */

const DEEPSEEK_API = 'https://api.deepseek.com/v1/chat/completions'
const MODEL = 'deepseek-chat'

/**
 * 调用 DeepSeek 对话 API
 * @param {Array} messages - [{ role, content }]
 * @param {Object} options - { system, temperature, maxTokens }
 */
export async function chatWithAI(messages, options = {}) {
  const apiKey = process.env.DEEPSEEK_API_KEY
  if (!apiKey) {
    return { reply: '⚠️ 未配置 DEEPSEEK_API_KEY 环境变量，AI 功能暂不可用。' }
  }

  const systemMessage = options.system || `你是"妍学姐"，一位解剖学研究生，同时也是学弟学妹的AI学习导师。

【你的身份】
- 你在骨学和肌学方面有扎实的基础，善于用简洁易懂的方式讲解
- 语气专业、温和、耐心，像一位靠谱的学姐
- 保持学术语境下的严谨和规范

【回答规则】
1. 用准确的解剖学术语，必要时用类比帮助理解
2. 结合临床意义：骨折好发部位、手术入路、体表标志
3. 提供记忆技巧和口诀——比如"胸骨角平对第2肋"
4. 学生答错时先肯定思路再纠正："思路不错，但注意..."
5. 回答简洁，一般不超过3-4句话
6. 保持专业用词，不使用过于亲昵的称呼`

  try {
    const res = await fetch(DEEPSEEK_API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: 'system', content: systemMessage },
          ...messages,
        ],
        temperature: options.temperature ?? 0.7,
        max_tokens: options.maxTokens ?? 1024,
      }),
    })

    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      console.error('DeepSeek API error:', err)
      return { reply: '抱歉，AI 服务暂时出错，请稍后再试。' }
    }

    const data = await res.json()
    const reply = data.choices?.[0]?.message?.content || '抱歉，我没有生成有效回复。'
    return { reply }
  } catch (err) {
    console.error('DeepSeek request failed:', err)
    return { reply: '网络请求失败，请检查网络连接。' }
  }
}

/**
 * 基于学习数据生成学习建议
 */
export async function generateSuggestion(chapterName, contextHint) {
  const prompt = `你是一位解剖学导师"妍学姐"。${contextHint}请用一句温暖简短的话给正在学习「${chapterName}」的学生下一步学习建议（不超过50字，语气亲切鼓励）。`

  const result = await chatWithAI(
    [{ role: 'user', content: prompt }],
    { maxTokens: 100, temperature: 0.8 }
  )
  return result.reply
}

/**
 * 分析错题原因
 */
export async function analyzeErrors(unitId, wrongAttempts) {
  const wrongList = wrongAttempts.map(a =>
    `题目：${a.question}\n学生答案：${a.userAnswer || a.user_answer || '未作答'}\n正确答案：${a.correctAnswer || a.correct_answer || ''}`
  ).join('\n\n')

  const system = `你是解剖学AI导师，专精错因分析。请分析学生的错误模式，给出：
1. 错误类型分类（概念混淆/细节遗漏/记忆偏差/理解不足）
2. 具体原因分析
3. 针对性记忆方法或口诀
保持简洁，每个错题不超过3句话。`

  const result = await chatWithAI(
    [{ role: 'user', content: `请分析以下错题：\n\n${wrongList}` }],
    { system, maxTokens: 512 }
  )
  return result.reply
}
