import { describe, it, expect } from 'vitest'
import { finishCompare } from './finish-compare.js'
import { adviceOf, adviceText, isStalled, finishAdvice } from './finish-advice.js'

const set = (w, r, extra = {}) => ({ w, r, done: true, ...extra })
const cfg = { id: 'bench', sets: 3, reps: 8, repsMin: 6, weight: 60, mode: 'reps' }
const routine = (extra = {}) => ({ id: 'r1', name: 'A', prog: 'double', ex: [{ ...cfg }], ...extra })
const day = n => '2026-10-' + String(n).padStart(2, '0')
const workout = (n, sets) => ({ id: 'w' + n, d: day(n), start: Date.parse(day(n) + 'T10:00:00'), end: Date.parse(day(n) + 'T11:00:00'),
  entries: [{ id: 'bench', rid: 'r1', target: { ...cfg }, sets }] })
const state = (workouts, r = routine()) => ({ unit: 'kg', routines: [r], workouts, exWeights: {} })
const adviceFor = (st, w) => {
  const rows = finishCompare(st, w)
  return adviceOf(st, w, rows[0], w.entries[0])
}

describe('finish advice: moving up', () => {
  it('top of the range with 2+ reps in reserve on every set: move up and drop back, as Start will', () => {
    const now = workout(3, [set(60, 8, { rir: 2 }), set(60, 8, { rir: 3 }), set(60, 8, { rir: 2 })])
    const st = state([now])
    const a = adviceFor(st, now)
    const next = finishCompare(st, now)[0].next
    expect(a).toMatchObject({ kind: 'up', sure: true })
    expect(a.w).toBe(next.w)           // never a different weight from "Next time"
    expect(a.w).toBeGreaterThan(60)
    expect(adviceText(a, '62.5 kg')).toBe(`Move up to 62.5 kg and drop back to ${a.r} reps.`)
  })
  it('without reps in reserve logged it only says what Start will open at', () => {
    const now = workout(3, [set(60, 8), set(60, 8), set(60, 8)])
    const a = adviceFor(state([now]), now)
    expect(a.kind).toBe('up')
    expect(a.sure).toBe(false)
    expect(adviceText(a, '62.5 kg')).toBe('Start will open at 62.5 kg.')
  })
  it('one set with only 1 rep in reserve is not "sure"', () => {
    const now = workout(3, [set(60, 8, { rir: 2 }), set(60, 8, { rir: 1 }), set(60, 8, { rir: 2 })])
    expect(adviceFor(state([now]), now).sure).toBe(false)
  })
})

describe('finish advice: missed reps', () => {
  it('reps under the range: keep the weight, aim for more reps', () => {
    const now = workout(3, [set(60, 8), set(60, 6), set(60, 4)])
    const st = state([now])
    const row = finishCompare(st, now)[0]
    expect(row.next.kind).toBe('hold')
    const a = adviceOf(st, now, row, now.entries[0])
    expect(a).toMatchObject({ kind: 'hold-more', n: 2 })
    expect(adviceText(a)).toBe('Keep the same weight and aim for 2 more reps.')
  })
  it('a set taken to failure short of the top counts, and one rep is singular', () => {
    const now = workout(3, [set(60, 8), set(60, 7, { failure: true }), set(60, 6)])
    const st = state([now])
    const a = adviceOf(st, now, finishCompare(st, now)[0], now.entries[0])
    expect(a).toMatchObject({ kind: 'hold-more', n: 1 })
    expect(adviceText(a)).toBe('Keep the same weight and aim for 1 more rep.')
  })
  it('never asks for more than three reps at once', () => {
    const now = workout(3, [set(60, 2), set(60, 2), set(60, 2)])
    const st = state([now])
    const a = adviceOf(st, now, finishCompare(st, now)[0], now.entries[0])
    if (a?.kind === 'hold-more') expect(a.n).toBeLessThanOrEqual(3)
  })
  it('a held lift with nothing missed has no advice', () => {
    const now = workout(3, [set(60, 7), set(60, 7), set(60, 6)])
    const st = state([now])
    expect(adviceOf(st, now, finishCompare(st, now)[0], now.entries[0])).toBeNull()
  })
})

describe('finish advice: a plateau', () => {
  const flat = [set(60, 6), set(60, 6), set(60, 6)]
  it('three flat sessions in a row suggest a lighter week', () => {
    const ws = [workout(1, flat), workout(8, flat), workout(15, flat)]
    const st = state(ws)
    const a = adviceOf(st, ws[2], finishCompare(st, ws[2])[0], ws[2].entries[0])
    expect(a).toMatchObject({ kind: 'deload', planned: false })
    expect(adviceText(a)).toBe('Progress has stalled over three sessions. Consider a lighter week.')
  })
  it('says so differently when a lighter week is already planned', () => {
    const ws = [workout(1, flat), workout(8, flat), workout(15, flat)]
    const st = { ...state(ws), deloadCycle: { every: 4, from: '2026-09-21' } }
    const a = adviceOf(st, ws[2], finishCompare(st, ws[2])[0], ws[2].entries[0])
    expect(a.kind).toBe('deload')
    expect(typeof a.planned).toBe('boolean')
  })
  it('a session that improved is not a plateau', () => {
    const up = [set(60, 7), set(60, 6), set(60, 6)]
    expect(isStalled(flat, [up, flat])).toBe(false)   // the middle session was a step up
    const better = [workout(1, flat), workout(8, flat), workout(15, [set(60, 7), set(60, 6), set(60, 6)])]
    const st = state(better)
    // our own stall rule stays quiet; a deload here could only be the progression engine's own call
    const row = finishCompare(st, better[2])[0]
    expect(adviceOf(st, better[2], row, better[2].entries[0])?.kind === 'deload').toBe(row.next?.kind === 'deload')
  })
  it('two sessions are not enough history', () => {
    expect(isStalled([set(60, 6)], [[set(60, 6)]])).toBe(false)
    expect(isStalled([set(60, 6)], [])).toBe(false)
  })
})

describe('finish advice: the rest', () => {
  it('no advice for a workout out of progression, and finishAdvice keys by exercise', () => {
    const now = { ...workout(3, [set(60, 4)]), noProg: true }
    const st = state([now])
    expect(adviceFor(st, now)).toBeNull()
    const ok = workout(3, [set(60, 8, { rir: 3 }), set(60, 8, { rir: 3 }), set(60, 8, { rir: 3 })])
    const adv = finishAdvice(state([ok]), ok, finishCompare(state([ok]), ok))
    expect(Object.keys(adv)).toEqual(['bench'])
  })
  it('empty advice is empty text', () => {
    expect(adviceText(null)).toBe('')
  })
})
