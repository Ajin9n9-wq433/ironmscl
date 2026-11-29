import { describe, it, expect } from 'vitest'
import { cnsFatigueOf, liftWeightOf, loadWeightOf, proximityWeightOf, CNS_HALF_LIFE_MS } from './cns-fatigue.js'
import { fatigueStateOf } from './recovery-view.js'

const HOUR = 3600000
const NOW = Date.parse('2026-10-28T12:00:00Z')
// A squat entry (custom, so the test does not depend on the catalogue): 5 sets of 100 kg x 5, to failure.
const squat = { id: 'custom-squat', n: 'barbell back squat', eq: 'barbell', primaries: ['quadriceps'], secondaries: ['gluteal', 'hamstring'] }
const curl = { id: 'custom-curl', n: 'dumbbell curl', eq: 'dumbbell', primaries: ['biceps'], secondaries: [] }
const set = (w, r, extra = {}) => ({ w, r, done: true, ...extra })
const session = (hoursAgo, entries) => ({ id: 's' + hoursAgo, start: NOW - hoursAgo * HOUR, entries })
const heavy = n => Array.from({ length: n }, () => set(100, 5, { rir: 0 }))

describe('the weights', () => {
  it('big barbell lifts weigh most, isolation least', () => {
    expect(liftWeightOf(squat)).toBe(1)
    expect(liftWeightOf({ id: 'x', n: 'barbell bench press', eq: 'barbell', primaries: ['chest'], secondaries: ['triceps'] })).toBe(0.8)
    expect(liftWeightOf({ id: 'x', n: 'pull up', eq: 'body weight', primaries: ['lats'], secondaries: ['biceps'] })).toBe(0.8)
    expect(liftWeightOf({ id: 'x', n: 'cable seated row', eq: 'cable', primaries: ['upper-back'], secondaries: ['biceps'] })).toBe(0.5)
    expect(liftWeightOf(curl)).toBe(0.15)
  })
  it('load: 50 % or less is light, 90 % or more is full, no anchor is in the middle', () => {
    expect(loadWeightOf(0.3)).toBe(0.2)
    expect(loadWeightOf(0.9)).toBe(1)
    expect(loadWeightOf(1)).toBe(1)
    expect(loadWeightOf(0.7)).toBeCloseTo(0.6)
    expect(loadWeightOf(null)).toBe(0.5)
  })
  it('proximity: failure counts full, far from it little, unknown in between', () => {
    expect(proximityWeightOf(0)).toBe(1)
    expect(proximityWeightOf(2)).toBe(0.65)
    expect(proximityWeightOf(1.5)).toBeCloseTo(0.75)
    expect(proximityWeightOf(8)).toBe(0.2)
    expect(proximityWeightOf(null)).toBe(0.6)
  })
})

describe('the nervous system gauge', () => {
  it('no history is ready, with no time to wait', () => {
    expect(cnsFatigueOf([], NOW)).toEqual({ value: 0, state: 'ready', toReadyMs: null, toRecoveringMs: null })
    expect(cnsFatigueOf(null, NOW).state).toBe('ready')
    expect(cnsFatigueOf([], NaN).value).toBe(0)
  })
  it('a heavy squat session just now is fatigued, and says when it will be ready', () => {
    const w = session(1, [{ ...squat, sets: heavy(5) }])
    const r = cnsFatigueOf([w], NOW)
    expect(r.state).toBe('fatigued')
    expect(r.toReadyMs).toBeGreaterThan(24 * HOUR)
    expect(r.toRecoveringMs).toBeLessThan(r.toReadyMs)
  })
  it('it fades with a 60 h half-life: the stimulus after 60 h is half', () => {
    const w = session(0, [{ ...squat, sets: heavy(5) }])
    const at0 = cnsFatigueOf([w], NOW).value
    const at60 = cnsFatigueOf([w], NOW + CNS_HALF_LIFE_MS).value
    const raw = v => -Math.log(1 - v)
    expect(raw(at60)).toBeCloseTo(raw(at0) / 2, 5)
  })
  it('rest never raises it, and a week later it is ready', () => {
    const w = session(1, [{ ...squat, sets: heavy(5) }])
    const a = cnsFatigueOf([w], NOW).value, b = cnsFatigueOf([w], NOW + 24 * HOUR).value
    expect(b).toBeLessThan(a)
    expect(fatigueStateOf(cnsFatigueOf([w], NOW + 7 * 24 * HOUR).value)).toBe('ready')
  })
  it('the same sets as curls barely register', () => {
    const big = cnsFatigueOf([session(1, [{ ...squat, sets: heavy(5) }])], NOW).value
    const small = cnsFatigueOf([session(1, [{ ...curl, sets: heavy(5) }])], NOW).value
    expect(small).toBeLessThan(big / 3)
  })
  it('easy sets far from failure cost less than hard ones', () => {
    const hard = cnsFatigueOf([session(1, [{ ...squat, sets: heavy(4) }])], NOW).value
    const easy = cnsFatigueOf([session(1, [{ ...squat, sets: Array.from({ length: 4 }, () => set(100, 5, { rir: 5 })) }])], NOW).value
    expect(easy).toBeLessThan(hard)
  })
  it('warm-ups and undone sets do not count', () => {
    const w = session(1, [{ ...squat, sets: [set(60, 5, { phase: 'warmup' }), { w: 100, r: 5, done: false }] }])
    expect(cnsFatigueOf([w], NOW).value).toBe(0)
  })
  it('a session over three weeks old is out of the scan', () => {
    expect(cnsFatigueOf([session(24 * 25, [{ ...squat, sets: heavy(8) }])], NOW).value).toBe(0)
  })
  it('a workout in the future is ignored', () => {
    expect(cnsFatigueOf([session(-5, [{ ...squat, sets: heavy(8) }])], NOW).value).toBe(0)
  })
})
