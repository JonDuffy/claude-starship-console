// Whether a submitted prompt is the person's own.

/** Whether a submitted prompt is the person's own typed prompt, not a command or a delivery. */
export function isPersonPrompt(e: { isMeta?: true; command?: unknown; origin: { kind: string } }): boolean {
  return (
    e.isMeta !== true && e.command === undefined && ['composer', 'bridge', 'sdk'].includes(e.origin.kind)
  )
}
