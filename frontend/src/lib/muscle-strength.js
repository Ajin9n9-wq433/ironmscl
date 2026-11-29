// Strength per muscle in "equivalent kg": how strong each main muscle looks, said as the weight of
// ONE reference lift, so chest and legs sit on a scale a person can read ("chest 90 kg, bench press
// equivalent"). It never says what to put on a bar: it is a comparison number, not a prescription.
//
// HOW. For each main muscle, take the best estimated 1RM (onerm.js estimate1RM, work sets only,
// the last 90 days) of every exercise that works it, credit it by that exercise's muscle weight
// (muscles.js musclesOf: 1.0 as a primary mover, 0.4 as a helper), convert it to the muscle's
// reference lift with a ratio from the table below, and keep the best. Lifts you have not done
// recently simply do not count; there is no decay here (the retained-strength index in
// recovery.js strengthOf stays beside it).
//
// THE RATIOS ARE ASSUMPTIONS. Each is a rounded, typical "this lift's 1RM relative to the
// reference lift's" figure, from general strength-training experience and the usual published
// strength standards (the same family of tables as lib/strength-level.js), not from a study of
// the user. They only need to be roughly right: the number is for comparing a muscle with itself
// over time and with its opposite (lib/muscle-balance.js). A lift that matches no pattern falls
// back to a ratio by equipment (FALLBACK). Dumbbell loads are per hand, so they are well under a
// barbell's.
import { estimate1RM } from './onerm.js'
import { EXIDX, isAssisted } from './exercises.js'
import { musclesOf } from './muscles.js'
import { workoutAt } from './history.js'
import { isWarmupRow, isSideSet } from './workout-model.js'
import { setLoadKg, LB_TO_KG } from './recovery.js'

export const STRENGTH_WINDOW_DAYS = 90
const DAY = 86400000

/** The reference lift of each main muscle (the label the "equivalent kg" is said in). */
export const REFERENCE_LIFT = {
  chest: 'Bench press',
  lats: 'Lat pulldown',
  'upper-back': 'Barbell row',
  'front-delts': 'Overhead press',
  'side-delts': 'Lateral raise',
  'rear-delts': 'Rear delt fly',
  biceps: 'Barbell curl',
  triceps: 'Close-grip bench press',
  quadriceps: 'Back squat',
  hamstring: 'Romanian deadlift',
  gluteal: 'Hip thrust',
  calves: 'Standing calf raise',
  abs: 'Cable crunch',
}

// [name pattern, this lift's 1RM divided by the muscle's reference lift's 1RM]; the first match wins. Names are the
// catalogue's lower-case English names.
export const RATIOS = {
  chest: [[/incline.*barbell|barbell.*incline/, 0.82], [/decline.*barbell|barbell.*decline/, 1.05], [/barbell.*bench press|bench press.*barbell|^bench press/, 1],
    [/dumbbell.*(press|bench)/, 0.4], [/(machine|lever|smith).*(chest|bench|press)/, 0.9], [/fly|flye|crossover|pec deck/, 0.2],
    [/push-?up|dip/, 0.75], [/cable.*press/, 0.5]],
  lats: [[/lat pulldown|pulldown/, 1], [/pull-?up|chin-?up/, 1.05], [/dumbbell.*row|one arm.*row/, 0.45], [/row/, 0.9], [/pullover/, 0.4]],
  'upper-back': [[/barbell.*row|bent over row/, 1], [/t-?bar/, 0.9], [/dumbbell.*row|one arm.*row/, 0.45], [/(cable|seated|machine|lever).*row/, 0.9],
    [/face pull|reverse fly|rear delt/, 0.3], [/shrug/, 1.1], [/pull-?up|chin-?up|pulldown/, 0.95]],
  'front-delts': [[/barbell.*(overhead|military|shoulder) press|standing.*press|^overhead press/, 1], [/dumbbell.*(shoulder|overhead).*press|arnold/, 0.38],
    [/(machine|lever|smith).*shoulder press/, 0.85], [/front raise/, 0.15], [/push press/, 1.1], [/bench press|incline/, 0.8]],
  'side-delts': [[/lateral raise|side raise/, 1], [/upright row/, 1.8], [/overhead|shoulder press|military/, 2.6], [/cable.*raise/, 0.9]],
  'rear-delts': [[/reverse fly|rear delt fly|rear lateral/, 1], [/face pull/, 1.2], [/reverse pec deck|reverse.*machine/, 1.3], [/row/, 1.8]],
  biceps: [[/barbell curl|ez.?bar curl|^curl/, 1], [/dumbbell.*curl|hammer curl/, 0.42], [/preacher/, 0.85], [/cable.*curl/, 0.8],
    [/chin-?up|pull-?up/, 1.6], [/row|pulldown/, 1.2]],
  triceps: [[/close.?grip bench/, 1], [/skull|lying.*extension|ez.?bar.*extension/, 0.55], [/pushdown|push down|rope.*extension/, 0.7],
    [/dip/, 1.1], [/overhead.*extension|french/, 0.5], [/bench press|press/, 0.9]],
  quadriceps: [[/front squat/, 0.8], [/(back )?squat/, 1], [/hack squat|leg press|sled/, 1.6], [/lunge|split squat|step.?up|bulgarian/, 0.4],
    [/leg extension/, 0.5], [/deadlift/, 1.1]],
  hamstring: [[/romanian|stiff.?leg/, 1], [/deadlift/, 1.2], [/leg curl|hamstring curl/, 0.5], [/good morning/, 0.6], [/hip thrust|bridge/, 0.9]],
  gluteal: [[/hip thrust|glute bridge/, 1], [/squat/, 0.8], [/deadlift/, 1], [/lunge|split squat|step.?up/, 0.3], [/kickback|abduct/, 0.3]],
  calves: [[/standing.*calf|calf raise/, 1], [/seated calf/, 0.7], [/leg press.*calf|donkey/, 1.2]],
  abs: [[/cable crunch|weighted crunch|crunch/, 1], [/sit-?up/, 0.8], [/leg raise|hanging/, 0.6], [/plank|roll/, 0.5]],
}

// No pattern matched: the equipment says roughly how a lift's 1RM compares with the barbell one.
export const FALLBACK = {
  barbell: 0.9, 'ez barbell': 0.9, weighted: 0.9, 'smith machine': 0.9, dumbbell: 0.4, kettlebell: 0.35,
  cable: 0.7, 'leverage machine': 0.8, 'body weight': 0.8, band: 0.3, 'resistance band': 0.3,
}
const FALLBACK_OTHER = 0.6

/** The ratio of one exercise's 1RM to `slug`'s reference lift. */
export function ratioFor(ex, slug) {
  const name = String(ex?.n || '').toLowerCase()
  for (const [re, ratio] of RATIOS[slug] || []) if (re.test(name)) return ratio
  const eq = String(ex?.eq || '').toLowerCase()
  const base = FALLBACK[eq] ?? FALLBACK_OTHER
  // A single-joint lift moves less than a compound one at the same equipment.
  return Object.keys(musclesOf(ex)).length >= 3 ? base : base * 0.6
}

/** Best estimated 1RM per exercise id over the window, in kg: { [id]: kg }. Side work counts per side. */
export function recentBest1RMs(S, now, days = STRENGTH_WINDOW_DAYS, opts = {}) {
  const cutoff = Number(now) - days * DAY
  const out = {}
  const unit = S?.unit === 'lb' ? 'lb' : 'kg'
  const o = { unit, bodyweightKg: opts.bodyweightKg, ...opts }
  for (const w of S?.workouts || []) {
    const ts = workoutAt(w)
    if (!Number.isFinite(ts) || ts < cutoff || ts > now) continue
    for (const entry of w.entries || []) {
      if (!entry?.id || isAssisted({ id: entry.id })) continue
      for (const set of entry.sets || []) {
        if (set?.done !== true || isWarmupRow(set)) continue
        const rows = isSideSet(set) ? [set.sides.L, set.sides.R].filter(x => x?.done === true) : [set]
        for (const row of rows) {
          const kg = setLoadKg(entry, { ...set, ...row }, w, o)
          const est = estimate1RM(kg, row.r)
          if (est != null && (!(out[entry.id] >= est))) out[entry.id] = est
        }
      }
    }
  }
  return out
}

/**
 * The reference-lift equivalent per main muscle: { [slug]: { kg, exId, ratio } } for the muscles
 * with any recent estimate, `kg` in kg. A helper muscle is credited at its muscle weight, so a
 * bench press says little about the triceps and a lot about the chest.
 */
export function muscleStrengthKg(S, now, opts = {}) {
  const best = recentBest1RMs(S, now, opts.days || STRENGTH_WINDOW_DAYS, opts)
  const out = {}
  for (const [id, est] of Object.entries(best)) {
    const ex = EXIDX[id]
    if (!ex) continue
    const weights = musclesOf(ex)
    for (const slug of Object.keys(REFERENCE_LIFT)) {
      const wt = weights[slug]
      if (!(wt > 0)) continue
      const ratio = ratioFor(ex, slug)
      const kg = est / ratio * Math.min(1, wt)   // the ratio is this lift over the reference, so divide
      if (!out[slug] || kg > out[slug].kg) out[slug] = { kg, exId: id, ratio }
    }
  }
  return out
}

/** kg in the profile's unit, rounded to the nearest whole number for the screen. */
export const toUnit = (kg, unit) => Math.round(unit === 'lb' ? kg / LB_TO_KG : kg)
