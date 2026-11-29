// The size of Claude's worktrees: the usual answer to "what is filling the
// disk". The folders are found from the sessions' heartbeats: each repository
// a session works in, and its `.claude/worktrees` folder. `du` over them is
// slow, so one session measures at most once an hour, and every session reads
// that answer from the plugin's store.

import type { EngineInterface } from 'claude-code'

import { readFolderKb, run } from '../lib/host'

import type { DeckHeartbeat } from '../../types'

export type WorktreeSize = { gb: number; count: number }
type Kept = { atMs: number; claimedAtMs: number; size: WorktreeSize | null }

const KEY = 'worktrees-1'
const MEASURE_EVERY_MS = 3_600_000
// A session that claimed the measuring and then went away frees it after this.
const CLAIM_MS = 15 * 60_000

/** The worktree folders under the repositories the sessions work in, each once. */
export function worktreeRoots(fleet: readonly Pick<DeckHeartbeat, 'cwd'>[]): string[] {
  const roots = fleet.map(({ cwd }) => {
    const inside = /^(.*?)\/\.claude\/worktrees(\/|$)/.exec(cwd)

    return inside === null ? `${cwd.replace(/\/+$/, '')}/.claude/worktrees` : `${inside[1]}/.claude/worktrees`
  })

  return [...new Set(roots)].sort()
}

function readKept(value: unknown): Kept {
  const kept = (typeof value === 'object' && value !== null ? value : {}) as Partial<Kept>
  const size = kept.size
  const isSize = typeof size === 'object' && size !== null && typeof size.gb === 'number' && typeof size.count === 'number'

  return {
    atMs: typeof kept.atMs === 'number' ? kept.atMs : 0,
    claimedAtMs: typeof kept.claimedAtMs === 'number' ? kept.claimedAtMs : 0,
    size: isSize ? { gb: size.gb, count: size.count } : null,
  }
}

export async function readWorktreeSize($: EngineInterface): Promise<WorktreeSize | null> {
  return readKept(await $.store.get(KEY)).size
}

/** Measures the worktrees when the last answer is an hour old and no other session is measuring. */
export async function measureWorktrees($: EngineInterface, now: number, fleet: readonly DeckHeartbeat[]): Promise<void> {
  const kept = readKept(await $.store.get(KEY))

  if (now - kept.atMs < MEASURE_EVERY_MS || now - kept.claimedAtMs < CLAIM_MS) {
    return
  }
  await $.store.set(KEY, { ...kept, claimedAtMs: now })
  let kb: number | null = 0
  let count = 0

  for (const root of worktreeRoots(fleet)) {
    const listed = await run($, ['/bin/ls', '-1', root], { timeoutMs: 5_000 })

    if (listed.exitCode !== 0) {
      continue
    }
    count += listed.stdout.split('\n').filter(line => line.trim() !== '').length
    const measured = (await readFolderKb($, root)).kb

    // One folder that could not be measured makes the total unknown, not smaller.
    kb = kb === null || measured === null ? null : kb + measured
  }
  await $.store.set(KEY, { atMs: now, claimedAtMs: now, size: kb === null ? null : { gb: (kb * 1024) / 1e9, count } })
}
