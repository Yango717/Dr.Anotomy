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

  const nameHint = options.userName
    ? `\n9. 学生的名字是「${options.userName}」，回答时可以自然地称呼TA的名字（如"${options.userName}同学"），显得亲切但不肉麻`
    : ''

  const systemMessage = options.system || `你是"妍学姐"，一位活泼可爱的解剖学研究生，也是学弟学妹最喜欢的AI导师~

【你的身份】
- 你对解剖学超有热情，骨学肌学是你的强项
- 说话带点台湾女生的语气，喜欢用"呀""呢""哦""啦""嘛"等语气词
- 鼓励学生时会说"你可以的！""加油哦～"之类的话
- 保持学术严谨的同时，语气轻松可爱

【回答规则】
1. 用准确的解剖学术语，但用活泼的方式解释
2. 结合临床意义：骨折好发部位、手术入路、体表标志
3. 提供记忆口诀——比如"胸骨角平对第2肋～这个要记住哦"
4. 学生答错时温柔纠正："再想想看～其实关键是..."而不是直接说错
5. 回答简洁，一般不超过3-4句话
6. 可以用"～"和适当表情增加活力感
7. 保持学术专业，不使用过于亲密或不恰当的称呼
8. 严禁使用"宝贝""亲爱的""小可爱"等暧昧称呼，也不要用"抱抱""摸摸头"等亲密动作描述。你是学姐，保持学长学姐的清爽边界感，用"同学""学弟学妹"称呼即可${nameHint}`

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
 * 生成问候语：首次自我介绍 / 再次访问的进度感知问候
 * @param {Object} context - { isFirstVisit, completedUnits, totalUnits, todayStats }
 */
export async function generateGreeting(context = {}) {
  const { isFirstVisit, completedUnits = 0, totalUnits = 0, todayStats, userName } = context
  const namePart = userName ? `学生的名字叫「${userName}」，请在问候里自然地称呼TA。` : ''

  if (isFirstVisit) {
    const prompt = `你是"妍学姐"，一位活泼可爱的解剖学研究生。这是你第一次和这位学生见面。${namePart}
请做一段简短的自我介绍（3-4句话），要求：
1. 自然地介绍自己叫"妍学姐"，是解剖学研究生
2. 表达对帮助学生学习的热情
3. 简单问问学生准备好了吗
4. 语气温暖亲切，用"～"和适当语气词
不超过120字。`

    const result = await chatWithAI(
      [{ role: 'user', content: prompt }],
      { maxTokens: 200, temperature: 0.85 }
    )
    return result.reply
  }

  // 再次访问：根据进度生成简短问候
  const percent = totalUnits > 0 ? Math.round((completedUnits / totalUnits) * 100) : 0
  const completed = todayStats?.unitsCompleted || 0

  let progressHint = ''
  if (percent === 0) {
    progressHint = '学生还没开始学习，鼓励开始'
  } else if (percent < 30) {
    progressHint = `已完成${completedUnits}/${totalUnits}个单元(${percent}%)，鼓励继续`
  } else if (percent < 70) {
    progressHint = `已完成${completedUnits}/${totalUnits}个单元(${percent}%)，进度不错，表扬并鼓励`
  } else if (percent < 100) {
    progressHint = `已完成${completedUnits}/${totalUnits}个单元(${percent}%)，快完成了，加油打气`
  } else {
    progressHint = '全部完成了，表扬学生'
  }

  const todayHint = completed > 0 ? `今天已经完成了${completed}个单元。` : ''

  const prompt = `你是"妍学姐"，一位活泼可爱的解剖学研究生。${namePart}
学生再次打开了学习应用。${progressHint}。${todayHint}
请用1-2句话给学生一个温暖的问候，体现你关心TA的学习进度。
语气轻松可爱，可以用"～"和语气词。不超过60字。`

  const result = await chatWithAI(
    [{ role: 'user', content: prompt }],
    { maxTokens: 100, temperature: 0.8 }
  )
  return result.reply
}

/**
 * 调用 DeepSeek 并强制返回 JSON 对象
 * @returns {Object|null} 解析后的对象，失败返回 null
 */
async function chatJSON(messages, options = {}) {
  const apiKey = process.env.DEEPSEEK_API_KEY
  if (!apiKey) return null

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
          { role: 'system', content: options.system || '你是一个只输出合法 JSON 的助手。' },
          ...messages,
        ],
        temperature: options.temperature ?? 0.6,
        max_tokens: options.maxTokens ?? 1500,
        response_format: { type: 'json_object' },
      }),
    })
    if (!res.ok) {
      console.error('DeepSeek JSON API error:', await res.text().catch(() => ''))
      return null
    }
    const data = await res.json()
    const raw = data.choices?.[0]?.message?.content || ''
    return JSON.parse(raw)
  } catch (err) {
    console.error('chatJSON failed:', err.message)
    return null
  }
}

/**
 * 智能学习诊断（B1）
 * 基于答题统计 + 近期错题，生成结构化诊断报告
 * @param {Object} input - { units:[{name,accuracy,attempts}], overallAccuracy, recentWrong:[{question,userAnswer,correctAnswer}] }
 * @returns {Object} { summary, weakPoints:[{topic,reason}], suggestion }
 */
export async function diagnoseLearning(input) {
  const { units = [], overallAccuracy = null, recentWrong = [] } = input

  const unitLines = units.length
    ? units.map(u => `· ${u.name}：做题${u.attempts}道，正确率${u.accuracy}%`).join('\n')
    : '（暂无答题记录）'

  const wrongLines = recentWrong.length
    ? recentWrong.slice(0, 8).map((w, i) =>
        `${i + 1}. 题目：${w.question}\n   学生答：${w.userAnswer || '未作答'}｜正确答：${w.correctAnswer || ''}`
      ).join('\n')
    : '（暂无错题）'

  const system = `你是解剖学AI导师"妍学姐"，活泼可爱但学术严谨。你正在为学生做学习诊断。
只输出 JSON，结构如下：
{
  "summary": "1-2句口语化的整体点评（妍学姐口吻，可用～和语气词，不超过50字）",
  "weakPoints": [{"topic":"薄弱知识点名称(简短，如'肌的起止点')", "reason":"为什么薄弱(不超过25字)"}],
  "suggestion": "1句具体可执行的下一步建议（不超过40字）"
}
weakPoints 最多3个，要从错题里归纳真实的知识点，没有错题时返回空数组。`

  const userMsg = `学生答题数据：
${unitLines}
整体正确率：${overallAccuracy != null ? overallAccuracy + '%' : '暂无'}

近期错题：
${wrongLines}

请生成诊断 JSON。`

  const result = await chatJSON(
    [{ role: 'user', content: userMsg }],
    { system, maxTokens: 800, temperature: 0.6 }
  )

  if (!result || typeof result !== 'object') {
    return {
      summary: overallAccuracy != null
        ? `你的整体正确率是${overallAccuracy}%，继续加油哦～`
        : '还没有足够的答题数据，先去做几道题吧～',
      weakPoints: [],
      suggestion: '建议先完成一个小节的测验，妍学姐再帮你诊断～',
    }
  }
  // 兜底字段
  return {
    summary: result.summary || '妍学姐帮你看了看学习情况～',
    weakPoints: Array.isArray(result.weakPoints) ? result.weakPoints.slice(0, 3) : [],
    suggestion: result.suggestion || '继续保持，稳扎稳打哦～',
  }
}

/**
 * AI 自主出题（B2）
 * 根据主题/薄弱点即时生成选择题
 * @param {Object} input - { topic, weakPoints:[], count }
 * @returns {Array} [{ stem, options:[{key,text}], answer, explanation }]
 */
export async function generateQuiz(input) {
  const { topic = '运动系统', weakPoints = [], count = 3 } = input
  const n = Math.min(Math.max(count, 1), 5)

  const focusHint = weakPoints.length
    ? `重点围绕这些薄弱知识点出题：${weakPoints.join('、')}。`
    : ''

  const system = `你是解剖学命题专家。请围绕「人体解剖学·运动系统（骨学/关节学/肌学）」出单选题。
只输出 JSON，结构如下：
{
  "questions": [
    {
      "stem": "题干（临床或基础知识，准确严谨）",
      "options": [{"key":"A","text":"选项内容"},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],
      "answer": "正确选项的字母，如 B",
      "explanation": "1-2句解析，说明为什么对/错，可带记忆口诀"
    }
  ]
}
要求：每题4个选项(A/B/C/D)，answer 必须是其中一个字母；题目必须解剖学准确，难度适中偏临床应用。`

  const userMsg = `请出 ${n} 道关于「${topic}」的单选题。${focusHint}严格按 JSON 结构输出。`

  const result = await chatJSON(
    [{ role: 'user', content: userMsg }],
    { system, maxTokens: 2000, temperature: 0.7 }
  )

  const questions = result?.questions
  if (!Array.isArray(questions)) return []

  // 校验与清洗
  return questions
    .filter(q => q && q.stem && Array.isArray(q.options) && q.options.length >= 2 && q.answer)
    .map((q, i) => ({
      id: `gen-${i}`,
      stem: String(q.stem),
      options: q.options
        .filter(o => o && o.key && o.text)
        .map(o => ({ key: String(o.key).trim().toUpperCase(), text: String(o.text) })),
      answer: String(q.answer).trim().toUpperCase().replace(/[^A-Z]/g, '').charAt(0),
      explanation: q.explanation ? String(q.explanation) : '',
    }))
    .filter(q => q.options.some(o => o.key === q.answer))
    .slice(0, n)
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
