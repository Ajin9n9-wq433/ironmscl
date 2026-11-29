import { describe, it, expect } from 'vitest'
import { muscleStrengthKg, recentBest1RMs, ratioFor, REFERENCE_LIFT, toUnit } from './muscle-strength.js'
import { EXIDX } from './exercises.js'

const NOW = Date.parse('2026-10-28T12:00:00Z')
const BENCH = '0025', SQUAT = '0043', DB_BENCH = '0289', CURL = '0031'
const set = (w, r, extra = {}) => ({ w, r, done: true, ...extra })
const day = (daysAgo, entries) => ({ id: 'w' + daysAgo, start: NOW - daysAgo * 86400000, d: new Date(NOW - daysAgo * 86400000).toISOString().slice(0, 10), entries })
const S = (workouts, unit = 'kg') => ({ unit, workouts })

describe('recent best 1RM', () => {
  it('takes the best estimate per exercise inside the window, warm-ups and undone sets out', () => {
    const best = recentBest1RMs(S([
      day(2, [{ id: BENCH, sets: [set(60, 5, { phase: 'warmup' }), set(100, 5), { w: 200, r: 5, done: false }] }]),
      day(10, [{ id: BENCH, sets: [set(90, 5)] }]),
    ]), NOW)
    expect(best[BENCH]).toBeGreaterThan(110)
    expect(best[BENCH]).toBeLessThan(125)
  })
  it('ignores sessions older than 90 days', () => {
    expect(recentBest1RMs(S([day(120, [{ id: BENCH, sets: [set(100, 5)] }])]), NOW)).toEqual({})
  })
  it('lb history comes out in kg', () => {
    const kg = recentBest1RMs(S([day(1, [{ id: BENCH, sets: [set(100, 1)] }])]), NOW)[BENCH]
    const lb = recentBest1RMs(S([day(1, [{ id: BENCH, sets: [set(220.462, 1)] }], 'lb')], 'lb'), NOW)[BENCH]
    expect(lb).toBeCloseTo(kg, 0)
  })
})

describe('equivalent kg per muscle', () => {
  it('the reference lift itself is the 1RM, the helper muscle gets only its share', () => {
    const r = muscleStrengthKg(S([day(1, [{ id: BENCH, sets: [set(100, 1)] }])]), NOW)
    expect(r.chest.kg).toBeCloseTo(100, 0)
    expect(r.chest.exId).toBe(BENCH)
    expect(r.triceps.kg).toBeLessThan(r.chest.kg * 0.5)
    expect(r.quadriceps).toBeUndefined()
  })
  it('a dumbbell press (per hand) converts to the barbell reference', () => {
    const r = muscleStrengthKg(S([day(1, [{ id: DB_BENCH, sets: [set(40, 1)] }])]), NOW)
    expect(r.chest.kg).toBeCloseTo(100, 0)        // 40 kg a hand ≈ 0.4 of the barbell bench
  })
  it('keeps the best exercise for a muscle', () => {
    const r = muscleStrengthKg(S([day(1, [{ id: DB_BENCH, sets: [set(20, 1)] }, { id: BENCH, sets: [set(100, 1)] }])]), NOW)
    expect(r.chest.exId).toBe(BENCH)
  })
  it('no history, or an unknown exercise, gives nothing', () => {
    expect(muscleStrengthKg(S([]), NOW)).toEqual({})
    expect(muscleStrengthKg(S([day(1, [{ id: 'gone-custom', sets: [set(100, 5)] }])]), NOW)).toEqual({})
  })
  it('every reference muscle has a label and a ratio table', () => {
    for (const slug of Object.keys(REFERENCE_LIFT)) expect(typeof REFERENCE_LIFT[slug]).toBe('string')
    expect(ratioFor(EXIDX[SQUAT], 'quadriceps')).toBe(1)
    expect(ratioFor(EXIDX[CURL], 'biceps')).toBe(1)
  })
  it('shows in the profile unit', () => {
    expect(toUnit(100, 'kg')).toBe(100)
    expect(toUnit(100, 'lb')).toBe(220)
  })
})
