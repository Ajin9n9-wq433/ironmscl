// Central nervous system (CNS) fatigue: a second recovery gauge beside the per-muscle one
// (recovery.js). Heavy, near-failure work on big multi-joint lifts leaves you flat for longer than
// the muscles alone explain, and it fades on its own clock.
//
// Everything below is a rule of thumb, not a measurement. The shape (heavier load and closer to
// failure cost more neural drive, big lifts cost more than isolation, recovery in two to three
// days) follows the strength-training literature on neuromuscular fatigue (for example
// Sánchez-Medina & González-Badillo 2011, "Velocity loss as an indicator of neuromuscular
// fatigue during resistance training"; Zourdos et al. 2016 on RIR-based intensity); the exact
// numbers are assumptions chosen to behave sensibly, and are named constants so they can be tuned.
//
// One set's stimulus = LIFT weight x LOAD weight x PROXIMITY weight, each in [0, 1]:
//   LIFT       squat / deadlift / clean / snatch with a barbell 1.0; presses, pull-ups and rows
//              with free weights or bodyweight 0.8 (machines and cables 0.5); other lifts that
//              train three or more muscles 0.4; isolation work 0.15.
//   LOAD       share of the recent best 1RM (the same 90-day anchor the muscle fatigue uses):
//              50 % or less counts 0.2, 90 % or more counts 1, straight line between; no anchor
//              (no load, bodyweight with no estimate) counts 0.5.
//   PROXIMITY  reps in reserve, logged or estimated like the muscle model: failure 1, then
//              0.85, 0.65, 0.5, 0.35 for 1 to 4, 0.2 from 5 on; unknown 0.6.
// A session adds its sets (capped), divided by CNS_SETS_PER_UNIT hard heavy compound sets, then
// the total decays exponentially with a 60 h half-life (between the usual 48 and 72 h) and goes
// through the same saturation curve as the muscles (1 - exp(-x)), so the bands match:
// ready below 0.25, recovering up to 0.5, fatigued above.
import { EXIDX } from './exercises.js'
import { workoutAt } from './history.js'
import { musclesOf } from './muscles.js'
import { isWarmupRow, isSideSet } from './workout-model.js'
import { anchorsByWorkout, estimateSetRir, setLoadKg, halfLifeDecay } from './recovery.js'
import { rirOf } from './effort.js'
import { fatigueStateOf, recoveryMsFor } from './recovery-view.js'

export const CNS_HALF_LIFE_MS = 60 * 60 * 1000 * 60
export const CNS_SCAN_MS = 21 * 24 * 60 * 60 * 1000
export const CNS_SETS_PER_UNIT = 6       // hard, heavy, big-lift sets that fill one unit of stimulus
export const CNS_MAX_SETS_PER_SESSION = 12
export const CNS_UNKNOWN_LOAD = 0.5
export const CNS_UNKNOWN_PROXIMITY = 0.6
const LOAD_LOW = 0.5, LOAD_HIGH = 0.9, LOAD_FLOOR = 0.2
const PROXIMITY = [1, 0.85, 0.65, 0.5, 0.35]   // by whole RIR 0..4; 5 and up use the last one's tail
const PROXIMITY_TAIL = 0.2

const BIG_LIFT = /\b(squat|deadlift|clean|snatch)\b/
const PRESS = /\b(bench press|overhead press|military press|shoulder press|incline press|chest press|push press)\b/
const PULL = /\b(pull|chin)[- ]?ups?\b/
const ROW = /\brow\b/

/** How much of the nervous system a lift takes, 0 to 1 (see the table at the top). */
export function liftWeightOf(entry) {
  const ex = EXIDX[entry?.id] || entry || {}
  const name = String(ex.n || entry?.n || '').toLowerCase()
  const eq = String(ex.eq || '').toLowerCase()
  const free = eq !== 'machine' && eq !== 'cable' && eq !== 'band' && eq !== 'leveraged' && eq !== 'sled machine'
  if (BIG_LIFT.test(name)) return eq === 'barbell' ? 1 : free ? 0.6 : 0.4
  if (PRESS.test(name) || PULL.test(name) || ROW.test(name)) return free ? 0.8 : 0.5
  return Object.keys(musclesOf(ex)).length >= 3 ? 0.4 : 0.15
}

/** Weight of the load against the best recent 1RM, `fraction` = load / 1RM (null when unknown). */
export function loadWeightOf(fraction) {
  if (!(fraction > 0)) return CNS_UNKNOWN_LOAD
  if (fraction <= LOAD_LOW) return LOAD_FLOOR
  if (fraction >= LOAD_HIGH) return 1
  return LOAD_FLOOR + (1 - LOAD_FLOOR) * (fraction - LOAD_LOW) / (LOAD_HIGH - LOAD_LOW)
}

/** Weight of how close to failure the set was, from reps in reserve (null when unknown). */
export function proximityWeightOf(rir) {
  if (rir == null || !Number.isFinite(Number(rir))) return CNS_UNKNOWN_PROXIMITY
  const r = Math.max(0, Number(rir))
  if (r >= 5) return PROXIMITY_TAIL
  const lo = Math.floor(r)
  const hi = Math.min(lo + 1, PROXIMITY.length - 1)
  return PROXIMITY[lo] + (PROXIMITY[hi] - PROXIMITY[lo]) * (r - lo)
}

function sessionStimulus(workout, anchors, opts) {
  let sets = 0
  for (const entry of workout?.entries || []) {
    const lift = liftWeightOf(entry)
    const anchor = anchors?.get(entry?.id)
    for (const set of entry?.sets || []) {
      if (set?.done !== true || isWarmupRow(set)) continue
      const rows = isSideSet(set) ? [set.sides.L, set.sides.R].filter(side => side?.done === true) : [set]
      for (const row of rows) {
        const kg = setLoadKg(entry, { ...set, ...row }, workout, opts)
        const load = loadWeightOf(anchor > 0 && kg > 0 ? kg / anchor : null)
        // Logged effort first, then the same Epley-inverse estimate against the anchor as the muscles.
        const rir = rirOf(row) ?? rirOf(set) ?? (anchor > 0 && kg > 0 ? estimateSetRir({ w: kg, r: row?.r }, anchor, 'kg')?.rir : null) ?? null
        sets += lift * load * proximityWeightOf(rir)
      }
    }
  }
  return Math.min(sets, CNS_MAX_SETS_PER_SESSION) / CNS_SETS_PER_UNIT
}

/**
 * The nervous system's fatigue now, in [0, 1): { value, state, toReadyMs, toRecoveringMs }.
 * `now` is injected so it stays deterministic. `opts` are the options fatigueOf takes (unit,
 * bodyweightKg). No history, or nothing recent, is 0 and ready.
 */
export function cnsFatigueOf(workouts, now, opts = {}) {
  const current = Number(now)
  const none = { value: 0, state: 'ready', toReadyMs: null, toRecoveringMs: null }
  if (!Number.isFinite(current)) return none
  const pool = (workouts || []).filter(w => {
    const ts = workoutAt(w)
    return Number.isFinite(ts) && ts <= current && ts > current - CNS_SCAN_MS - 90 * 24 * 60 * 60 * 1000
  })
  const anchors = anchorsByWorkout(pool, opts)
  let value = 0
  for (const w of pool) {
    const ts = workoutAt(w)
    if (ts <= current - CNS_SCAN_MS) continue
    value += sessionStimulus(w, anchors.get(w), opts) * halfLifeDecay(current - ts, CNS_HALF_LIFE_MS)
  }
  const level = 1 - Math.exp(-value)
  const { toReadyMs, toRecoveringMs } = recoveryMsFor(level, CNS_HALF_LIFE_MS)
  return { value: level, state: fatigueStateOf(level), toReadyMs, toRecoveringMs }
}
