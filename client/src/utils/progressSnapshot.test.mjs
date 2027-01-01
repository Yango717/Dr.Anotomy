import test from 'node:test'
import assert from 'node:assert/strict'
import { buildProgressSnapshot } from './progressSnapshot.js'

test('buildProgressSnapshot 全量映射 subProgress 并兜底字段', () => {
  const snapshot = buildProgressSnapshot({
    subProgress: {
      'sub-01-01': { step: 'complete', flashcardDone: 5, quizScore: 100, errors: ['x'] },
      'sub-dig-01': { step: 'atlas', flashcardDone: 3, quizScore: null },
      'sub-02-01': { step: 'flashcard', flashcardDone: 0, quizScore: null },
      'sub-02-02': { step: 'bogus', flashcardDone: -2, quizScore: NaN },
      'sub-02-05': { step: 'quiz', flashcardDone: '7', quizScore: 150 },
    },
    streakDays: 3,
    lastStudyDate: '2027-01-01',
    points: 120,
  })
  assert.equal(snapshot.items.length, 5)
  assert.deepEqual(snapshot.items[0], { id: 'sub-01-01', step: 'complete', flashcardDone: 5, quizScore: 100 })
  assert.deepEqual(snapshot.items[2], { id: 'sub-02-01', step: 'flashcard', flashcardDone: 0, quizScore: null })
  assert.deepEqual(snapshot.items[3], { id: 'sub-02-02', step: 'flashcard', flashcardDone: 0, quizScore: null })
  assert.deepEqual(snapshot.items[4], { id: 'sub-02-05', step: 'quiz', flashcardDone: 7, quizScore: 100 })
  assert.equal(snapshot.streakDays, 3)
  assert.equal(snapshot.lastStudyDate, '2027-01-01')
  assert.equal(snapshot.points, 120)
})

test('buildProgressSnapshot 对空状态与非法顶层值兜底', () => {
  const empty = buildProgressSnapshot(undefined)
  assert.deepEqual(empty, { items: [], streakDays: 0, lastStudyDate: null, points: 0 })
  const bad = buildProgressSnapshot({ subProgress: null, streakDays: -3, lastStudyDate: '2027/01/01', points: 'abc' })
  assert.deepEqual(bad, { items: [], streakDays: 0, lastStudyDate: null, points: 0 })
})
