# beckon

One system notification when any of your AI coding sessions needs you —
across every project and terminal tab you have open.

## The problem

Run more than one Claude Code session at once — different projects, different
terminal tabs, different editor windows — and you lose track of which one is
sitting idle waiting on a permission prompt, a question, or just finished.
Each session can notify you on its own, but there's no single place that
says "hey, *this* one, in *that* project, needs you."

## How it works

Claude Code already fires a `Notification` hook with the session's working
directory and what kind of attention it needs (a permission prompt, an idle
prompt, waiting on input, or a finished task). beckon is:

1. **A tiny hook script** (`beckon-hook`) — Claude Code runs this on every
   `Notification` event, for every session, system-wide. It reads the event
   off stdin and forwards a one-line JSON message to...
2. **A background daemon** (`beckon-daemon`) — runs continuously via
   `launchd`, listens on a local Unix socket, and turns each incoming event
   into a native macOS notification tagged with the project name (the
   basename of that session's `cwd`) and what it needs from you. Repeated
   events from the same session within a few seconds are folded into one
   notification, not a flood.

No menu bar app, no network calls, no telemetry — everything stays on your
machine over a Unix socket in `~/.beckon/`.

## Install (macOS)

```bash
git clone <this repo>
cd beckon
brew install terminal-notifier  # recommended — see note below
./scripts/install.sh
```

Notifications use `terminal-notifier` when it's installed, and fall back to
`osascript` otherwise. The fallback works, but macOS attributes it to Script
Editor — clicking the notification opens a Finder window at this script's
folder instead of just dismissing. `terminal-notifier` doesn't have that
problem, which is why it's recommended.

This builds the project, installs `beckon-daemon` as a `launchd` user agent
(starts on login, restarts if it crashes), and prints the exact hook
configuration to add to `~/.claude/settings.json`. Registering the hook in
your **global** settings (not a per-project one) is what makes every session
on the machine report in, regardless of which directory it's running from.

## Status

Early — macOS only, Claude Code only. The daemon's ingestion format
(`{ source, sessionId, project, kind, receivedAt }` over the Unix socket) is
deliberately generic so other editors/agents (Cursor, Windsurf, ...) can feed
into the same aggregator later without redesigning it. Not there yet.

## License

MIT
