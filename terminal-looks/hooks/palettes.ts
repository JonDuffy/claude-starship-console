// The starship look's palettes, one per Claude account, so two apps signed in
// to different accounts are told apart at a glance. A palette colours the
// console (its frame and its three group tones) and the app (accent, pro,
// surfaces, text). Alarm yellow and red are not part of a palette: they keep
// one meaning everywhere.
//
// The account is told by the session's config folder, CLAUDE_CONFIG_DIR:
// unset means ~/.claude.

export type ScenePalette = {
  /** Dark mode: the ground, the frame, and the tones of the groups This Mac, Claude and GitHub. */
  dark: { ground: string; frame: string; mac: string; claude: string; github: string }
  /** Light mode: the same, and the ink for words on the ground. */
  light: { ground: string; frame: string; mac: string; claude: string; github: string; ink: string }
}

/** What makeColors takes for the app's own colours, per mode. */
export type AppPalette = {
  accent: string
  pro: string
  dark: { accent: string; pro: string; anchors: Record<'surface-0' | 'surface-1' | 'surface-2' | 'surface-3' | 'text-primary' | 'text-secondary' | 'text-muted', string> }
  light: { anchors: Record<'surface-0' | 'surface-1' | 'surface-2' | 'surface-3' | 'text-primary' | 'text-secondary' | 'text-muted', string> }
}

export type Palette = { id: string; label: string; scene: ScenePalette; app: AppPalette }

// The original console: orange frame, tan, lilac and blue. Its app colours are
// the starship look's colours from before palettes.
const classic: Palette = {
  id: 'classic',
  label: 'Classic console',
  scene: {
    dark: { ground: '#000000', frame: '#ff9966', mac: '#ffcc99', claude: '#cc99cc', github: '#9999ff' },
    light: { ground: '#e8e2d6', frame: '#d9733f', mac: '#e0a868', claude: '#a678a6', github: '#6f6fcf', ink: '#1a1410' },
  },
  app: {
    accent: '#ff9966',
    pro: '#9999ff',
    dark: {
      accent: '#ff9966',
      pro: '#9999ff',
      anchors: { 'surface-0': '#000000', 'surface-1': '#0d0a12', 'surface-2': '#16111d', 'surface-3': '#1d1726', 'text-primary': '#ffcc99', 'text-secondary': '#eebbdd', 'text-muted': '#cc99cc' },
    },
    light: {
      anchors: { 'surface-0': '#e8e2d6', 'surface-1': '#efeae0', 'surface-2': '#f6f2ea', 'surface-3': '#f6f2ea', 'text-primary': '#2a2440', 'text-secondary': '#4a4060', 'text-muted': '#5f5575' },
    },
  },
}

const nebula: Palette = {
  id: 'nebula',
  label: 'Violet nebula',
  scene: {
    dark: { ground: '#05030a', frame: '#8f7fb8', mac: '#b399ff', claude: '#e0a0e0', github: '#9a8fbf' },
    light: { ground: '#e6e1ee', frame: '#8676ad', mac: '#7a5fd6', claude: '#a35fa3', github: '#7d74a3', ink: '#1c1430' },
  },
  app: {
    accent: '#7a5fd6',
    pro: '#a35fa3',
    dark: {
      accent: '#b399ff',
      pro: '#e0a0e0',
      anchors: { 'surface-0': '#05030a', 'surface-1': '#130f1b', 'surface-2': '#1e1929', 'surface-3': '#262134', 'text-primary': '#e4dbff', 'text-secondary': '#d5c7ff', 'text-muted': '#968fa9' },
    },
    light: {
      anchors: { 'surface-0': '#e6e1ee', 'surface-1': '#f1eff6', 'surface-2': '#f8f6fa', 'surface-3': '#f8f6fa', 'text-primary': '#1c1430', 'text-secondary': '#443d56', 'text-muted': '#6d667c' },
    },
  },
}

// For any account not listed below: the console's grey-blue from version 0.2.
const lunar: Palette = {
  id: 'lunar',
  label: 'Lunar blue',
  scene: {
    dark: { ground: '#000000', frame: '#7f8fb0', mac: '#9999ff', claude: '#cc99cc', github: '#8fa3bf' },
    light: { ground: '#e8e2d6', frame: '#8a97b3', mac: '#6f6fcf', claude: '#a678a6', github: '#71849e', ink: '#1a1410' },
  },
  app: {
    accent: '#6f6fcf',
    pro: '#a678a6',
    dark: {
      accent: '#9999ff',
      pro: '#cc99cc',
      anchors: { 'surface-0': '#000000', 'surface-1': '#0d0e12', 'surface-2': '#171a20', 'surface-3': '#1e222a', 'text-primary': '#dcdcff', 'text-secondary': '#c8c8ff', 'text-muted': '#8f8fa6' },
    },
    light: {
      anchors: { 'surface-0': '#e8e2d6', 'surface-1': '#f2efe8', 'surface-2': '#f8f6f3', 'surface-3': '#f8f6f3', 'text-primary': '#1a1410', 'text-secondary': '#433d38', 'text-muted': '#6c665f' },
    },
  },
}

export const PALETTES = { classic, nebula, lunar } as const
export const DEFAULT_PALETTE = lunar

// Which account gets which palette, by the config folder's name.
const BY_CONFIG_FOLDER: Record<string, Palette> = {
  '.claude': classic, // Claude.app
  '.claude-personal': nebula, // Claude Work.app
}

/** The palette for a session whose CLAUDE_CONFIG_DIR is this (undefined when unset, meaning ~/.claude). */
export function paletteFor(configDir: string | undefined): Palette {
  const folder = configDir === undefined || configDir.trim() === '' ? '.claude' : (configDir.replace(/\/+$/, '').split('/').at(-1) ?? '')

  return BY_CONFIG_FOLDER[folder] ?? DEFAULT_PALETTE
}
