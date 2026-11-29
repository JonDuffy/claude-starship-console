import { expect, test } from 'claude-code/testing'

import { consoleFlags, duration, gigabytes, readDeckCondition, readDeckFeed, runway, starshipScene } from '../hooks/starship-scene'
import { NO_READOUTS } from '../hooks/readouts'

const NOW = Date.parse('2026-11-29T14:20:00Z')

const view = (deckFeed: unknown, readouts = {}) => ({
  readouts: { ...NO_READOUTS, diskFreeGb: 70, diskTotalGb: 494, cpuPercent: 40, cpuCores: 10, scannedAt: '16:45', ...readouts },
  isWorking: false,
  activeSubagents: 0,
  sweptAt: 0,
  now: NOW,
  deckFeed: readDeckFeed(deckFeed),
})

// What an older command-deck (0.1.1) sends: no split, no list of checks, no ranking.
const OLD_FEED = {
  liveSessions: 4,
  needsYou: 2,
  firstWaiting: 'api-service',
  prNumber: 41,
  checksFailing: 1,
  checksPassing: 2,
  checksRunning: 0,
  failedStep: 'lint / eslint',
  contextPercent: 39,
  fiveHourPercent: 12,
  sevenDayPercent: 49,
  costUsd: 107.05,
}

const FEED = {
  ...OLD_FEED,
  workingSessions: 1,
  idleSessions: 1,
  oldestWaitMinutes: 72,
  checks: ['pass', 'fail', 'pass'],
  fiveHourResetsAt: NOW + 40 * 60_000,
  fiveHourRunsOutAt: null,
  fiveHourResetsClock: '15:00',
  fiveHourRunsOutClock: null,
  diskFreeGb: 14,
  diskPerDayGb: 9,
  diskDaysToFull: 1.6,
  worktreeGb: 41,
  worktreeCount: 38,
  flagged: [
    { key: 'sessions', level: 'alert' },
    { key: 'checks', level: 'alert' },
    { key: 'disk', level: 'alert' },
  ],
}

test('with command-deck loaded, the column has three groups, ranked flags, and the waits named', () => {
  const source = starshipScene({ ...view(FEED), deckCondition: readDeckCondition({ level: 'alert', brief: '2 SESSIONS NEED YOU' }) })

  for (const words of ['>THIS MAC<', '>CLAUDE<', '>GITHUB<', '>IN WORKTREES<', '>38 FOLDERS<', '>OLDEST 72 MIN<', '>API-SERV… +1<']) {
    expect(source).toContain(words)
  }
  expect(source).toContain('>14<')
  expect(source).toContain('>DISK FREE −9/DAY<')
  expect(source).toContain('>FULL ~2 DAYS<')
  expect(source).toContain('>THIS BRANCH #41<')
  expect(source).toContain('>2/3<')
  expect(source).toContain('>FAIL ESLINT<')
  expect(source).toContain('>5H RESETS 15:00<')
  expect(source).toContain('>WEEK 49%<')
  // The head adds how many more want a look; each flagged row gets its rank.
  expect(source).toContain('>2 SESSIONS NEED YOU +2 MORE<')
  for (const rank of ['>1<', '>2<', '>3<']) {
    expect(source).toContain(rank)
  }
  // Alerts flood the row and breathe: the head and three rows.
  expect(source.match(/class="bad alarm"/g)?.length).toBe(4)
})

test('a caution floods only when it leads; the rest get a yellow cap', () => {
  const caution = {
    ...FEED,
    needsYou: 0,
    checksFailing: 0,
    checks: ['pass', 'pass'],
    diskFreeGb: 38,
    diskPerDayGb: 6,
    diskDaysToFull: 6.3,
    contextPercent: 82,
    flagged: [
      { key: 'disk', level: 'caution' },
      { key: 'context', level: 'caution' },
    ],
  }
  const source = starshipScene(view(caution))

  // One flooded row (190 wide) and one capped row (56 wide), both yellow.
  expect(source.match(/<path class="warn" d="M-173 \d+H0V/g)?.length).toBe(1)
  expect(source.match(/<path class="warn" d="M-173 \d+H-134V/g)?.length).toBe(1)
  expect(source).toContain('>FULL ~6 DAYS<')
  expect(source).toContain('>COMPACTS SOON<')
})

test('an older command-deck still draws: counts for the checks, no ranking, no trend', () => {
  const source = starshipScene(view(OLD_FEED))

  expect(source).toContain('>2 NEED YOU<')
  expect(source).toContain('>NO TREND YET<')
  expect(source).toContain('>MEASURED HOURLY<')
  expect(source).toContain('>2/3<')
  // With no ranking from the deck, the console flags only what it reads itself.
  expect(consoleFlags(view(OLD_FEED))).toEqual([])
})

test('without command-deck, the column keeps the Mac and GitHub rows only', () => {
  const source = starshipScene(view(undefined))

  expect(source).not.toContain('>CLAUDE<')
  expect(source).not.toContain('>THIS BRANCH')
  expect(source).toContain('>DISK FREE<')
  expect(source).toContain('>GITHUB<')
})

test('edge cases read plainly: no PR, nothing to merge, a full limit, a big disk', () => {
  const source = starshipScene(
    view(
      { ...FEED, prNumber: null, checks: [], checksFailing: 0, checksPassing: 0, fiveHourPercent: 100, diskFreeGb: 1240, diskPerDayGb: 0, diskDaysToFull: null, flagged: [{ key: 'limits', level: 'alert' }] },
      { reviewRequests: 0, openPullRequests: 0, approvedPullRequests: 0, changesRequestedPullRequests: 0 },
    ),
  )

  for (const words of ['>NO PR YET<', '>NONE<', '>5H LIMIT HIT<', '>BACK 15:00<', '>1.2<', '>TB<', '>NOT GROWING<']) {
    expect(source).toContain(words)
  }
  expect(source).not.toContain('null')
  expect(source).not.toContain('Infinity')
  expect(source).not.toContain('NaN')
})

test('numbers and times are written in round words', () => {
  expect(gigabytes(1240)).toEqual({ value: '1.2', unit: 'TB' })
  expect(gigabytes(8.44)).toEqual({ value: '8.4', unit: 'GB' })
  expect(gigabytes(182.4)).toEqual({ value: '182', unit: 'GB' })
  expect([duration(4), duration(72), duration(130), duration(180), duration(3 * 24 * 60)]).toEqual(['4 MIN', '72 MIN', '2 H 10 MIN', '3 H', '3 DAYS'])
  expect([runway(45.5), runway(6.3), runway(1.6), runway(0.5)]).toEqual(['~7 WEEKS', '~6 DAYS', '~2 DAYS', 'UNDER A DAY'])
})

test('words from the other mod are cleaned before they reach the markup', () => {
  const feed = readDeckFeed({ ...FEED, firstWaiting: '<script>x</script>', failedStep: 'a&b"c', prNumber: 'nine', flagged: [{ key: 'rm -rf', level: 'alert' }, { key: 'disk', level: 'caution' }] })

  expect(feed?.firstWaiting).toBe('SCRIPTX/SCRIPT')
  expect(feed?.failedStep).toBe('ABC')
  expect(feed?.prNumber).toBe(null)
  expect(feed?.flagged).toEqual([{ key: 'disk', level: 'caution' }])
  expect(readDeckFeed('nonsense')).toBe(null)
})
