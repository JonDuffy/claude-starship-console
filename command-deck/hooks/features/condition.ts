// The deck's one condition: nominal, caution or alert, with the reason always
// named. It is worked out here and nowhere else. The pane's frame, the band
// above the prompt and the console in terminal-looks all draw from the value
// this file writes, and the console ranks its readouts in the same order.
//
// What wants a look, worst first (alerts before cautions, then this order):
//   sessions  alert    a session waits on the person
//   checks    alert    this branch's pull request has a failing check
//   disk      alert    under 20 GB free, or full in under 2 days
//             caution  full in under 7 days; with no trend yet, under 50 GB free
//   limits    alert    a rate limit is used up
//             caution  at the pace so far it runs out before it resets
//                      (with no reset time known: at 80% or more)
//   memory    alert    macOS memory pressure is critical (warn is common on a busy Mac,
//                      so it shows on the console's memory row only)
//   context   caution  this conversation's context is 70% full or more

import type { EngineInterface } from 'claude-code'

import { clockTimeFrom, cut, lookUp } from '../lib/format'
import {
  readFleetBoard,
  readFreeGb,
  readMemoryPressure,
  readPr,
  readStatus,
  readUsage,
  readUtcOffsetMinutes,
  writeCondition,
  writeConsoleFeed,
} from '../state'
import { NO_TREND, readDiskTrend } from './disk-trend'
import type { DiskTrend } from './disk-trend'
import { ownSessionId, rankFleet } from './fleet'
import { readWorktreeSize } from './worktrees'
import type { WorktreeSize } from './worktrees'

import type {
  DeckCondition,
  DeckConsoleFeed,
  DeckFlag,
  DeckHeartbeat,
  DeckPrReadout,
  DeckRateLimit,
  DeckStatus,
  DeckUsage,
} from '../../types'

export const DISK_ALERT_GB = 20
export const DISK_CAUTION_GB = 50
export const DISK_ALERT_DAYS = 2
export const DISK_CAUTION_DAYS = 7
export const LIMIT_CAUTION_PERCENT = 80
// Under this share used, a pace says too little to warn on.
export const LIMIT_PACE_FROM_PERCENT = 50
export const CONTEXT_CAUTION_PERCENT = 70

const LIMIT_NAMES: Record<string, string> = { five_hour: '5h', seven_day: '7d', spend_limit: 'spend' }
const LIMIT_WINDOWS_MS: Record<string, number> = { five_hour: 5 * 3_600_000, seven_day: 7 * 24 * 3_600_000 }

export type ConditionInputs = {
  now: number
  /** This session's id, so its own heartbeat is not counted a second time. */
  ownSessionId: string | null
  status: DeckStatus
  fleet: readonly DeckHeartbeat[]
  pr: DeckPrReadout
  usage: DeckUsage
  freeGb: number | null
  diskTrend?: DiskTrend
  memoryPressure?: 'normal' | 'warn' | 'critical' | null
  /** The Mac's offset from UTC, for clock times in the reasons. */
  offsetMinutes?: number | null
}

type Finding = DeckFlag & { reason: string; brief: string }

/** The other sessions that wait on the person now, longest wait first. */
export function waitingSessions(inputs: Pick<ConditionInputs, 'fleet' | 'now' | 'ownSessionId'>): DeckHeartbeat[] {
  return rankFleet(inputs.fleet, inputs.now)
    .filter(row => !row.isStale && row.state === 'needs-you' && row.sessionId !== inputs.ownSessionId)
    .sort((a, b) => a.since - b.since)
}

// One decimal where the thresholds are, so 19.9 GB is not written as the 20 it is under.
const gigabytes = (size: number) => (size < DISK_ALERT_GB ? size.toFixed(1) : String(Math.round(size)))

/** Days until full, in round words: about 6 days, about 3 weeks. */
export function runway(days: number): string {
  return days >= 14 ? `~${Math.round(days / 7)} WEEKS` : days >= 1.5 ? `~${Math.round(days)} DAYS` : 'UNDER A DAY'
}

/**
 * When a rate limit runs out at the pace so far, in epoch milliseconds: the
 * window began its length before the reset, and use so far is spread over
 * the time since. Null when the reset or the window is not known, or too
 * little is used to say.
 */
export function limitRunsOutAt(limit: DeckRateLimit, now: number): number | null {
  const resetsAt = limit.resetsAt === null ? Number.NaN : Date.parse(limit.resetsAt)
  const windowMs = lookUp(LIMIT_WINDOWS_MS, limit.kind)

  if (!Number.isFinite(resetsAt) || windowMs === undefined || limit.percentUsed <= 0) {
    return null
  }
  const startedAt = resetsAt - windowMs
  const elapsed = now - startedAt

  return elapsed > 0 ? startedAt + (elapsed * 100) / limit.percentUsed : null
}

function limitFindings(inputs: ConditionInputs): Finding[] {
  const found: Finding[] = []

  for (const limit of inputs.usage.rateLimits) {
    const name = lookUp(LIMIT_NAMES, limit.kind) ?? limit.kind
    const resetsAt = limit.resetsAt === null ? Number.NaN : Date.parse(limit.resetsAt)
    const reset = Number.isFinite(resetsAt) ? clockTimeFrom(resetsAt, inputs.now, inputs.offsetMinutes ?? null) : null
    const runsOutAt = limitRunsOutAt(limit, inputs.now)

    if (limit.percentUsed >= 100) {
      found.push({
        key: 'limits',
        level: 'alert',
        reason: `The ${name} limit is used up${reset === null ? '' : ` until ${reset}`}`,
        brief: `${name.toUpperCase()} LIMIT HIT`,
      })
    } else if (runsOutAt !== null && Number.isFinite(resetsAt)) {
      if (limit.percentUsed >= LIMIT_PACE_FROM_PERCENT && runsOutAt < resetsAt) {
        const out = clockTimeFrom(runsOutAt, inputs.now, inputs.offsetMinutes ?? null)

        found.push({
          key: 'limits',
          level: 'caution',
          reason: `The ${name} limit is at ${Math.round(limit.percentUsed)}% and runs out about ${out}, before it resets at ${reset}`,
          brief: `${name.toUpperCase()} LIMIT OUT ~${out}`,
        })
      }
    } else if (limit.percentUsed >= LIMIT_CAUTION_PERCENT) {
      found.push({
        key: 'limits',
        level: 'caution',
        reason: `The ${name} limit is at ${Math.round(limit.percentUsed)}%`,
        brief: `${name.toUpperCase()} LIMIT ${Math.round(limit.percentUsed)}%`,
      })
    }
  }

  return found
}

function diskFinding(inputs: ConditionInputs): Finding | null {
  const { freeGb } = inputs
  const { perDayGb, daysToFull } = inputs.diskTrend ?? NO_TREND

  if (freeGb === null) {
    return null
  }
  const losing = perDayGb === null ? '' : `, losing ${perDayGb.toFixed(1)} GB a day`
  const full = daysToFull === null ? null : runway(daysToFull)

  if (freeGb < DISK_ALERT_GB || (daysToFull !== null && daysToFull < DISK_ALERT_DAYS)) {
    return {
      key: 'disk',
      level: 'alert',
      reason: full === null ? `Disk ${gigabytes(freeGb)} GB free, under ${DISK_ALERT_GB} GB` : `Disk full in ${full.toLowerCase()}: ${gigabytes(freeGb)} GB free${losing}`,
      brief: full === null ? `DISK ${gigabytes(freeGb)} GB FREE` : `DISK FULL IN ${full}`,
    }
  }
  if (daysToFull !== null ? daysToFull < DISK_CAUTION_DAYS : perDayGb === null && freeGb < DISK_CAUTION_GB) {
    return {
      key: 'disk',
      level: 'caution',
      reason: full === null ? `Disk ${gigabytes(freeGb)} GB free, under ${DISK_CAUTION_GB} GB` : `Disk full in ${full.toLowerCase()}: ${gigabytes(freeGb)} GB free${losing}`,
      brief: full === null ? `DISK ${gigabytes(freeGb)} GB FREE` : `DISK FULL IN ${full}`,
    }
  }

  return null
}

/** Everything that wants a look now, worst first. */
export function findings(inputs: ConditionInputs): Finding[] {
  const found: Finding[] = []
  const others = waitingSessions(inputs)
  const waiting = others.length + (inputs.status.waitingOn === null ? 0 : 1)

  if (waiting > 1) {
    found.push({ key: 'sessions', level: 'alert', reason: `${waiting} sessions need you`, brief: `${waiting} SESSIONS NEED YOU` })
  } else if (inputs.status.waitingOn !== null) {
    found.push({ key: 'sessions', level: 'alert', reason: `This session needs you: ${cut(inputs.status.waitingOn, 80)}`, brief: 'THIS SESSION WAITS' })
  } else if (others[0] !== undefined) {
    found.push({
      key: 'sessions',
      level: 'alert',
      reason: `${others[0].repo} needs you${others[0].waitingOn === null ? '' : `: ${cut(others[0].waitingOn, 80)}`}`,
      brief: `${cut(others[0].repo, 16).toUpperCase()} NEEDS YOU`,
    })
  }
  const failing = inputs.pr.pr?.state === 'OPEN' ? inputs.pr.pr.checks.filter(check => check.state === 'fail') : []

  if (inputs.pr.pr !== null && failing.length > 0) {
    found.push({
      key: 'checks',
      level: 'alert',
      reason: `CI failing on PR #${inputs.pr.pr.number}: ${cut(failing.map(check => check.name).join(', '), 60)}`,
      brief: `CI FAILED ON PR ${inputs.pr.pr.number}`,
    })
  }
  const disk = diskFinding(inputs)

  if (disk !== null) {
    found.push(disk)
  }
  found.push(...limitFindings(inputs))
  if (inputs.memoryPressure === 'critical') {
    found.push({ key: 'memory', level: 'alert', reason: 'Memory pressure is critical', brief: 'MEMORY PRESSURE CRITICAL' })
  }
  if (inputs.usage.contextPercent !== null && inputs.usage.contextPercent >= CONTEXT_CAUTION_PERCENT) {
    found.push({
      key: 'context',
      level: 'caution',
      reason: `This conversation's context is ${Math.round(inputs.usage.contextPercent)}% full, near compaction`,
      brief: 'CONTEXT NEAR COMPACTION',
    })
  }

  // Alerts first; within a level, the order above. Array sort is stable.
  return found.sort((a, b) => Number(a.level === 'caution') - Number(b.level === 'caution'))
}

// Nominal still says what it rests on, and what it could not read.
function nominalReason(inputs: ConditionInputs): string {
  const found = inputs.pr.pr
  let checks = 'no pull request on this branch'

  if (inputs.pr.reason !== null) {
    checks = 'pull request not read'
  } else if (found !== null && found.state !== 'OPEN') {
    checks = `PR #${found.number} ${found.state.toLowerCase()}`
  } else if (found !== null) {
    const isRunning = found.checks.some(check => check.state === 'running')
    const isPassing = found.checks.some(check => check.state === 'pass')

    checks = isRunning ? 'checks running' : isPassing ? 'checks pass' : 'no checks'
  }
  const disk = inputs.freeGb === null ? 'disk not read' : `${gigabytes(inputs.freeGb)} GB free`

  return `Nothing waits on you, ${checks}, ${disk}`
}

/** The condition, from what is known now. The worst finding leads; the next one follows it. */
export function judgeCondition(inputs: ConditionInputs): DeckCondition {
  const [first, second] = findings(inputs)

  if (first === undefined) {
    return { level: 'nominal', reason: `${nominalReason(inputs)}.`, brief: 'NOTHING WAITS' }
  }

  // A reason may end in what a session said it waits on, which often ends a sentence already.
  const plain = (reason: string) => reason.replace(/[.\s]+$/, '')
  // The second reason runs on in the same sentence, so its first letter drops to lower case, unless it starts a capital word like CI.
  const isCapitalWord = second !== undefined && /^[A-Z]{2}/.test(second.reason)
  const also =
    second === undefined ? '' : `. Also: ${isCapitalWord ? second.reason.charAt(0) : second.reason.charAt(0).toLowerCase()}${plain(second.reason).slice(1)}`

  return { level: first.level, reason: `${plain(first.reason)}${also}.`, brief: first.brief }
}

/** The console's summary of the deck: the fleet, this branch's checks, the usage and the disk, as plain values. */
export function consoleFeed(inputs: ConditionInputs & { worktrees?: WorktreeSize | null }): DeckConsoleFeed {
  const live = rankFleet(inputs.fleet, inputs.now).filter(row => !row.isStale)
  const others = live.filter(row => row.sessionId !== inputs.ownSessionId)
  const waiting = waitingSessions(inputs)
  const isOwnWaiting = inputs.status.state === 'needs-you'
  const checks = inputs.pr.pr?.checks ?? []
  const count = (state: string) => checks.filter(check => check.state === state).length
  const limit = (kind: string) => inputs.usage.rateLimits.find(found => found.kind === kind) ?? null
  const fiveHour = limit('five_hour')
  const fiveHourResetsAt = fiveHour?.resetsAt == null ? Number.NaN : Date.parse(fiveHour.resetsAt)
  const failure = inputs.pr.failure
  const sinces = [...waiting.map(row => row.since), ...(isOwnWaiting && inputs.status.since > 0 ? [inputs.status.since] : [])]
  const trend = inputs.diskTrend ?? NO_TREND
  const runsOutAt = fiveHour === null ? null : limitRunsOutAt(fiveHour, inputs.now)
  const offset = inputs.offsetMinutes ?? null

  return {
    liveSessions: others.length + 1,
    needsYou: waiting.length + (isOwnWaiting ? 1 : 0),
    firstWaiting: waiting[0]?.repo ?? null,
    prNumber: inputs.pr.pr?.number ?? null,
    checksFailing: count('fail'),
    checksPassing: count('pass'),
    checksRunning: count('running'),
    failedStep: failure === null ? null : `${failure.job} / ${failure.step}`,
    contextPercent: inputs.usage.contextPercent,
    fiveHourPercent: fiveHour?.percentUsed ?? null,
    sevenDayPercent: limit('seven_day')?.percentUsed ?? null,
    costUsd: inputs.usage.costUsd,
    workingSessions: others.filter(row => row.state === 'working').length + (inputs.status.state === 'working' ? 1 : 0),
    idleSessions: others.filter(row => row.state === 'idle').length + (inputs.status.state === 'idle' ? 1 : 0),
    oldestWaitMinutes: sinces.length === 0 ? null : Math.max(0, Math.floor((inputs.now - Math.min(...sinces)) / 60_000)),
    checks: checks.map(check => check.state).filter(state => state !== 'skipped'),
    fiveHourResetsAt: Number.isFinite(fiveHourResetsAt) ? fiveHourResetsAt : null,
    fiveHourRunsOutAt: runsOutAt,
    fiveHourResetsClock: Number.isFinite(fiveHourResetsAt) ? clockTimeFrom(fiveHourResetsAt, inputs.now, offset) : null,
    fiveHourRunsOutClock: runsOutAt === null ? null : clockTimeFrom(runsOutAt, inputs.now, offset),
    diskFreeGb: inputs.freeGb,
    diskPerDayGb: trend.perDayGb,
    diskDaysToFull: trend.daysToFull,
    worktreeGb: inputs.worktrees?.gb ?? null,
    worktreeCount: inputs.worktrees?.count ?? null,
    flagged: findings(inputs).map(({ key, level }) => ({ key, level })),
  }
}

/** Works the condition out again from the session's values, and writes it when it changed. */
export async function syncCondition($: EngineInterface): Promise<void> {
  const [now, status, board, pr, usage, freeGb, memoryPressure, offsetMinutes, worktrees] = await Promise.all([
    $.clock.now(),
    readStatus($),
    readFleetBoard($),
    readPr($),
    readUsage($),
    readFreeGb($),
    readMemoryPressure($),
    readUtcOffsetMinutes($),
    readWorktreeSize($),
  ])
  const own = await ownSessionId($)
  const diskTrend = await readDiskTrend($, now, freeGb)
  const inputs = { now, ownSessionId: own, status, fleet: board.entries, pr, usage, freeGb, diskTrend, memoryPressure, offsetMinutes }

  await writeCondition($, judgeCondition(inputs))
  await writeConsoleFeed($, consoleFeed({ ...inputs, worktrees }))
}
