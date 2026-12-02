// Feature 6, the disk guard: what a Bash command is answered before it
// runs. `$.tool.check` asks the mod the question the engine asks for a real
// call, and runs nothing.

import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { failed, START, world } from './world'

const GB = 1e9 / 1024

const check = ($: Engine, command: string) => $.tool.check({ tool: 'Bash', input: { command } })

test('the disk guard asks before a heavy command under 20 GB free, and only then', async ($, on) => {
  const w = world(on)

  await $.session.start(START)
  await w.clock.settle()
  w.freeKib = 75 * GB
  expect((await check($, 'pnpm install')).decision).toBe('allow')

  // The free-space reading is kept for a minute, then read again.
  w.freeKib = 14.2 * GB
  await w.clock.advance(61_000)
  const asked = await check($, 'cd app && pnpm install --frozen-lockfile')

  expect(asked.decision).toBe('ask')
  expect(asked.reason).toContain('14.2 GB free, under 20 GB')
  expect(asked.reason).toContain('"pnpm install"')
  expect((await check($, 'docker build -t home .')).decision).toBe('ask')
  expect((await check($, 'npx next build')).decision).toBe('ask')
  expect((await check($, 'cdk synth')).decision).toBe('ask')
  // Light commands are not asked about, however little space is free.
  expect((await check($, 'pnpm test')).decision).toBe('allow')
  expect((await check($, 'ls -la')).decision).toBe('allow')
})

test('free space that cannot be read stops nothing', async ($, on) => {
  const w = world(on)

  w.answers.push(argv => (argv[0] === '/bin/df' ? failed('df: /Users/test: No such file or directory') : undefined))
  await $.session.start(START)
  await w.clock.settle()
  expect((await check($, 'npm install')).decision).toBe('allow')
})

test('a guard only tightens: what the engine refuses stays refused', async ($, on) => {
  const w = world(on)

  w.freeKib = 5 * GB
  w.engineDecision = 'deny'
  await $.session.start(START)
  await w.clock.settle()
  // The guard alone would ask (low disk); the engine's deny beneath stands.
  expect((await check($, 'pnpm install')).decision).toBe('deny')
  expect((await check($, 'ls')).decision).toBe('deny')
})
