// The console frame behind the conversation, built on the RIGHT edge: the
// app's sidebar covers the left edge, and the chat column sits in the middle.
// Sizes are screen points (no viewBox), so the bars keep their thickness on any
// window. The right-hand parts sit in nested svgs placed at 100% with overflow
// visible and draw at negative coordinates, so they hug the right and bottom
// edges. The top starts below the title bar and the bottom stays above the
// status row.
//
// The column is an instrument panel of one-line rows in three groups: this
// Mac, Claude, and GitHub. Each row has a small dark screen that shows what
// its number cannot (a split, a share, a pace), its number, and two short
// lines of words. Colour is kept for state: a group's own tone at rest, a
// yellow cap for a caution, and the whole row flooded for an alert or for the
// one caution that leads. Rows that want a look carry a rank tab in the same
// order as the condition in the head. Positions never move.

import { DEFAULT_PALETTE } from './palettes'
import type { ScenePalette } from './palettes'

import type { ConsoleReadouts } from '../types'

// How many processor scans the trace keeps: at one every half minute, the
// last eight minutes.
export const TRACE_LENGTH = 16

/**
 * The condition command-deck worked out, when that mod is loaded: one
 * condition for the deck's pane, its band and this console. The console then
 * shows it in its head in place of its own reading of the disk and processor.
 */
export type DeckCondition = { level: 'nominal' | 'caution' | 'alert'; brief: string }

export type RowKey = 'sessions' | 'checks' | 'disk' | 'limits' | 'memory' | 'context'
export type Flag = { key: RowKey; level: 'caution' | 'alert' }
type CheckState = 'pass' | 'fail' | 'running'

/**
 * command-deck's summary for this console, when that mod is loaded. Words are
 * already cleaned for the backdrop's markup by readDeckFeed. An older
 * command-deck sends only the first fields; the rest then read as unknown.
 */
export type DeckFeed = {
  liveSessions: number
  needsYou: number
  firstWaiting: string | null
  prNumber: number | null
  checksFailing: number
  checksPassing: number
  checksRunning: number
  failedStep: string | null
  contextPercent: number | null
  fiveHourPercent: number | null
  sevenDayPercent: number | null
  workingSessions: number | null
  idleSessions: number | null
  oldestWaitMinutes: number | null
  checks: CheckState[]
  fiveHourResetsAt: number | null
  fiveHourResetsClock: string | null
  fiveHourRunsOutClock: string | null
  diskFreeGb: number | null
  diskPerDayGb: number | null
  diskDaysToFull: number | null
  worktreeGb: number | null
  worktreeCount: number | null
  /** What wants a look, worst first; null from an older command-deck. */
  flagged: Flag[] | null
}

export type ConsoleView = {
  readouts: ConsoleReadouts
  isWorking: boolean
  activeSubagents: number
  /** Absent or null where command-deck is not loaded, or has written nothing yet. */
  deckCondition?: DeckCondition | null
  /** Absent or null where command-deck is not loaded: the console then draws its own rows alone. */
  deckFeed?: DeckFeed | null
  /** When the person last clicked the backdrop, in epoch milliseconds; 0 for never. */
  sweptAt: number
  /** The time of this drawing, in epoch milliseconds. */
  now: number
  /** This account's colours; absent means the default palette. */
  palette?: ScenePalette
}

export const DISK_CAUTION_GB = 50
export const DISK_ALERT_GB = 20
export const CPU_CAUTION_PERCENT = 90
export const CONTEXT_CAUTION_PERCENT = 70
// GitHub data older than this is said to be old under the column.
const GITHUB_STALE_MS = 10 * 60_000

export type Condition = { level: 'NOMINAL' | 'CAUTION' | 'ALERT' | 'UNKNOWN'; reason: string }

/** Gigabytes as the column writes them: one decimal under 10, terabytes from 1000. */
export function gigabytes(size: number): { value: string; unit: string } {
  if (size >= 1000) {
    return { value: (size / 1000).toFixed(1), unit: 'TB' }
  }

  return { value: size < 10 ? size.toFixed(1) : String(Math.round(size)), unit: 'GB' }
}

const gb = (size: number) => gigabytes(size).value + ' ' + gigabytes(size).unit

// The console's condition is read off the readouts, never set by hand: an
// alert means the disk really is nearly full, and with the disk unread the
// console does not claim to be fine.
export function consoleCondition(readouts: ConsoleReadouts): Condition {
  const { diskFreeGb, cpuPercent, scannedAt } = readouts

  if (diskFreeGb === null) {
    return { level: 'UNKNOWN', reason: scannedAt === null ? 'AWAITING FIRST SCAN' : 'DISK NOT READ' }
  }
  if (diskFreeGb < DISK_ALERT_GB) {
    return { level: 'ALERT', reason: `DISK ${gb(diskFreeGb)} FREE` }
  }
  if (diskFreeGb < DISK_CAUTION_GB) {
    return { level: 'CAUTION', reason: `DISK ${gb(diskFreeGb)} FREE` }
  }
  if (cpuPercent !== null && cpuPercent >= CPU_CAUTION_PERCENT) {
    return { level: 'CAUTION', reason: `CPU AT ${Math.round(cpuPercent)}%` }
  }

  if (cpuPercent === null) {
    return { level: 'NOMINAL', reason: 'CPU NOT READ' }
  }

  return { level: 'NOMINAL', reason: 'ALL SYSTEMS' }
}

// The head's reason line holds about this many capital letters.
const BRIEF_LENGTH = 30

// Words from another mod go into the backdrop's markup, so they are held to
// capitals, digits and plain punctuation, and cut to fit.
const markupWords = (value: unknown, length: number): string | null =>
  typeof value === 'string' ? value.toUpperCase().replace(/[^A-Z0-9 .%:/_~+-]/g, '').trim().slice(0, length) || null : null
const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const whole = (value: unknown): number => Math.max(0, Math.round(finite(value) ?? 0))
const wholeOrNull = (value: unknown): number | null => (finite(value) === null ? null : whole(value))

/**
 * Another mod's value, read as data: a condition only if it has a level this
 * console knows and words to show.
 */
export function readDeckCondition(value: unknown): DeckCondition | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const { level, brief } = value as { level?: unknown; brief?: unknown }
  const words = markupWords(brief, BRIEF_LENGTH) ?? ''

  return (level === 'nominal' || level === 'caution' || level === 'alert') && words !== '' ? { level, brief: words } : null
}

const ROW_KEYS: readonly RowKey[] = ['sessions', 'checks', 'disk', 'limits', 'memory', 'context']

function readFlags(value: unknown): Flag[] | null {
  if (!Array.isArray(value)) {
    return null
  }

  return value.filter(
    (flag): flag is Flag =>
      typeof flag === 'object' &&
      flag !== null &&
      ROW_KEYS.includes((flag as Flag).key) &&
      ((flag as Flag).level === 'caution' || (flag as Flag).level === 'alert'),
  )
}

/** Another mod's summary, read as data: numbers only where they are numbers, words cleaned. */
export function readDeckFeed(value: unknown): DeckFeed | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const feed = value as Record<string, unknown>
  const passing = whole(feed.checksPassing)
  const failing = whole(feed.checksFailing)
  const running = whole(feed.checksRunning)
  const listed = Array.isArray(feed.checks)
    ? feed.checks.filter((state): state is CheckState => state === 'pass' || state === 'fail' || state === 'running')
    : null

  return {
    liveSessions: whole(feed.liveSessions),
    needsYou: whole(feed.needsYou),
    firstWaiting: markupWords(feed.firstWaiting, 30),
    prNumber: finite(feed.prNumber),
    checksFailing: failing,
    checksPassing: passing,
    checksRunning: running,
    failedStep: markupWords(feed.failedStep, 30),
    contextPercent: finite(feed.contextPercent),
    fiveHourPercent: finite(feed.fiveHourPercent),
    sevenDayPercent: finite(feed.sevenDayPercent),
    workingSessions: wholeOrNull(feed.workingSessions),
    idleSessions: wholeOrNull(feed.idleSessions),
    oldestWaitMinutes: wholeOrNull(feed.oldestWaitMinutes),
    // An older feed has only the counts: the strip is drawn from them in order.
    checks: listed ?? [...Array<CheckState>(passing).fill('pass'), ...Array<CheckState>(running).fill('running'), ...Array<CheckState>(failing).fill('fail')],
    fiveHourResetsAt: finite(feed.fiveHourResetsAt),
    fiveHourResetsClock: markupWords(feed.fiveHourResetsClock, 9),
    fiveHourRunsOutClock: markupWords(feed.fiveHourRunsOutClock, 9),
    diskFreeGb: finite(feed.diskFreeGb),
    diskPerDayGb: finite(feed.diskPerDayGb),
    diskDaysToFull: finite(feed.diskDaysToFull),
    worktreeGb: finite(feed.worktreeGb),
    worktreeCount: wholeOrNull(feed.worktreeCount),
    flagged: readFlags(feed.flagged),
  }
}

/** What the console's head shows: command-deck's condition when there is one, else the console's own. */
export function headCondition(view: ConsoleView): Condition {
  const deck = view.deckCondition ?? null

  return deck === null
    ? consoleCondition(view.readouts)
    : { level: deck.level === 'alert' ? 'ALERT' : deck.level === 'caution' ? 'CAUTION' : 'NOMINAL', reason: deck.brief }
}

/**
 * What wants a look, worst first: command-deck's ranking when it sends one,
 * else the console's own reading of the disk and memory.
 */
export function consoleFlags(view: ConsoleView): Flag[] {
  const fromDeck = view.deckFeed?.flagged ?? null

  if (fromDeck !== null) {
    return fromDeck
  }
  const { diskFreeGb, memoryPressure } = view.readouts
  const flags: Flag[] = []

  if (diskFreeGb !== null && diskFreeGb < DISK_CAUTION_GB) {
    flags.push({ key: 'disk', level: diskFreeGb < DISK_ALERT_GB ? 'alert' : 'caution' })
  }
  // Warn is common on a busy Mac: it shows on the memory row, and only critical is flagged.
  if (memoryPressure === 'critical') {
    flags.push({ key: 'memory', level: 'alert' })
  }

  return flags.sort((a, b) => Number(a.level === 'caution') - Number(b.level === 'caution'))
}

/** A wait or an age in round words: 4 MIN, 1 H 12 MIN, 3 DAYS. */
export function duration(minutes: number): string {
  if (minutes < 100) {
    return `${Math.max(0, Math.round(minutes))} MIN`
  }
  if (minutes < 48 * 60) {
    const rest = Math.round(minutes % 60)

    return rest === 0 ? `${Math.floor(minutes / 60)} H` : `${Math.floor(minutes / 60)} H ${rest} MIN`
  }

  return `${Math.round(minutes / (24 * 60))} DAYS`
}

/** Days until full, in round words. */
export function runway(days: number): string {
  return days >= 14 ? `~${Math.round(days / 7)} WEEKS` : days >= 1.5 ? `~${Math.round(days)} DAYS` : 'UNDER A DAY'
}

const cut = (words: string, most: number) => (words.length <= most ? words : `${words.slice(0, most - 1)}…`)
const count = (value: number | null) => (value === null ? '-' : String(value))

// What the scene says, for a reader that cannot see it.
export function describeConsole(view: ConsoleView): string {
  const { readouts } = view
  const condition = headCondition(view)
  const feed = view.deckFeed ?? null

  return [
    `A sci-fi console frame of pastel bars with live readouts. Condition ${condition.level.toLowerCase()}: ${condition.reason.toLowerCase()}`,
    `disk ${readouts.diskFreeGb === null ? 'unknown' : `${gb(readouts.diskFreeGb)} free`}`,
    `claude memory ${readouts.claudeMemoryGb === null ? 'unknown' : gb(readouts.claudeMemoryGb)}`,
    `memory pressure ${readouts.memoryPressure ?? 'unknown'}`,
    ...(feed === null ? [] : [`sessions waiting on you ${feed.needsYou}`, `context ${feed.contextPercent === null ? 'unknown' : `${Math.round(feed.contextPercent)}%`}`]),
    `pull requests to review ${count(readouts.reviewRequests)}`,
    `your open pull requests ${count(readouts.openPullRequests)}`,
    view.isWorking ? 'Claude is working' : 'Claude is standing by',
  ].join(', ')
}

// ---- drawing

// The column, in screen points, placed from the right edge (x = 0).
const COLUMN = 190
const X0 = -COLUMN
const TEXT_RIGHT = -6
const FIRST_ROW_Y = 190
const ROW = 34
const ROW_GAP = 5
const CAP = 56
const GROUP = 26

// The screens are dark in both themes, so their marks keep the bright tones:
// the palette's dark-mode tones, and the alarm colours.
const SCREEN = '#0d0a08'
const GLOW = { warn: '#ffe14d', bad: '#ff5a64', white: '#ffffff' }

type Tone = 'mac' | 'claude' | 'github'
type RowState = 'ok' | 'caution' | 'alert'
type Box = { x: number; y: number; w: number; h: number }
type Row = {
  key?: RowKey
  tone: Tone
  screen: (box: Box, on: string) => string
  value: string
  unit?: string
  tag: string
  detail: string
}

const n = (value: number) => Number(value.toFixed(1))
const text = (words: string, x: number, y: number, size: number, cls: string, anchor = 'start', spacing = 0.3) =>
  `<text class="${cls}" x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}" letter-spacing="${spacing}">${words}</text>`

// A bar across the screen: the track, then the filled share in a colour.
const shareBar = (box: Box, share: number, fill: string, on: string) => {
  const left = box.x + 3
  const width = box.w - 6

  return (
    `<rect x="${left}" y="${box.y + 6}" width="${width}" height="${box.h - 12}" fill="${on}" opacity="0.3"/>` +
    `<rect x="${left}" y="${box.y + 6}" width="${n(width * Math.min(1, Math.max(0, share)))}" height="${box.h - 12}" fill="${fill}"/>`
  )
}

const screens = {
  // Time left on the disk, on a 0 to 30 day scale; full when it is not filling, empty when not known.
  runway: (share: number | null) => (box: Box, on: string) => (share === null ? shareBar(box, 0, on, on) : shareBar(box, share, on, on)),
  share: (share: number, fill: string | null) => (box: Box, on: string) => shareBar(box, share, fill ?? on, on),
  // Sessions that matter: red for each waiting, lit for each working, six at most.
  sessions: (waiting: number, working: number) => (box: Box, on: string) => {
    const dots = [...Array<string>(waiting).fill(GLOW.bad), ...Array<string>(working).fill(on)].slice(0, 6)
    const step = 6
    const left = box.x + (box.w - step * (dots.length - 1)) / 2

    return dots.map((fill, slot) => `<circle cx="${n(left + slot * step)}" cy="${box.y + box.h / 2}" r="${fill === GLOW.bad ? 2.8 : 2.1}" fill="${fill}"/>`).join('')
  },
  // Two limit bars: the 5-hour window on top with a white tick for the share of it gone, the week below.
  limits: (fiveHour: number | null, elapsed: number | null, sevenDay: number | null, isAhead: boolean) => (box: Box, on: string) => {
    const left = box.x + 3
    const width = box.w - 6
    const bar = (y: number, used: number | null, fill: string) =>
      `<rect x="${left}" y="${y}" width="${width}" height="5" fill="${on}" opacity="0.3"/>` +
      (used === null ? '' : `<rect x="${left}" y="${y}" width="${n((width * Math.min(100, used)) / 100)}" height="5" fill="${fill}"/>`)
    const tick = elapsed === null ? '' : `<path d="M${n(left + (width * elapsed) / 100)} ${box.y + 2}V${box.y + 11}" stroke="${GLOW.white}" stroke-width="1.6"/>`

    return bar(box.y + 4, fiveHour, isAhead ? GLOW.warn : on) + tick + bar(box.y + 12, sevenDay, on)
  },
  eye: (isLit: boolean) => (box: Box, on: string) => {
    const cx = box.x + box.w / 2
    const cy = box.y + box.h / 2
    const dim = isLit ? '' : ' opacity="0.3"'

    return `<path d="M${cx - 10} ${cy}Q${cx} ${cy - 8} ${cx + 10} ${cy}Q${cx} ${cy + 8} ${cx - 10} ${cy}Z" fill="none" stroke="${on}" stroke-width="1.5"${dim}/><circle cx="${cx}" cy="${cy}" r="2.7" fill="${on}"${dim}/>`
  },
  // Your pull requests, five marks at most: a tick for each approved, a cross for changes asked, a dot for the rest.
  prMarks: (open: number, approved: number, changes: number) => (box: Box, on: string) => {
    const marks = [...Array<string>(approved).fill('approved'), ...Array<string>(changes).fill('changes'), ...Array<string>(Math.max(0, open - approved - changes)).fill('waiting')].slice(0, 5)
    const step = 7
    const left = box.x + (box.w - step * (marks.length - 1)) / 2
    const cy = box.y + box.h / 2

    return marks
      .map((mark, slot) => {
        const cx = n(left + slot * step)

        if (mark === 'approved') return `<path d="M${cx - 2.8} ${cy + 0.3}L${cx - 0.8} ${cy + 2.4}L${cx + 2.8} ${cy - 2.4}" fill="none" stroke="${on}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
        if (mark === 'changes') return `<path d="M${cx - 2.2} ${cy - 2.2}L${cx + 2.2} ${cy + 2.2}M${cx + 2.2} ${cy - 2.2}L${cx - 2.2} ${cy + 2.2}" stroke="${GLOW.bad}" stroke-width="1.8" stroke-linecap="round"/>`

        return `<circle cx="${cx}" cy="${cy}" r="1.7" fill="${on}" opacity="0.6"/>`
      })
      .join('')
  },
  // One mark a check: a tick, a dashed ring while it runs, a red tile with a cross when it failed.
  checks: (states: readonly CheckState[]) => (box: Box, on: string) => {
    const shown = states.slice(0, 6)
    const step = Math.min(8, box.w / Math.max(1, shown.length))
    const left = box.x + (box.w - step * shown.length) / 2
    const cy = box.y + box.h / 2

    return shown
      .map((state, slot) => {
        const cx = n(left + slot * step + step / 2)

        if (state === 'fail') return `<rect x="${cx - 3.8}" y="${cy - 3.8}" width="7.6" height="7.6" rx="1.5" fill="${GLOW.bad}"/><path d="M${cx - 2} ${cy - 2}L${cx + 2} ${cy + 2}M${cx + 2} ${cy - 2}L${cx - 2} ${cy + 2}" stroke="${SCREEN}" stroke-width="1.6" stroke-linecap="round"/>`
        if (state === 'running') return `<circle cx="${cx}" cy="${cy}" r="2.5" fill="none" stroke="${on}" stroke-width="1.4" stroke-dasharray="2.2 1.6"/>`

        return `<path d="M${cx - 2.6} ${cy + 0.3}L${cx - 0.7} ${cy + 2.2}L${cx + 2.6} ${cy - 2.2}" fill="none" stroke="${on}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`
      })
      .join('')
  },
  empty: () => () => '',
}

type Group = { title: string; tone: Tone; rows: Row[] }

function macRows(view: ConsoleView): Row[] {
  const { readouts } = view
  const feed = view.deckFeed ?? null
  const free = feed?.diskFreeGb ?? readouts.diskFreeGb
  const perDay = feed?.diskPerDayGb ?? null
  const days = feed?.diskDaysToFull ?? null
  const isFilling = perDay !== null && days !== null
  const isSteady = perDay !== null && days === null
  const diskFlag = consoleFlags(view).find(flag => flag.key === 'disk')
  const shown = free === null ? null : gigabytes(free)
  let diskDetail = ''

  if (isFilling) {
    diskDetail = diskFlag === undefined ? runway(days) : `FULL ${runway(days)}`
  } else if (isSteady) {
    diskDetail = 'NOT GROWING'
  } else if (feed !== null) {
    diskDetail = 'NO TREND YET'
  }
  const memory = readouts.claudeMemoryGb
  const total = readouts.memoryTotalGb
  const pressure = readouts.memoryPressure
  const rows: Row[] = [
    {
      key: 'disk',
      tone: 'mac',
      screen: screens.runway(isFilling ? Math.min(1, days / 30) : isSteady ? 1 : null),
      value: shown?.value ?? '-',
      unit: shown?.unit,
      tag: isFilling && perDay >= 0.1 ? `DISK FREE −${perDay < 1 ? perDay.toFixed(1) : Math.round(perDay)}/DAY` : 'DISK FREE',
      detail: diskDetail,
    },
  ]

  if (feed !== null) {
    const worktrees = feed.worktreeGb === null ? null : gigabytes(feed.worktreeGb)

    rows.push({
      tone: 'mac',
      screen: screens.share(feed.worktreeGb === null || free === null ? 0 : feed.worktreeGb / (feed.worktreeGb + free), null),
      value: worktrees?.value ?? '-',
      unit: worktrees?.unit,
      tag: 'IN WORKTREES',
      detail: feed.worktreeCount === null ? 'MEASURED HOURLY' : `${feed.worktreeCount} FOLDERS`,
    })
  }
  rows.push({
    key: 'memory',
    tone: 'mac',
    screen: screens.share(memory === null || total === null ? 0 : memory / total, pressure === 'warn' || pressure === 'critical' ? GLOW.warn : null),
    value: memory === null ? '-' : gigabytes(memory).value,
    unit: memory === null ? undefined : 'GB',
    tag: 'CLAUDE RAM',
    detail: pressure === 'critical' ? 'PRESSURE CRITICAL' : pressure === 'warn' ? 'PRESSURE HIGH' : total === null ? '' : `OF ${Math.round(total)} GB`,
  })

  return rows
}

function claudeRows(feed: DeckFeed, view: ConsoleView): Row[] {
  const waiting = feed.needsYou
  const name = feed.firstWaiting ?? 'THIS SESSION'
  const wait = feed.oldestWaitMinutes === null ? '' : duration(feed.oldestWaitMinutes)
  const fiveHour = feed.fiveHourPercent
  const limitFlag = consoleFlags(view).find(flag => flag.key === 'limits')
  const elapsed = feed.fiveHourResetsAt === null ? null : Math.min(100, Math.max(0, 100 - ((feed.fiveHourResetsAt - view.now) / (5 * 3_600_000)) * 100))
  const isHit = fiveHour !== null && fiveHour >= 100
  const isAhead = limitFlag?.level === 'caution' && feed.fiveHourRunsOutClock !== null
  let limitTag = '5H LIMIT'

  if (isHit) {
    limitTag = '5H LIMIT HIT'
  } else if (isAhead) {
    limitTag = `5H OUT ~${feed.fiveHourRunsOutClock}`
  } else if (feed.fiveHourResetsClock !== null) {
    limitTag = `5H RESETS ${feed.fiveHourResetsClock}`
  }
  const context = feed.contextPercent

  return [
    {
      key: 'sessions',
      tone: 'claude',
      screen: screens.sessions(waiting, feed.workingSessions ?? 0),
      value: String(waiting > 0 ? waiting : (feed.workingSessions ?? feed.liveSessions)),
      tag: waiting > 1 ? (wait === '' ? `${waiting} NEED YOU` : `OLDEST ${wait}`) : waiting === 1 ? `NEEDS YOU${wait === '' ? '' : ` · ${wait}`}` : feed.workingSessions === null ? 'SESSIONS LIVE' : 'SESSIONS WORKING',
      detail: waiting > 1 ? `${cut(name, 9)} +${waiting - 1}` : waiting === 1 ? cut(name, 14) : feed.idleSessions === null ? 'NONE WAIT' : `${feed.idleSessions} IDLE`,
    },
    {
      key: 'limits',
      tone: 'claude',
      screen: screens.limits(fiveHour, elapsed, feed.sevenDayPercent, isAhead),
      value: fiveHour === null ? '-' : `${Math.round(fiveHour)}%`,
      tag: limitTag,
      detail:
        (isHit || isAhead) && feed.fiveHourResetsClock !== null
          ? `BACK ${feed.fiveHourResetsClock}`
          : `WEEK ${feed.sevenDayPercent === null ? '-' : `${Math.round(feed.sevenDayPercent)}%`}`,
    },
    {
      key: 'context',
      tone: 'claude',
      screen: screens.share((context ?? 0) / 100, null),
      value: context === null ? '-' : `${Math.round(context)}%`,
      tag: 'CONTEXT',
      detail: context !== null && context >= CONTEXT_CAUTION_PERCENT ? 'COMPACTS SOON' : 'THIS CHAT',
    },
  ]
}

function githubRows(view: ConsoleView): Row[] {
  const { readouts } = view
  const feed = view.deckFeed ?? null
  const review = readouts.reviewRequests
  const open = readouts.openPullRequests
  const approved = readouts.approvedPullRequests ?? 0
  const changes = readouts.changesRequestedPullRequests ?? 0
  let reviewDetail = 'NOT READ'

  if (review === 0) {
    reviewDetail = 'NONE'
  } else if (review !== null) {
    reviewDetail = readouts.oldestReviewRequestAt === null ? 'WAITING' : `OLDEST ${duration((view.now - readouts.oldestReviewRequestAt) / 60_000)}`
  }
  let mineDetail = 'NOT READ'

  if (open === 0) {
    mineDetail = 'NONE'
  } else if (open !== null) {
    mineDetail = changes > 0 ? `${approved} TO MERGE · ${changes} FIX` : `${approved} READY TO MERGE`
  }
  const rows: Row[] = [
    { tone: 'github', screen: screens.eye((review ?? 0) > 0), value: count(review), tag: 'PRS TO REVIEW', detail: reviewDetail },
    { tone: 'github', screen: screens.prMarks(open ?? 0, approved, changes), value: count(open), tag: 'MY OPEN PRS', detail: mineDetail },
  ]

  if (feed !== null) {
    const total = feed.checks.length
    const passed = feed.checks.filter(state => state === 'pass').length
    const step = feed.failedStep === null ? 'CHECK' : (feed.failedStep.split('/').at(-1)?.trim() ?? 'CHECK')
    let detail = total === 0 ? 'NO CHECKS' : 'ALL PASS'

    if (feed.checksFailing > 0) {
      detail = `FAIL ${cut(step, 10)}`
    } else if (feed.checksRunning > 0) {
      detail = `${feed.checksRunning} RUNNING`
    }
    rows.push(
      feed.prNumber === null
        ? { key: 'checks', tone: 'github', screen: screens.empty(), value: '–', tag: 'THIS BRANCH', detail: 'NO PR YET' }
        : { key: 'checks', tone: 'github', screen: screens.checks(feed.checks), value: `${passed}/${total}`, tag: `THIS BRANCH #${feed.prNumber}`, detail },
    )
  }

  return rows
}

export function consoleGroups(view: ConsoleView): Group[] {
  const feed = view.deckFeed ?? null

  return [
    { title: 'THIS MAC', tone: 'mac', rows: macRows(view) },
    ...(feed === null ? [] : [{ title: 'CLAUDE', tone: 'claude' as const, rows: claudeRows(feed, view) }]),
    { title: 'GITHUB', tone: 'github', rows: githubRows(view) },
  ]
}

// A redraw swaps the whole picture, which starts its animations afresh. A
// negative delay puts each loop where it would be had it run since the epoch,
// so a redraw carries on from the same point of the cycle.
const phase = (now: number, periodSeconds: number, offsetSeconds = 0) =>
  `-${((now / 1000 + periodSeconds - offsetSeconds) % periodSeconds).toFixed(2)}s`

const SWEEP_SECONDS = 1.6

const pill = (x: number, y: number, w: number, h: number, cls: string) =>
  `<path class="${cls}" d="M${x + h / 2} ${y}H${x + w}V${y + h}H${x + h / 2}A${h / 2} ${h / 2} 0 0 1 ${x + h / 2} ${y}Z"/>`

function drawColumn(view: ConsoleView, flags: readonly Flag[], glow: Record<Tone, string>): { markup: string; bottom: number } {
  const out: string[] = []
  let y = FIRST_ROW_Y

  for (const group of consoleGroups(view)) {
    out.push(
      `<path class="${group.tone}" d="M${X0} ${y + 20}V${y + 10}Q${X0} ${y} ${X0 + 10} ${y}H0V${y + 6}H${X0 + 16}Q${X0 + 8} ${y + 6} ${X0 + 8} ${y + 14}V${y + 20}Z"/>`,
      text(group.title, TEXT_RIGHT, y + 19, 12, `cond on-${group.tone}`, 'end', 2),
    )
    y += GROUP
    for (const row of group.rows) {
      const flag = row.key === undefined ? undefined : flags.find(found => found.key === row.key)
      const state: RowState = flag?.level ?? 'ok'
      const rank = flag === undefined ? 0 : flags.indexOf(flag) + 1
      const isFlooded = state === 'alert' || (state === 'caution' && rank === 1)
      const ink = isFlooded ? 'ink' : `on-${row.tone}`
      const box = { x: X0 + 13, y: y + 7, w: CAP - 18, h: ROW - 14 }

      out.push(
        isFlooded ? pill(X0, y, COLUMN, ROW, state === 'alert' ? 'bad alarm' : 'warn') : pill(X0, y, CAP, ROW, state === 'caution' ? 'warn' : row.tone),
        `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="3" fill="${SCREEN}"/>`,
        row.screen(box, glow[row.tone]),
        text(row.value, X0 + CAP + 5, y + 27, 23, `cond ${ink}`),
      )
      if (row.unit !== undefined) {
        out.push(text(row.unit, X0 + CAP + 6 + row.value.length * 10, y + 27, 10.5, `cond ${ink}`, 'start', 0.4))
      }
      out.push(text(row.tag, TEXT_RIGHT, y + 14, 10, `narrow ${ink}`, 'end'), text(row.detail, TEXT_RIGHT, y + 28, 11, `narrow ${ink}`, 'end'))
      if (rank > 0 && flags.length > 1) {
        out.push(
          `<rect class="${state === 'alert' ? 'bad' : 'warn'}" x="${X0 - 18}" y="${y}" width="13" height="${ROW}"/>`,
          text(String(rank), X0 - 11.5, y + 23, 15, 'cond ink', 'middle', 0),
        )
      }
      y += ROW + ROW_GAP
    }
  }

  return { markup: out.join('\n'), bottom: y }
}

export function starshipScene(view: ConsoleView): string {
  const condition = headCondition(view)
  const flags = consoleFlags(view)
  const { dark, light } = view.palette ?? DEFAULT_PALETTE.scene
  const headTone = condition.level === 'ALERT' ? 'bad alarm' : condition.level === 'CAUTION' ? 'warn' : 'frame'
  const more = view.deckFeed?.flagged != null && flags.length > 1 ? ` +${flags.length - 1} MORE` : ''
  const column = drawColumn(view, flags, { mac: dark.mac, claude: dark.claude, github: dark.github })
  const githubAt = view.readouts.githubCheckedAtMs
  let footnote = ''

  if (view.readouts.scannedAt === null) {
    footnote = 'AWAITING FIRST SCAN'
  } else if (githubAt !== null && view.now - githubAt >= GITHUB_STALE_MS) {
    footnote = `GITHUB DATA ${duration((view.now - githubAt) / 60_000)} OLD`
  }
  // A click sends one bright band down the column while the readouts are
  // read again. A redraw during its run picks it up where it was, and at
  // rest (reduced motion) it does not show.
  const sinceSweep = (view.now - view.sweptAt) / 1000
  const isSweeping = sinceSweep >= 0 && sinceSweep < SWEEP_SECONDS
  const sweepStyle = `.sweep { fill: #ffffff; opacity: 0; animation: sweep ${SWEEP_SECONDS}s linear 1 both; animation-delay: -${sinceSweep.toFixed(2)}s; }
.trail { opacity: 0.3; }
@keyframes sweep { 0% { opacity: 0.8; transform: translateY(0px); } 70% { opacity: 0.8; } 100% { opacity: 0; transform: translateY(1500px); } }`
  const sweepBand = `<g class="sweep"><rect class="trail" x="${X0 - 18}" y="${FIRST_ROW_Y - 40}" width="${COLUMN + 18}" height="36"/><rect x="${X0 - 18}" y="${FIRST_ROW_Y - 4}" width="${COLUMN + 18}" height="4"/></g>`

  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
<style>
.ground { fill: ${dark.ground}; }
.frame { fill: ${dark.frame}; }
.mac { fill: ${dark.mac}; }
.claude { fill: ${dark.claude}; }
.github { fill: ${dark.github}; }
.warn { fill: #ffe14d; }
.bad { fill: #ff5a64; }
.ink { fill: #000000; }
.on-mac { fill: ${dark.mac}; }
.on-claude { fill: ${dark.claude}; }
.on-github { fill: ${dark.github}; }
.cond { font-family: 'DIN Condensed', 'Arial Narrow', sans-serif; font-weight: bold; font-stretch: condensed; }
.narrow { font-family: 'Arial Narrow', sans-serif; font-weight: bold; }
.alarm { opacity: 1; animation: breathe 3s ease-in-out infinite; animation-delay: ${phase(view.now, 3)}; }
@keyframes breathe { 0% { opacity: 1; } 50% { opacity: 0.72; } 100% { opacity: 1; } }
.chase { opacity: 1; animation: chase 3s ease-in-out infinite; animation-delay: ${phase(view.now, 3)}; }
@keyframes chase { 0% { opacity: 1; } 12% { opacity: 0.3; } 30% { opacity: 1; } 100% { opacity: 1; } }
${isSweeping ? sweepStyle : ''}
@media (prefers-color-scheme: light) {
  .ground { fill: ${light.ground}; }
  .frame { fill: ${light.frame}; }
  .mac { fill: ${light.mac}; }
  .claude { fill: ${light.claude}; }
  .github { fill: ${light.github}; }
  .warn { fill: #e8c21a; }
  .bad { fill: #e04a57; }
  .on-mac, .on-claude, .on-github { fill: ${light.ink}; }
}
</style>
<rect class="ground" x="0" y="0" width="100%" height="100%"/>

<!-- top right elbow and its arm, which carry the condition of the console -->
<svg x="100%" y="0" overflow="visible">
<path class="${headTone}" d="M0 152Q0 56 -96 56H-300V90H-232Q-190 90 -190 132V182H0Z"/>
${text('CONDITION', -178, 122, 13, 'cond ink', 'start', 1)}
${text(condition.level, -178, 152, 32, 'cond ink', 'start', 1.5)}
${text(`${condition.reason}${more}`, -178, 172, 11.5, 'cond ink', 'start', 0.6)}
${pill(-420, 56, 112, 34, 'github')}
${view.readouts.scannedAt === null ? '' : text(view.readouts.scannedAt, -318, 79, 15, 'cond ink', 'end', 1)}

<!-- the column: three groups of rows, then a plain run to the bottom that pulses while Claude works -->
${column.markup}
<rect class="frame${view.isWorking ? ' chase' : ''}" x="-14" y="${column.bottom}" width="14" height="100%"/>
${isSweeping ? sweepBand : ''}
</svg>

<!-- bottom right: a thin bar, which speaks only when the readouts are old or not read yet -->
<svg x="100%" y="100%" overflow="visible">
<rect class="ground" x="${X0 - 18}" y="-30" width="${COLUMN + 18}" height="30"/>
<path class="frame" d="M0 -80V-52Q0 -30 -22 -30H-300V-46H-24Q-14 -46 -14 -56V-80Z"/>
${pill(-420, -46, 112, 16, 'github')}
${footnote === '' ? '' : text(footnote, -178, -56, 11, 'narrow on-github', 'start', 0.6)}
</svg>
</svg>`
}
