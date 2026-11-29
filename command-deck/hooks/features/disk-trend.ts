// The disk's trend: how fast free space is going, and so how long until the
// disk is full. Every session reads the disk once a minute; one sample per
// half hour is kept in the plugin's store, shared by all sessions, for eight
// days. Two sessions may write the same half hour at once; either sample does.

import type { EngineInterface } from 'claude-code'

export type DiskSample = [atMs: number, freeGb: number]
export type DiskTrend = { perDayGb: number | null; daysToFull: number | null }

const HISTORY_KEY = 'diskHistory-1'
const BUCKET_MS = 30 * 60_000
const KEEP_MS = 8 * 24 * 3_600_000
// The rate is measured against a sample at least this old, and at most the far one.
const SHORTEST_SPAN_MS = 6 * 3_600_000
const FARTHEST_SPAN_MS = 36 * 3_600_000
// Losing less than this a day counts as not growing.
const STEADY_GB_PER_DAY = 0.1

export const NO_TREND: DiskTrend = { perDayGb: null, daysToFull: null }

/** The kept samples, read as data: pairs of numbers only. */
export function readHistory(value: unknown): DiskSample[] {
  return Array.isArray(value)
    ? value.filter(
        (pair): pair is DiskSample =>
          Array.isArray(pair) && pair.length === 2 && pair.every(part => typeof part === 'number' && Number.isFinite(part)),
      )
    : []
}

/** The history with this reading added: one sample per half hour, the last eight days. */
export function withSample(history: readonly DiskSample[], now: number, freeGb: number): DiskSample[] {
  const kept = history.filter(([at]) => now - at < KEEP_MS)
  const last = kept.at(-1)

  return last !== undefined && Math.floor(last[0] / BUCKET_MS) === Math.floor(now / BUCKET_MS) ? kept : [...kept, [now, freeGb]]
}

/**
 * Loss per day, from the oldest sample between 6 and 36 hours old to the
 * reading now. Null until there is such a sample. Days to full is null
 * when the disk is not filling.
 */
export function diskTrend(history: readonly DiskSample[], now: number, freeGb: number | null): DiskTrend {
  if (freeGb === null) {
    return NO_TREND
  }
  const reference = history.find(([at]) => now - at <= FARTHEST_SPAN_MS && now - at >= SHORTEST_SPAN_MS)

  if (reference === undefined) {
    return NO_TREND
  }
  const days = (now - reference[0]) / (24 * 3_600_000)
  const perDayGb = (reference[1] - freeGb) / days

  return { perDayGb, daysToFull: perDayGb >= STEADY_GB_PER_DAY ? freeGb / perDayGb : null }
}

export async function recordDiskSample($: EngineInterface, now: number, freeGb: number | null): Promise<void> {
  if (freeGb === null) {
    return
  }
  const history = readHistory(await $.store.get(HISTORY_KEY))
  const next = withSample(history, now, freeGb)

  if (next.length !== history.length) {
    await $.store.set(HISTORY_KEY, next)
  }
}

export async function readDiskTrend($: EngineInterface, now: number, freeGb: number | null): Promise<DiskTrend> {
  return diskTrend(readHistory(await $.store.get(HISTORY_KEY)), now, freeGb)
}
