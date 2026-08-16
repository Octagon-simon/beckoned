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
   into a native macOS notification tagged with the project name, a short
   session id (in case two sessions share a project), and what it needs from
   you. Repeated events from the same session within a few seconds are
   folded into one notification, not a flood. Clicking the notification
   raises the window whose title matches the project — via `System Events`,
   not a per-app integration, so it works the same for Terminal.app, iTerm2,
   VS Code, Cursor, or Antigravity (needs the Accessibility permission
   granted once — see below).

No menu bar app, no telemetry. Everything stays local by default — the one
optional exception is mobile push (below), which is an explicit opt-in.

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
(starts on login, restarts if it crashes), generates a mobile-push topic
(below), and prints the exact hook configuration to add to
`~/.claude/settings.json`. Registering the hook in your **global** settings
(not a per-project one) is what makes every session on the machine report
in, regardless of which directory it's running from.

### Mobile push (optional)

`install.sh` generates a random [ntfy](https://ntfy.sh) topic and stores it
in `~/.beckon/config.json`. Install the ntfy app (iOS/Android), subscribe to
that topic, and every notification also reaches your phone — even with the
app closed, since it's a real push, not something that needs ntfy open in
the foreground. The topic is your only "auth" on the public ntfy.sh server —
treat it like a shared secret. Point `ntfyServer` in that config file at a
self-hosted instance for full privacy.

### Click-to-focus

Needs the Accessibility permission granted once: System Settings → Privacy
& Security → Accessibility → **+** → add `/usr/bin/osascript`. Without it,
clicking a notification just dismisses it (silent, not an error).

## Status

Early — macOS only, Claude Code only. See `EXTENDING.md` for the adapter
pattern and honest status on other tools (Codex, Claude Desktop, Gemini CLI,
Kimi CLI, Eigent AI) — the daemon and socket protocol are already
tool-agnostic; only a per-tool adapter is missing.

## License

MIT
