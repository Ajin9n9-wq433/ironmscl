// The finish summary's one-line advice per lift, from rules, no AI. It sits under "Next time" and
// never says anything Start will not do: the weight and reps it names are the ones finishCompare
// read off buildPlannedEntry (row.next), so this file only chooses the words.
//
//   up (all sets at the top of the rep range with 2+ reps in reserve):  "Move up to X kg and drop back to Y reps"
//   up (anything else the engine steps up):                             "Start will open at X kg"
//   held, reps missed or a set taken to failure short of the top:      "Keep the weight, aim for N more reps"
//   stalled over three sessions in a row:                               suggest a lighter week (deload-cycle.js)
//
// The 2 reps in reserve rule is the common double-progression convention (add load once the top
// of the range is reached with a couple of reps in hand); it is a heuristic, not a measurement.
// Stalled = the best set (heaviest, then reps) has not gone up across the last three sessions of
// the lift; three is the usual "plateau" call, one flat session is noise.
import { workoutAt } from './history.js'
import { rirOf } from './effort.js'
import { isWarmupRow } from './workout-model.js'
import { nextDeloadWeek, plusWeeks } from './deload-cycle.js'
import { weekKey, weekStartOf } from './format.js'
import { workSets, trendOf } from './finish-compare.js'
import { t } from './i18n.js'

export const SPARE_RIR = 2      // reps in reserve that say "this was easy enough to add load"
export const STALL_SESSIONS = 3 // sessions in a row without a better top set
const MAX_MORE_REPS = 3         // "aim for N more reps" never asks for more than this at once

const doneRows = entry => (Array.isArray(entry?.sets) ? entry.sets : [])
  .filter(s => s && s.done && !isWarmupRow(s) && Number(s.r) > 0)

/** True when the best set did not improve over the last STALL_SESSIONS sessions (today included). */
export function isStalled(today, earlier) {
  if (!today?.length || !Array.isArray(earlier) || earlier.length < STALL_SESSIONS - 1) return false
  const seq = [today, ...earlier.slice(0, STALL_SESSIONS - 1)]
  for (let i = 0; i < seq.length - 1; i++) if (trendOf(seq[i], seq[i + 1]) > 0) return false
  // the oldest of the three must not be beaten by today either, in case the middle one dipped
  return trendOf(seq[0], seq[seq.length - 1]) <= 0
}

/**
 * The advice for one finish row: { kind, w, r, n, planned } or null.
 * kind: 'up' (with `sure` when the reps-in-reserve rule holds), 'hold-more', 'down', 'deload'.
 * `row` comes from finishCompare, `entry` is the workout's own entry, `st` the state after saving.
 */
export function adviceOf(st, w, row, entry) {
  if (!row || !entry) return null
  const sets = doneRows(entry)
  const next = row.next
  const day = w?.d
  // Earlier sessions of this lift, newest first, for the stall check.
  const earlier = (st?.workouts || [])
    .filter(x => x && x.id !== w?.id && workoutAt(x) < workoutAt(w))
    .sort((a, b) => workoutAt(b) - workoutAt(a))
    .map(x => (x.entries || []).find(e => e?.id === entry.id))
    .filter(Boolean).map(workSets).filter(s => s.length)
  if (next?.kind === 'deload' || (next && next.kind !== 'up' && !row.holds && isStalled(row.today, earlier))) {
    const wk = day ? weekKey(day, weekStartOf(st)) : null
    const planned = !!wk && ((n) => n === wk || n === plusWeeks(wk, 1))(nextDeloadWeek(st, day))
    return { kind: 'deload', planned }
  }
  if (!next) return null
  const top = row.today.reduce((m, s) => Math.max(m, s.w), 0)
  const topReps = Math.round(Number(entry.target?.reps)) || 0
  const lowReps = Math.round(Number(entry.target?.repsMin)) || topReps
  if (next.kind === 'up') {
    const sure = topReps > 0 && sets.length > 0 && sets.every(s => Number(s.r) >= topReps && rirOf(s) != null && rirOf(s) >= SPARE_RIR)
    return { kind: 'up', sure, w: next.w, r: next.r, top }
  }
  if (next.kind === 'down') return { kind: 'down', w: next.w, r: next.r }
  if (next.kind === 'hold') {
    // Reps missed: under the bottom of the range, or a set taken to failure short of the top.
    const floor = lowReps
    const short = sets.map(s => Math.max(
      floor > 0 && Number(s.r) < floor ? floor - Number(s.r) : 0,
      s.failure === true && topReps > 0 && Number(s.r) < topReps ? topReps - Number(s.r) : 0)).reduce((m, v) => Math.max(m, v), 0)
    if (short > 0) return { kind: 'hold-more', n: Math.min(MAX_MORE_REPS, short), w: next.w }
  }
  return null
}

/** The words. `wLabel` is the next weight already in the profile's unit ("62.5 kg"), or ''. */
export function adviceText(a, wLabel = '') {
  if (!a) return ''
  if (a.kind === 'deload') return a.planned
    ? t('Progress has stalled. The lighter week you planned is a good place to recover.')
    : t('Progress has stalled over three sessions. Consider a lighter week.')
  if (a.kind === 'up') {
    if (a.w != null && a.sure && a.r != null) return t('Move up to {0} and drop back to {1} reps.', wLabel, a.r)
    if (a.w != null) return t('Start will open at {0}.', wLabel)
    if (a.r != null) return t('Aim for {0} reps next time.', a.r)
    return ''
  }
  if (a.kind === 'down') return a.w != null ? t('Start will open lighter, at {0}.', wLabel) : ''
  if (a.kind === 'hold-more') return a.n === 1 ? t('Keep the same weight and aim for 1 more rep.') : t('Keep the same weight and aim for {0} more reps.', a.n)
  return ''
}

/** Advice per exercise id for a finished workout: { [id]: { advice, text } } text left to the view. */
export function finishAdvice(st, w, rows) {
  const out = {}
  for (const row of rows || []) {
    const entry = (w?.entries || []).find(e => e?.id === row.id)
    const a = adviceOf(st, w, row, entry)
    if (a) out[row.id] = a
  }
  return out
}
