/**
 * 学习者档案测试（node --test）
 * 运行：node --test client/src/utils/learnerProfile.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildLearnerProfile, formatLearnerProfileText } from './learnerProfile.js'

const chapters = {
  bone: {
    title: '骨学',
    subsections: [
      { id: 'sub-1', title: '骨的分类', subsection: '骨的概述' },
      { id: 'sub-2', title: '骨的构造', subsection: '骨的概述' },
      { id: 'sub-3', title: '椎骨', subsection: '躯干骨' },
    ],
  },
}

const subProgress = {
  'sub-1': { step: 'complete', quizScore: 90 },
  'sub-2': { step: 'complete', quizScore: 60 },
  'sub-3': { step: 'quiz', quizScore: 70 },
}

test('档案包含进度、薄弱小节、计划、最近诊断', () => {
  const profile = buildLearnerProfile({
    name: '小明',
    chapters,
    subProgress,
    points: 120,
    streakDays: 3,
    dailyPlan: {
      planText: '今天先学 2 个单元',
      todayTarget: ['sub-2', 'sub-3'],
      dayNumber: 1,
      totalDays: 2,
    },
    messages: [
      { type: 'diagnosis', data: { summary: '骨学有些薄弱', weakPoints: [{ topic: '骨的构造' }], overallAccuracy: 73 } },
    ],
    recentErrors: [{ question: '成人有多少块骨？' }],
  })

  assert.equal(profile.completed, 2)
  assert.equal(profile.total, 3)
  assert.deepEqual(profile.weakSubs.map(s => s.id), ['sub-2', 'sub-3'])
  assert.equal(profile.latestDiagnosis.summary, '骨学有些薄弱')
  assert.equal(profile.recentErrors.length, 1)
})

test('档案文本包含关键信息，能直接注入提示词', () => {
  const text = formatLearnerProfileText(buildLearnerProfile({
    name: '小明',
    chapters,
    subProgress,
    points: 120,
    streakDays: 3,
    dailyPlan: { planText: '今天先学 2 个单元', todayTarget: ['sub-2'], dayNumber: 1, totalDays: 2 },
    messages: [],
    recentErrors: [],
  }))
  assert.match(text, /学习者档案/)
  assert.match(text, /小明/)
  assert.match(text, /2\/3/)
  assert.match(text, /骨的构造（60分）/)
  assert.match(text, /今天先学 2 个单元/)
  assert.match(text, /今日目标单元：骨的构造/)
})
