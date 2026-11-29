// Balance between opposing muscle groups and between the left and right side, from the strength
// numbers of lib/muscle-strength.js (equivalent kg of one reference lift per muscle).
//
// It is a comparison, not a verdict. Each pair has an EXPECTED ratio, because the reference lifts
// are not equally heavy (a bench press is not a rear-delt fly): the pair is "balanced" while the
// measured ratio stays within a wide band around it (BALANCE_BAND, +/- 30 %), and the message only
// says which side has more room to grow. Perfect symmetry is not always the goal: a swimmer or a
// powerlifter rightly leans one way.
//
// THE EXPECTED RATIOS ARE ASSUMPTIONS, rounded from typical lifters' reference 1RMs (bench press
// against the average of lat pulldown and barbell row; back squat against Romanian deadlift;
// barbell curl against close-grip bench press; overhead press against a rear-delt fly). They are
// starting points that make a typical lifter read "balanced", not published norms.
//
// Left and right: the best estimated 1RM per side of every exercise logged per side (a set with
// `sides`, or rows with side 'L' / 'R'), over the last 90 days. The ratio is the median of the
// exercises' L/R ratios, and "balanced" is within +/- 10 % (LR_BAND), since two sides of the same
// body should be closer than two different muscles. Fewer than one exercise with both sides is
// "not enough data".
import { muscleStrengthKg, recentBest1RMs, STRENGTH_WINDOW_DAYS } from './muscle-strength.js'
import { estimate1RM } from './onerm.js'
import { workoutAt } from './history.js'
import { isWarmupRow, isSideSet } from './workout-model.js'
import { setLoadKg } from './recovery.js'

export const BALANCE_BAND = 0.3
export const LR_BAND = 0.1
const DAY = 86400000

/** a over b, each a group of muscle slugs; `expected` is the typical a/b of their reference lifts. */
export const PAIRS = [
  { id: 'push-pull', a: ['chest'], b: ['lats', 'upper-back'], aLabel: 'Chest', bLabel: 'Back', title: 'Chest vs back', expected: 1.2 },
  { id: 'quads-hams', a: ['quadriceps'], b: ['hamstring'], aLabel: 'Quadriceps', bLabel: 'Hamstrings', title: 'Quadriceps vs hamstrings', expected: 1 },
  { id: 'arms', a: ['biceps'], b: ['triceps'], aLabel: 'Biceps', bLabel: 'Triceps', title: 'Biceps vs triceps', expected: 0.7 },
  { id: 'delts', a: ['front-delts'], b: ['rear-delts'], aLabel: 'Front delts', bLabel: 'Rear delts', title: 'Front vs rear delts', expected: 2.2 },
]

// One group's number: the mean of its muscles that have a recent estimate, null when none has.
const groupKg = (kgs, slugs) => {
  const v = slugs.map(s => kgs[s]?.kg).filter(x => x > 0)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

/** One opposing pair: { id, title, status, ratio, expected, score, aKg, bKg, behind }. */
export function pairBalance(pair, kgs) {
  const aKg = groupKg(kgs, pair.a), bKg = groupKg(kgs, pair.b)
  const base = { id: pair.id, title: pair.title, expected: pair.expected, aKg, bKg, aLabel: pair.aLabel, bLabel: pair.bLabel }
  if (!(aKg > 0) || !(bKg > 0)) return { ...base, status: 'nodata', ratio: null, score: null, behind: null }
  const ratio = aKg / bKg
  const score = ratio / pair.expected
  const status = score < 1 - BALANCE_BAND ? 'a-behind' : score > 1 + BALANCE_BAND ? 'b-behind' : 'balanced'
  return { ...base, status, ratio, score, behind: status === 'a-behind' ? pair.aLabel : status === 'b-behind' ? pair.bLabel : null }
}

/** Best estimated 1RM per exercise and per side over the window: { [exId]: { L, R } } in kg. */
export function sideBest1RMs(S, now, days = STRENGTH_WINDOW_DAYS, opts = {}) {
  const cutoff = Number(now) - days * DAY
  const o = { unit: S?.unit === 'lb' ? 'lb' : 'kg', ...opts }
  const out = {}
  const keep = (id, side, est) => {
    if (est == null) return
    out[id] = out[id] || {}
    if (!(out[id][side] >= est)) out[id][side] = est
  }
  for (const w of S?.workouts || []) {
    const ts = workoutAt(w)
    if (!Number.isFinite(ts) || ts < cutoff || ts > now) continue
    for (const entry of w.entries || []) {
      if (!entry?.id) continue
      for (const set of entry.sets || []) {
        if (set?.done !== true || isWarmupRow(set)) continue
        if (isSideSet(set)) {
          for (const side of ['L', 'R']) {
            const row = set.sides[side]
            if (row?.done === true) keep(entry.id, side, estimate1RM(setLoadKg(entry, { ...set, ...row }, w, o), row.r))
          }
        } else if (set.side === 'L' || set.side === 'R') {
          keep(entry.id, set.side, estimate1RM(setLoadKg(entry, set, w, o), set.r))
        }
      }
    }
  }
  return out
}

const median = list => { const s = [...list].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

/** Left against right: { status, ratio (L/R), weaker: 'L' | 'R' | null, exercises }. */
export function sideBalance(S, now, opts = {}) {
  const per = sideBest1RMs(S, now, STRENGTH_WINDOW_DAYS, opts)
  const ratios = Object.values(per).filter(x => x.L > 0 && x.R > 0).map(x => x.L / x.R)
  if (!ratios.length) return { status: 'nodata', ratio: null, weaker: null, exercises: 0 }
  const ratio = median(ratios)
  const weaker = ratio < 1 - LR_BAND ? 'L' : ratio > 1 + LR_BAND ? 'R' : null
  return { status: weaker ? 'uneven' : 'balanced', ratio, weaker, exercises: ratios.length }
}

/** Everything the Balance view shows: { pairs, sides }. */
export function balanceOf(S, now, opts = {}) {
  const kgs = muscleStrengthKg(S, now, opts)
  return { pairs: PAIRS.map(p => pairBalance(p, kgs)), sides: sideBalance(S, now, opts) }
}

export { recentBest1RMs }
