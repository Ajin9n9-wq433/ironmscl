import { describe, it, expect } from 'vitest'
import { balanceOf, pairBalance, sideBalance, PAIRS } from './muscle-balance.js'

const NOW = Date.parse('2026-10-28T12:00:00Z')
const BENCH = '0025', SQUAT = '0043', CURL = '0031'
const set = (w, r, extra = {}) => ({ w, r, done: true, ...extra })
const day = (daysAgo, entries) => ({ id: 'w' + daysAgo + entries.length, start: NOW - daysAgo * 86400000, d: new Date(NOW - daysAgo * 86400000).toISOString().slice(0, 10), entries })
const S = workouts => ({ unit: 'kg', workouts })
const kg = (...pairs) => Object.fromEntries(pairs.map(([s, v]) => [s, { kg: v }]))
const P = id => PAIRS.find(p => p.id === id)

describe('opposing pairs', () => {
  it('inside the wide band around the expected ratio is balanced', () => {
    // chest 120 against a back of 100 (mean of lats 90 and upper back 110): 1.2, exactly the expected ratio
    const r = pairBalance(P('push-pull'), kg(['chest', 120], ['lats', 90], ['upper-back', 110]))
    expect(r.status).toBe('balanced')
    expect(r.ratio).toBeCloseTo(1.2)
    expect(r.behind).toBeNull()
  })
  it('a lot more chest than back says the back has room, neutrally', () => {
    const r = pairBalance(P('push-pull'), kg(['chest', 150], ['lats', 80], ['upper-back', 80]))
    expect(r.status).toBe('b-behind')
    expect(r.behind).toBe('Back')
  })
  it('a much weaker front of the thigh puts the quadriceps first', () => {
    const r = pairBalance(P('quads-hams'), kg(['quadriceps', 60], ['hamstring', 100]))
    expect(r).toMatchObject({ status: 'a-behind', behind: 'Quadriceps' })
  })
  it('the band edges: 30 % off is still balanced, a hair more is not', () => {
    const e = P('arms').expected
    expect(pairBalance(P('arms'), kg(['biceps', 100 * e * 1.3], ['triceps', 100])).status).toBe('balanced')
    expect(pairBalance(P('arms'), kg(['biceps', 100 * e * 1.31], ['triceps', 100])).status).toBe('b-behind')
    expect(pairBalance(P('arms'), kg(['biceps', 100 * e * 0.69], ['triceps', 100])).status).toBe('a-behind')
  })
  it('one side missing is not enough data, never a ratio', () => {
    const r = pairBalance(P('delts'), kg(['front-delts', 60]))
    expect(r).toMatchObject({ status: 'nodata', ratio: null, score: null, behind: null })
    expect(pairBalance(P('delts'), {}).status).toBe('nodata')
  })
  it('works from logged history end to end', () => {
    const r = balanceOf(S([day(1, [{ id: BENCH, sets: [set(100, 1)] }, { id: SQUAT, sets: [set(120, 1)] }, { id: CURL, sets: [set(40, 1)] }])]), NOW)
    expect(r.pairs.find(p => p.id === 'delts').status).toBe('nodata')   // no rear-delt work logged
    // a bench press credits the triceps as a helper, so the arms can be compared, and the squat's
    // hamstring credit makes that pair readable too
    expect(['balanced', 'a-behind', 'b-behind']).toContain(r.pairs.find(p => p.id === 'arms').status)
    expect(r.pairs.find(p => p.id === 'quads-hams').aKg).toBeGreaterThan(0)
    expect(r.pairs).toHaveLength(4)
    expect(r.sides.status).toBe('nodata')
  })
})

describe('left against right', () => {
  const sided = (l, r, id = '0289') => ({ id, sets: [{ done: true, sides: { L: { w: l, r: 5, done: true }, R: { w: r, r: 5, done: true } } }] })
  it('even sides are balanced', () => {
    expect(sideBalance(S([day(1, [sided(20, 20)])]), NOW)).toMatchObject({ status: 'balanced', weaker: null, exercises: 1 })
    expect(sideBalance(S([day(1, [sided(20, 21)])]), NOW).status).toBe('balanced')
  })
  it('a clearly weaker side is named', () => {
    const r = sideBalance(S([day(1, [sided(16, 20)])]), NOW)
    expect(r).toMatchObject({ status: 'uneven', weaker: 'L' })
    expect(r.ratio).toBeCloseTo(0.8)
    expect(sideBalance(S([day(1, [sided(24, 20)])]), NOW).weaker).toBe('R')
  })
  it('reads rows logged with side L or R as well', () => {
    const rows = { id: '0289', sets: [set(20, 5, { side: 'L' }), set(20, 5, { side: 'R' }), set(14, 5, { side: 'L' })] }
    expect(sideBalance(S([day(1, [rows])]), NOW).status).toBe('balanced')
  })
  it('uses the median over exercises, so one odd lift does not decide', () => {
    const r = sideBalance(S([day(1, [sided(20, 20, '0289'), sided(20, 20, '0031'), sided(10, 20, '0025')])]), NOW)
    expect(r.status).toBe('balanced')
    expect(r.exercises).toBe(3)
  })
  it('one side only, or nothing, is not enough data', () => {
    expect(sideBalance(S([day(1, [{ id: '0289', sets: [set(20, 5, { side: 'L' })] }])]), NOW).status).toBe('nodata')
    expect(sideBalance(S([]), NOW)).toMatchObject({ status: 'nodata', ratio: null, weaker: null })
  })
  it('old sessions do not count', () => {
    expect(sideBalance(S([day(200, [sided(10, 20)])]), NOW).status).toBe('nodata')
  })
})
