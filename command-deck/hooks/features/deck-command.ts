// `/deck`: the one slash command. The deck pane is gone: what the deck reads
// shows in the console column of the starship look and the band above the
// prompt, so the command keeps only what needs no pane.

import type { EngineInterface } from 'claude-code'

import { shortReason } from '../lib/format'
import { testCallLight } from './call-lights'
import { reportBundle } from './extras'

export const DECK_HELP = [
  'The deck\'s readouts are in the console column (the starship look) and the band above the prompt. Subcommands:',
  'bundle: the newest build against the last recorded size',
  'notify: test the call light',
].join('\n')

/** Runs one `/deck` line and answers the text the command prints. It never throws. */
export async function runDeck($: EngineInterface, args: string): Promise<string> {
  const [typed = ''] = args.trim().split(/\s+/)
  const subcommand = typed.toLowerCase()

  try {
    switch (subcommand) {
      case '':
      case 'help':
        return DECK_HELP
      case 'bundle':
        return await reportBundle($)
      case 'notify':
        return await testCallLight($)
      default:
        return `No /deck subcommand "${typed}".\n${DECK_HELP}`
    }
  } catch (error) {
    return `/deck ${typed} failed: ${shortReason(String(error)) ?? 'unknown'}`
  }
}
