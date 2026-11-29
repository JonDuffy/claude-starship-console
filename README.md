# Claude Starship Console

Two mods for the Claude desktop app:

- **terminal-looks**: two themes, switched with `/look`.
  - **Catppuccin**: Latte in light mode, Mocha in dark mode, monospace text.
  - **Starship console**: an original sci-fi panel inspired by LCARS. Pastel shapes on black (cream in light mode). The right-hand column is a panel of live readouts in three groups. It has soft console sounds.
    - **This Mac**: disk free, Claude's memory use and memory pressure.
    - **GitHub**: pull requests waiting for your review (and how long the oldest has waited), and your open pull requests (how many are ready to merge, or need changes).
- **command-deck**: adds the **Claude** group to that column (sessions that need you and for how long, the 5-hour limit and its pace, this chat's context), plus this branch's checks, the disk's trend (days until full), and the size of Claude's worktrees. It also adds a status band above the prompt, a notification when a session waits on you, an end-of-turn footer, Bash row badges, and guards before big installs and AWS commands.

terminal-looks works on its own. command-deck adds the extra rows and features.

**One palette per account.** If you run two Claude apps on different accounts, the starship look colours each one differently, so you can tell them apart at a glance: the console frame and groups, your message bubbles, tool rows, backgrounds and text. The account is told by its config folder (`CLAUDE_CONFIG_DIR`): `~/.claude` gets **Classic console** (orange), `~/.claude-personal` gets **Violet nebula**, and any other folder gets **Lunar blue**. Change the table in `terminal-looks/hooks/palettes.ts` to suit your folders.

Colour in the column means state. A row in its group's colour is fine. A yellow cap is a caution, and a row filled red is an alert. The one caution that matters most fills yellow. Rows that want a look carry a number, in the same order as the condition at the top.

<table>
  <tr>
    <td><img src="docs/console-dark-alert.png" alt="The console column in dark mode, in alert: a session needs you, a branch check failed, and the disk is full in about two days" width="235"></td>
    <td><img src="docs/console-light-nominal.png" alt="The console column in light mode, nominal" width="235"></td>
  </tr>
  <tr>
    <td>Dark mode: a session needs you, a check failed, and the disk is full in about 2 days, ranked 1 to 3</td>
    <td>Light mode: all nominal</td>
  </tr>
</table>

The right-hand column of the Starship console, drawn by the mod's own scene code with made-up demo data. In the app it sits behind the chat, at the right edge of the window.

## Requirements

- **The Claude desktop app** (Code tab) on **macOS**. Themes draw only in the desktop and mobile apps, not in the terminal. The readouts run macOS commands: `df`, `ps`, `sysctl`, `pgrep`, `date`, and (command-deck, once an hour) `ls` and `du`.
- **A recent Claude Code** that supports mods (built and tested on 2.1.330). The mod API is early access, so a future release may change it.
- **The GitHub CLI `gh`, signed in.** It's optional: without it, the pull request and checks readouts say they were not read.

## Install

In the desktop app:

1. Click **+** next to the prompt box, then **Plugins**.
2. Choose **Add marketplace**, and enter `JonDuffy/claude-starship-console`.
3. Choose **Add plugin**, and add **terminal-looks**. Add **command-deck** too if you want the extra blocks.

Or, at the prompt of a terminal session:

```
/plugin install terminal-looks --marketplace JonDuffy/claude-starship-console
/plugin install command-deck --marketplace JonDuffy/claude-starship-console
```

Or from a shell:

```bash
claude plugin install terminal-looks --marketplace JonDuffy/claude-starship-console
claude plugin install command-deck --marketplace JonDuffy/claude-starship-console
```

## Turn it on

1. **New sessions** load installed plugins by themselves. In a session that was already open, type `/reload-plugins`.
2. Type `/look starship` for the console, or `/look catppuccin` for the calm theme. Your choice is saved for later sessions.
3. Flip the app between light and dark mode to see both versions.
4. For sound, press the speaker button in the session's title bar.

## Commands

| Command | What it does |
|---|---|
| `/look starship` | The console theme with live readouts, in this account's palette |
| `/look starship-original` | The original 0.1 console column, in its orange |
| `/look catppuccin` | Catppuccin Latte and Mocha |
| `/look off` | Back to the app's own theme |
| `/look` | Says which look is on |
| `/deck` | Short help for command-deck |
| `/deck bundle` | Size of the newest build zip (and an OpenNext server function), against the last recorded size |
| `/deck notify` | Sends a test notification, to check that call lights reach you |
| `/deck aws list` | This repo's AWS account allow-list |
| `/deck aws allow <12-digit id>` / `/deck aws remove <id>` | Edits that list (only when you type it yourself) |

Click the bare backdrop to rescan the readouts at once.

## What runs by itself

- **Console readouts.** The Mac's readouts refresh every 30 seconds, and GitHub every 3 minutes (one read-only GraphQL query through `gh`). Sessions share one GitHub answer, so many sessions don't multiply the calls.
- **The condition.** One condition, worked out by command-deck, leads the console, the band and the pane. Worst first:
  - **Alert:** a session waits on you; this branch has a failing check; under 20 GB of disk is free, or the disk is full in under 2 days; a rate limit is used up; memory pressure is critical.
  - **Caution:** the disk is full in under 7 days (under 50 GB free before there is a day of history); at the pace so far the 5-hour or 7-day limit runs out before it resets; this chat's context is 70% full or more.
  - High memory pressure (macOS "warn") is common on a busy Mac, so it shows on the memory row only.
- **Disk trend.** command-deck keeps one free-space reading per half hour, for eight days, shared by all sessions. The rate is measured over the last 6 to 36 hours.
- **Worktree size.** Once an hour, one session runs `du` over the `.claude/worktrees` folder of each repository a session works in. It can take a while on large folders, so it runs in the background.
- **Needs you.** Counts the sessions that are waiting on you. It counts only sessions that run command-deck. Once the mod is installed, that's every new session.
- **Status band** above the prompt: the condition, this branch's PR and checks, context, rate limits and estimated cost. When a check fails, a **Fix it** button fills the prompt with the failing step and its log. It never sends the prompt for you.
- **Call light.** A notification, labelled with the repo, when a session has waited on you for 20 seconds. Where notifications can't be sent, it shows a toast.
- **Footer.** A line under an answer that says what's still running, shown only when something is.
- **Guards.** They ask first before installs and builds when disk is under 20 GB free. They also ask before AWS commands, and deny AWS accounts outside the repo's allow-list once you've set one.
- **Extras:**
  - Bash rows show duration and exit status.
  - Right-click a selection for "Ask Codex to review this" or "Explain this".
  - `@ci` in a prompt attaches the branch's latest failed CI log.

## Good to know

- **The guards read only the command text.** They're a safety net, not a security boundary. A command hidden inside a script isn't seen.
- **The AWS guard runs one read-only call.** It runs `aws sts get-caller-identity` to learn the account, but only when your own command already targets AWS.
- **Costs are estimates** from the client, not your bill.
- **Reduce motion.** With macOS Reduce motion on, the console holds still.
- **Files it writes.** command-deck keeps heartbeat and cache files in `~/.claude/command-deck/`. Delete that folder whenever you like. The disk history and worktree sizes live in the plugin's own store.
- **Network.** Neither mod sends anything off your Mac except through `gh` and the AWS check above.

## Uninstall

```bash
claude plugin uninstall terminal-looks@claude-starship-console
claude plugin uninstall command-deck@claude-starship-console
```

## Develop

Each mod has tests:

```bash
claude plugin validate terminal-looks
claude plugin test terminal-looks
claude plugin test command-deck
```
