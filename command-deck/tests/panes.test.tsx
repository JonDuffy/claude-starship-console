// What still runs from the first build without a pane: the usage gauge. Turns
// end with no subagent toast and no footer.

import { expect, test } from 'claude-code/testing'

import { agent, BAND, CWD, HOME, NOW, ok, REPO, START, world } from './world'

const ENDED = { durationMs: 185_000, isAborted: false, reason: 'answer' } as const

test('the usage gauge follows what the engine measures, and labels cost an estimate', async ($, on) => {
  const w = world(on)

  w.usage = { ...w.usage, context: { window: 200_000, tokens: 20_000, percent: 10 }, cost: { usd: 0.5 } }
  await $.session.start(START)
  await w.clock.settle()
  const first = await $.ui.mount({ ...BAND, surface: 'desktop' })

  // Offset +0100 from `date +%z`: no reset time yet, so none is shown.
  expect((await first.find({ type: 'Text', text: /context/ }))?.text).toBe('context 10% · cost est. $0.50')
  await first.unmount()

  w.agents = [agent({ id: 'a1', description: 'Explore routes', cost: { usd: 0.31 } }), agent({ id: 'a2', description: 'Cheap one', cost: { usd: 0.02 } })]
  await $.turn.start({ text: 'look', turnId: 't2', agentId: 'a1' })
  await $.session.measure({
    context: { window: 200_000, tokens: 120_000, percent: 60 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 41.5, resetsAt: '2027-01-15T10:30:00Z' },
      { kind: 'seven_day', percentUsed: 12, resetsAt: '2027-01-20T08:00:00Z' },
    ],
    cost: { usd: 3.456 },
    changed: ['context', 'rateLimits', 'cost'],
  })
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    const row = await ui.find({ type: 'Text', text: /context/ })

    expect(row?.text).toBe(
      'context 60% · 5h 42%, resets 11:30 · 7d 12%, resets Wed 09:00 · cost est. $3.46 · top subagent est. $0.31 (Explore routes)',
    )
    // Nothing is wrong, so the line is dim: colour is kept for a condition.
    expect(row?.props.dimColor).toBe(true)
    await ui.unmount()
  }
})

test('a subagent that ends raises no toast, and an answer is left as it is', async ($, on) => {
  const w = world(on)

  await $.session.start(START)
  await w.clock.settle()
  await $.turn.start({ text: 'review the auth flow', turnId: 't1' })
  w.agents = [agent({ id: 'a1', description: 'Explore the auth flow' })]
  await $.turn.start({ text: 'explore', turnId: 't2', agentId: 'a1' })
  // The main turn ends while a subagent still runs: no footer is added.
  expect((await $.turn.complete({ ...ENDED, answer: 'One agent is on it.', turnId: 't1' })).text).toBe('One agent is on it.')
  w.agents = [agent({ id: 'a1', description: 'Explore the auth flow', status: 'completed' })]
  await $.turn.complete({ ...ENDED, answer: 'done', turnId: 't2', agentId: 'a1' })
  expect(w.toasts).toEqual([])
})
