// Feature 1a, call lights: tracks when this session waits on the person, for
// the "needs you" count. It raises no notification.
//
// What is known exactly: a question or a plan approval, from the tool call
// that holds it open. What is known only roughly: a permission prompt. The
// engine says when one is raised, and when its tool call later ends, but not
// when the person answered it. A prompt answered quickly whose command then
// runs on still counts as waiting until its tool call ends.

import type { EngineInterface } from 'claude-code'

import { cut } from '../lib/format'
import { readAgents, readStatus, writeStatus } from '../state'
import { syncCondition } from './condition'
import { isActiveAgent, writeHeartbeat } from './fleet'

import type { DeckSessionState } from '../../types'

type Wait = { label: string }

// Held by the module: a hot reload forgets the waits.
const waits = new Map<string, Wait>()

export function stateOf(isMainWorking: boolean, activeSubagents: number, waitingOn: string | null): DeckSessionState {
  if (waitingOn !== null) {
    return 'needs-you'
  }

  return isMainWorking || activeSubagents > 0 ? 'working' : 'idle'
}

// Events arrive side by side (a turn starting while a subagent ends): each
// publish reads the state and writes it, so they go one at a time.
let publishing: Promise<void> = Promise.resolve()

/** Works the session's state out again, and writes the heartbeat when it moved. */
export function publishStatus($: EngineInterface, change: { isMainWorking?: boolean } = {}): Promise<void> {
  publishing = publishing.then(
    () => publishNow($, change),
    () => publishNow($, change),
  )

  return publishing
}

async function publishNow($: EngineInterface, change: { isMainWorking?: boolean }): Promise<void> {
  const waitingOn = [...waits.values()].at(-1)?.label ?? null
  const now = await $.clock.now()
  const active = (await readAgents($)).filter(agent => isActiveAgent(agent.status)).length
  const before = await readStatus($)
  const isMainWorking = change.isMainWorking ?? before.isMainWorking
  const state = stateOf(isMainWorking, active, waitingOn)

  if (state === before.state && waitingOn === before.waitingOn && isMainWorking === before.isMainWorking) {
    return
  }
  await writeStatus($, () => ({
    isMainWorking,
    waitingOn,
    state,
    since: state === before.state && before.since !== 0 ? before.since : now,
  }))
  await writeHeartbeat($)
  await syncCondition($)
}

export async function beginWait($: EngineInterface, key: string, label: string): Promise<void> {
  if (waits.has(key)) {
    return
  }
  waits.set(key, { label })
  await publishStatus($)
}

export async function endWait($: EngineInterface, key: string): Promise<void> {
  if (!waits.delete(key)) {
    return
  }
  await publishStatus($)
}

type PermissionEvent = { agent_id?: string; tool_name: string; tool_input: unknown }

// A permission request carries no call id, so it is known by its loop, tool and input.
export function permissionKey(e: PermissionEvent): string {
  let input = ''

  try {
    input = JSON.stringify(e.tool_input) ?? ''
  } catch {
    // An input that does not serialize is known by its loop and tool alone.
  }

  return `permission:${e.agent_id ?? 'main'}:${e.tool_name}:${input.slice(0, 2_000)}`
}

const isPermissionHeld = () => [...waits.keys()].some(key => key.startsWith('permission:'))

export function beginPermissionWait($: EngineInterface, e: PermissionEvent): Promise<void> {
  return beginWait($, permissionKey(e), permissionLabel(e.tool_name, e.tool_input))
}

/** Ends the wait of the prompt for this call, if one stands. Most calls raise no prompt, and cost nothing here. */
export async function endPermissionWait($: EngineInterface, e: PermissionEvent): Promise<void> {
  if (isPermissionHeld()) {
    await endWait($, permissionKey(e))
  }
}

/** Ends every permission wait of one loop, the main conversation's when no agent is named: its tool calls all resolved, its turn ended, or the person is typing to it. */
export async function endPermissionWaits($: EngineInterface, agentId?: string): Promise<void> {
  const prefix = `permission:${agentId ?? 'main'}:`

  for (const key of [...waits.keys()].filter(held => held.startsWith(prefix))) {
    await endWait($, key)
  }
}

export function permissionLabel(toolName: string, toolInput: unknown): string {
  const command =
    typeof toolInput === 'object' && toolInput !== null ? (toolInput as { command?: unknown }).command : undefined

  return typeof command === 'string'
    ? `A permission prompt for ${toolName} is open: ${cut(command, 100)}`
    : `A permission prompt for ${toolName} is open.`
}

export function questionLabel(tool: string, input: unknown): string {
  if (tool === 'ExitPlanMode') {
    return 'A plan waits for your approval.'
  }
  const questions = typeof input === 'object' && input !== null ? (input as { questions?: unknown }).questions : undefined
  const first: unknown = Array.isArray(questions) ? questions[0] : undefined
  const question =
    typeof first === 'object' && first !== null ? (first as { question?: unknown }).question : undefined

  return typeof question === 'string' ? `Claude asked: ${cut(question, 120)}` : 'Claude asked a question.'
}
