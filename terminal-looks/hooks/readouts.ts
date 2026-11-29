// The live readouts of the starship console: what each one runs on the Mac
// and how its answer is read. No readout may break the scene, so one that
// cannot be read is null, and nothing here throws.

import type { AgentInfo, EngineInterface } from 'claude-code'

import type { ConsoleReadouts } from '../types'

export const NO_READOUTS: ConsoleReadouts = {
  diskFreeGb: null,
  diskTotalGb: null,
  cpuPercent: null,
  cpuTrace: [],
  cpuCores: null,
  claudeProcesses: null,
  claudeMemoryGb: null,
  memoryTotalGb: null,
  memoryPressure: null,
  reviewRequests: null,
  oldestReviewRequestAt: null,
  openPullRequests: null,
  approvedPullRequests: null,
  changesRequestedPullRequests: null,
  scannedAt: null,
  githubCheckedAt: null,
  githubCheckedAtMs: null,
}

// Read from df's POSIX table: the second column is the size and the fourth
// what is free, both in kibibytes. Gigabytes are decimal, as Finder counts.
export function parseDisk(dfOutput: string): { freeGb: number; totalGb: number } | null {
  const columns = dfOutput.trim().split('\n').at(-1)?.trim().split(/\s+/) ?? []
  const totalKib = Number(columns[1])
  const freeKib = Number(columns[3])

  if (!(totalKib > 0) || !(freeKib >= 0)) {
    return null
  }

  return { freeGb: (freeKib * 1024) / 1e9, totalGb: (totalKib * 1024) / 1e9 }
}

// ps prints one percentage per process, each of one core. Their sum over the
// number of cores is the share of the whole machine in use.
export function parseCpuPercent(psOutput: string, cores: number): number | null {
  const shares = psOutput.split('\n').map(line => Number(line.trim().replace(',', '.')))
  const total = shares.reduce((sum, share) => sum + share, 0)

  if (psOutput.trim() === '' || !Number.isFinite(total) || !(cores > 0)) {
    return null
  }

  return Math.min(100, Math.max(0, total / cores))
}

// ps prints each process's resident size in kibibytes, then its command.
// The ones named exactly `claude` are summed, in decimal gigabytes.
export function parseClaudeMemoryGb(psOutput: string): number | null {
  if (psOutput.trim() === '') {
    return null
  }
  const kibibytes = psOutput
    .split('\n')
    .map(line => line.trim().match(/^(\d+)\s+(.+)$/))
    .filter(match => match !== null && match[2]?.split('/').at(-1) === 'claude')
    .reduce((sum, match) => sum + Number(match?.[1] ?? 0), 0)

  return (kibibytes * 1024) / 1e9
}

// kern.memorystatus_vm_pressure_level: 1 normal, 2 warn, 4 critical.
export function parseMemoryPressure(level: string): ConsoleReadouts['memoryPressure'] {
  const pressures: Record<string, ConsoleReadouts['memoryPressure']> = { '1': 'normal', '2': 'warn', '4': 'critical' }

  return pressures[level.trim()] ?? null
}

export function countLines(text: string): number {
  return text.split('\n').filter(line => line.trim() !== '').length
}

// A host command's output, or null when it could not start, failed or ran
// past its time.
async function output($: EngineInterface, argv: readonly string[], timeoutMs = 5000): Promise<string | null> {
  try {
    const ran = await $.process.run(argv, { timeoutMs })

    return ran.exitCode === 0 ? ran.stdout : null
  } catch {
    return null
  }
}

async function countClaudeProcesses($: EngineInterface): Promise<number | null> {
  try {
    const ran = await $.process.run(['/usr/bin/pgrep', '-x', 'claude'], { timeoutMs: 5000 })

    // pgrep exits 1 when no process matches, which is a count of none.
    return ran.exitCode <= 1 ? countLines(ran.stdout) : null
  } catch {
    return null
  }
}

let cores: number | null = null
let memoryTotalGb: number | null = null

async function readCpuCores($: EngineInterface): Promise<number | null> {
  if (cores === null) {
    const counted = Number(await output($, ['/usr/sbin/sysctl', '-n', 'hw.ncpu']))
    cores = counted > 0 ? counted : null
  }

  return cores
}

async function readMemoryTotalGb($: EngineInterface): Promise<number | null> {
  if (memoryTotalGb === null) {
    const bytes = Number(await output($, ['/usr/sbin/sysctl', '-n', 'hw.memsize']))
    memoryTotalGb = bytes > 0 ? bytes / 1e9 : null
  }

  return memoryTotalGb
}

export type MacScan = Pick<
  ConsoleReadouts,
  | 'diskFreeGb'
  | 'diskTotalGb'
  | 'cpuPercent'
  | 'cpuCores'
  | 'claudeProcesses'
  | 'claudeMemoryGb'
  | 'memoryTotalGb'
  | 'memoryPressure'
  | 'scannedAt'
>

// Disk, processor, memory and processes: a few short commands, run together.
export async function scanMac($: EngineInterface): Promise<MacScan> {
  const [df, ps, cpuCores, claudeProcesses, memory, totalGb, pressure, time] = await Promise.all([
    output($, ['/bin/df', '-kP', '/System/Volumes/Data']),
    output($, ['/bin/ps', '-A', '-o', '%cpu=']),
    readCpuCores($),
    countClaudeProcesses($),
    output($, ['/bin/ps', '-A', '-o', 'rss=,comm=']),
    readMemoryTotalGb($),
    output($, ['/usr/sbin/sysctl', '-n', 'kern.memorystatus_vm_pressure_level']),
    output($, ['/bin/date', '+%H:%M']),
  ])
  const disk = df === null ? null : parseDisk(df)

  return {
    diskFreeGb: disk?.freeGb ?? null,
    diskTotalGb: disk?.totalGb ?? null,
    cpuPercent: ps === null || cpuCores === null ? null : parseCpuPercent(ps, cpuCores),
    cpuCores,
    claudeProcesses,
    claudeMemoryGb: memory === null ? null : parseClaudeMemoryGb(memory),
    memoryTotalGb: totalGb,
    memoryPressure: pressure === null ? null : parseMemoryPressure(pressure),
    scannedAt: time !== null && /^\d\d:\d\d$/.test(time.trim()) ? time.trim() : null,
  }
}

// The app's own environment may not have Homebrew on its PATH.
const GH_PATHS = ['gh', '/opt/homebrew/bin/gh', '/usr/local/bin/gh']
let gh: string | null = null

async function findGh($: EngineInterface): Promise<string | null> {
  for (const path of GH_PATHS) {
    if ((await output($, [path, '--version'])) !== null) {
      return path
    }
  }

  return null
}

// One read-only GraphQL query answers both lists: the person's own open pull
// requests with their review decision, and those asking for their review
// with when that request was made. Counts are GitHub's totals; the review
// decisions and request times cover the first 100 of each.
const GITHUB_QUERY = `{
  mine: search(query: "is:pr is:open author:@me archived:false", type: ISSUE, first: 100) {
    issueCount
    nodes { ... on PullRequest { reviewDecision } }
  }
  review: search(query: "is:pr is:open review-requested:@me archived:false", type: ISSUE, first: 100) {
    issueCount
    nodes { ... on PullRequest { timelineItems(itemTypes: [REVIEW_REQUESTED_EVENT], last: 1) { nodes { ... on ReviewRequestedEvent { createdAt } } } } }
  }
}`

export type GithubScan = Pick<
  ConsoleReadouts,
  | 'reviewRequests'
  | 'oldestReviewRequestAt'
  | 'openPullRequests'
  | 'approvedPullRequests'
  | 'changesRequestedPullRequests'
  | 'githubCheckedAt'
  | 'githubCheckedAtMs'
>

type GithubCounts = Omit<GithubScan, 'githubCheckedAt' | 'githubCheckedAtMs'>

const NO_GITHUB: GithubCounts = {
  reviewRequests: null,
  oldestReviewRequestAt: null,
  openPullRequests: null,
  approvedPullRequests: null,
  changesRequestedPullRequests: null,
}

/** gh's answer to GITHUB_QUERY, read as data: anything missing or malformed is null. */
export function parseGithubAnswer(json: string): GithubCounts {
  try {
    const { data } = JSON.parse(json) as { data?: Record<string, { issueCount?: unknown; nodes?: unknown }> }
    const mine = data?.mine
    const review = data?.review
    const nodes = (list: { nodes?: unknown } | undefined) => (Array.isArray(list?.nodes) ? (list.nodes as Record<string, unknown>[]) : [])
    const total = (list: { issueCount?: unknown } | undefined) =>
      typeof list?.issueCount === 'number' && list.issueCount >= 0 ? list.issueCount : null
    const decisions = nodes(mine).map(node => node?.reviewDecision)
    const requestedAt = nodes(review)
      .map(node => {
        const events = (node?.timelineItems as { nodes?: { createdAt?: unknown }[] } | undefined)?.nodes ?? []
        const at = typeof events.at(-1)?.createdAt === 'string' ? Date.parse(events.at(-1)?.createdAt as string) : Number.NaN

        return at
      })
      .filter(at => Number.isFinite(at))
    const openPullRequests = total(mine)

    return {
      reviewRequests: total(review),
      oldestReviewRequestAt: requestedAt.length > 0 ? Math.min(...requestedAt) : null,
      openPullRequests,
      approvedPullRequests: openPullRequests === null ? null : decisions.filter(d => d === 'APPROVED').length,
      changesRequestedPullRequests: openPullRequests === null ? null : decisions.filter(d => d === 'CHANGES_REQUESTED').length,
    }
  } catch {
    return NO_GITHUB
  }
}

// Pull requests waiting on the person, and the person's own that are open.
// With no gh, no sign-in or no network, all are null.
export async function scanGithub($: EngineInterface): Promise<GithubScan> {
  gh ??= await findGh($)

  if (gh === null) {
    return { ...NO_GITHUB, githubCheckedAt: null, githubCheckedAtMs: null }
  }
  const [answer, time, now] = await Promise.all([
    output($, [gh, 'api', 'graphql', '-f', `query=${GITHUB_QUERY}`], 20000),
    output($, ['/bin/date', '+%H:%M']),
    $.clock.now(),
  ])
  const counts = answer === null ? NO_GITHUB : parseGithubAnswer(answer)
  const isAnswered = counts.reviewRequests !== null || counts.openPullRequests !== null

  return {
    ...counts,
    githubCheckedAt: isAnswered && time !== null && /^\d\d:\d\d$/.test(time.trim()) ? time.trim() : null,
    githubCheckedAtMs: isAnswered ? now : null,
  }
}

const isActive = (agent: AgentInfo) =>
  agent.status === 'pending' || agent.status === 'running' || agent.status === 'waiting'

// Counts this session's subagents that are at work. A turn's start or end is
// told here as it happens, since the list may not show it yet.
export async function countActiveSubagents(
  $: EngineInterface,
  change: { started?: string; ended?: string } = {},
): Promise<number> {
  const active = new Set((await $.agent.list()).filter(isActive).map(agent => agent.id))

  if (change.started !== undefined) {
    active.add(change.started)
  }
  if (change.ended !== undefined) {
    active.delete(change.ended)
  }

  return active.size
}
