import { expect, test } from 'claude-code/testing'

import { consoleFeed } from '../hooks/features/condition'
import { diskTrend, withSample } from '../hooks/features/disk-trend'
import { worktreeRoots } from '../hooks/features/worktrees'

import type { DeckHeartbeat } from '../types'

const NOW = 1_800_000_000_000

const beat = (sessionId: string, state: DeckHeartbeat['state'], ageMs: number, repo = sessionId): DeckHeartbeat => ({
  version: 1,
  sessionId,
  repo,
  cwd: `/code/${repo}`,
  branch: 'main',
  state,
  waitingOn: null,
  since: NOW - 600_000,
  updatedAt: NOW - ageMs,
  activeSubagents: 0,
  costUsd: null,
})

test('the console feed counts live sessions and the ones waiting, and carries checks and usage', () => {
  const feed = consoleFeed({
    now: NOW,
    status: { isMainWorking: false, waitingOn: null, state: 'idle', since: 0 },
    ownSessionId: 'own',
    fleet: [
      beat('own', 'idle', 10_000, 'home'),
      beat('a', 'needs-you', 20_000, 'api-service'),
      beat('b', 'working', 30_000),
      beat('old', 'needs-you', 600_000),
      beat('gone', 'ended', 1_000),
    ],
    pr: {
      branch: 'main',
      reason: null,
      fetchedAt: NOW,
      pr: { number: 41, url: 'https://example.test/41', state: 'OPEN', review: '', checks: [
        { name: 'lint', state: 'fail' },
        { name: 'unit', state: 'pass' },
        { name: 'deploy', state: 'running' },
      ] },
      failure: { runId: 1, url: 'https://example.test/run/1', job: 'lint', step: 'eslint', line: null },
    },
    usage: {
      contextPercent: 39,
      rateLimits: [{ kind: 'seven_day', percentUsed: 49, resetsAt: null }, { kind: 'five_hour', percentUsed: 12, resetsAt: null }],
      costUsd: 107.05,
      topAgent: null,
    },
    freeGb: 38,
    diskTrend: { perDayGb: 6, daysToFull: 6.3 },
    memoryPressure: 'warn',
    worktrees: { gb: 41, count: 38 },
  })

  // own + a + b are fresh; "old" is stale and "gone" has ended.
  expect(feed.liveSessions).toBe(3)
  expect(feed.needsYou).toBe(1)
  expect(feed.firstWaiting).toBe('api-service')
  expect(feed.prNumber).toBe(41)
  expect([feed.checksFailing, feed.checksPassing, feed.checksRunning]).toEqual([1, 1, 1])
  expect(feed.failedStep).toBe('lint / eslint')
  expect([feed.contextPercent, feed.fiveHourPercent, feed.sevenDayPercent, feed.costUsd]).toEqual([39, 12, 49, 107.05])
  // The split of the live sessions, how long the one waiting has waited, and each check in order.
  expect([feed.workingSessions, feed.idleSessions, feed.oldestWaitMinutes]).toEqual([1, 1, 10])
  expect(feed.checks).toEqual(['fail', 'pass', 'running'])
  expect([feed.diskFreeGb, feed.diskPerDayGb, feed.diskDaysToFull, feed.worktreeGb, feed.worktreeCount]).toEqual([38, 6, 6.3, 41, 38])
  // The same ranking as the condition: the waiting session, the failed check, then the cautions.
  expect(feed.flagged).toEqual([
    { key: 'sessions', level: 'alert' },
    { key: 'checks', level: 'alert' },
    { key: 'disk', level: 'caution' },
  ])
})

test('the 5-hour limit carries its reset and, at the pace so far, when it runs out', () => {
  const now = Date.parse('2026-11-29T14:20:00Z')
  const feed = consoleFeed({
    now,
    status: { isMainWorking: true, waitingOn: null, state: 'working', since: now },
    ownSessionId: 'own',
    fleet: [],
    pr: { branch: null, pr: null, reason: null, fetchedAt: null, failure: null },
    usage: { contextPercent: 10, rateLimits: [{ kind: 'five_hour', percentUsed: 95, resetsAt: '2026-11-29T15:00:00Z' }], costUsd: null, topAgent: null },
    freeGb: 182,
    offsetMinutes: 0,
  })

  expect(feed.fiveHourResetsClock).toBe('15:00')
  expect(feed.fiveHourRunsOutClock).toBe('14:33')
  expect(feed.flagged).toEqual([{ key: 'limits', level: 'caution' }])
  expect([feed.workingSessions, feed.idleSessions]).toEqual([1, 0])
})

test('the disk trend needs a sample six hours old, keeps one per half hour, and says when the disk is not filling', () => {
  const hour = 3_600_000
  const now = 100 * hour
  let history = withSample([], now - 30 * hour, 60)

  history = withSample(history, now - 30 * hour + 60_000, 59.9)
  // One sample per half hour: the second reading in the same half hour is not kept.
  expect(history).toEqual([[now - 30 * hour, 60]])
  expect(diskTrend(withSample([], now - 2 * hour, 40), now, 38)).toEqual({ perDayGb: null, daysToFull: null })
  // 60 GB 30 hours ago, 52.5 GB now: 6 GB a day, 8.75 days to full.
  expect(diskTrend(history, now, 52.5)).toEqual({ perDayGb: 6, daysToFull: 8.75 })
  // Space coming back is not filling.
  expect(diskTrend(history, now, 70).daysToFull).toBe(null)
  // Samples older than eight days are dropped.
  expect(withSample([[now - 9 * 24 * hour, 80]], now, 50)).toEqual([[now, 50]])
})

test('worktree folders are found from the working directory of each session, each once', () => {
  expect(
    worktreeRoots([
      { cwd: '/code/api-service/.claude/worktrees/dns' },
      { cwd: '/code/api-service/.claude/worktrees/auth' },
      { cwd: '/code/web' },
    ]),
  ).toEqual(['/code/api-service/.claude/worktrees', '/code/web/.claude/worktrees'])
})

test('this session waiting counts too, and no PR reads as null', () => {
  const feed = consoleFeed({
    now: NOW,
    status: { isMainWorking: false, waitingOn: 'A plan waits.', state: 'needs-you', since: NOW },
    ownSessionId: 'own',
    fleet: [],
    pr: { branch: null, pr: null, reason: null, fetchedAt: null, failure: null },
    usage: { contextPercent: null, rateLimits: [], costUsd: null, topAgent: null },
    freeGb: null,
  })

  expect(feed.liveSessions).toBe(1)
  expect(feed.needsYou).toBe(1)
  expect(feed.prNumber).toBe(null)
  expect(feed.fiveHourPercent).toBe(null)
})
