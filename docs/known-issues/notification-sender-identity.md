# Problem: notification sender identity & click behavior

**Status: resolved** — see `native/BeckonedNotifier/main.swift` (commit
`faaa70c`). A real `.app` bundle with its own identity, split into a
persistent `-agent` process (owns the actual notification, handles clicks)
and a one-shot poster the daemon calls, fixed all three problems below.
The persistent-process requirement was found live: a one-shot process that
holds itself open for 30s to catch a click still isn't enough — once it
exits, macOS shows "The application 'beckoned' is not open anymore" rather
than delivering the click. Left as-is below for the history/reasoning.

## What we want

beckoned's daemon fires a macOS notification banner from a headless
background process (no windows, no UI, runs under `launchd`). We want:

1. The notification to visually appear as **from "beckoned"** — its own name
   and icon, not a generic tool's.
2. Clicking it to either do something useful (ideally: bring the right
   session's window forward) or, at minimum, just dismiss cleanly — not
   open an unrelated app or reveal a file in Finder.

Neither of the two approaches tried so far gets both.

## Approach 1: `osascript -e 'display notification ...'`

**What we're using now.** Visually looks right (clean native banner), but
macOS attributes it to **Script Editor** — this is apparently by design,
not a bug: any AppleScript-originated notification is attributed to Script
Editor regardless of what actually invoked `osascript`, and clicking it
opens a Finder window at the originating script's location. Confirmed via
web research: no AppleScript-level flag or workaround changes this. See the
[Apple Community thread](https://discussions.apple.com/thread/6449168) and
[MacScripter forum posts](https://www.macscripter.net/t/notifications-not-being-displayed/74931)
turned up during research — consistent "no known fix" answer.

## Approach 2: `terminal-notifier`

Tried and reverted. `terminal-notifier` is a small, well-known open-source
CLI (<https://github.com/julienXX/terminal-notifier>) built specifically to
avoid the Script Editor problem — and it does: no Finder popup. But:

- **Sender identity**: notifications show as "terminal-notifier" (its own
  name/icon), not "beckoned" — no flag exposes a custom name+icon without
  more setup (see leads below).
- **Click action**: we tried `-execute` running a generated AppleScript
  that raises the window whose title matches the project name, via
  `System Events` (see the removed `src/focus.ts` in git history,
  commit `d9605e3`). This needs the **Accessibility** permission granted
  to whatever's actually invoking the AppleEvent — which, for a
  `launchd`-run daemon with no interactive session, doesn't behave like a
  normal interactive permission grant. Even after visibly adding
  `/usr/bin/osascript` to System Settings → Privacy & Security →
  Accessibility, clicking the notification did nothing (confirmed live,
  twice). Root cause not confirmed — plausible candidates: the daemon's
  actual invoking process differs from what got the permission grant, or
  `launchd` agents get sandboxed away from Apple Events in a way an
  interactive Terminal session isn't.
- A related project (`opencode`, an agentic coding tool with the identical
  problem) settled on `terminal-notifier -activate <bundle-id>` instead of
  `-execute` — simpler (just brings a whole app forward by bundle
  identifier, no custom AppleScript, no Accessibility permission needed).
  Their thread has one sharp warning worth keeping if this gets revisited:
  **"Do NOT use `-sender` — it conflicts with `-activate` on macOS Sequoia
  15.x+ and breaks click-to-focus."** We didn't try `-activate` — it only
  brings the whole app forward, not a specific window/tab, which is a
  weaker win than what `-execute` was attempting (and doesn't solve
  sender-identity either).

## Constraints for whatever comes next

- Must work from a **headless `launchd` daemon** — no active UI session to
  grant permissions interactively at the moment of use (any permission
  needed has to be a one-time, in-advance grant).
- Sessions can run inside **any editor's integrated terminal** (Antigravity,
  VS Code, Cursor...) or a standalone terminal (iTerm2, Terminal.app) — a
  fix that only works for scriptable terminals (AppleScript dictionaries)
  isn't general enough; most of what people actually use is Electron-based
  and isn't scriptable that way.
- A custom sender name+icon likely means giving the daemon (or a small
  helper it shells out to) its own proper **app bundle identity** — e.g.
  via `osacompile -o Beckoned.app ...` to compile the AppleScript into a
  bundle with its own `Info.plist`/icon, or a minimal native (Swift/ObjC)
  helper using `UNUserNotificationCenter` directly, which is what apps with
  clean notification identity actually use under the hood. Neither has been
  tried yet — both are real leads, not confirmed to work.
- If a custom bundle approach is used, it needs its own one-time
  Notification permission grant too (same class of issue we already hit
  with `terminal-notifier`) — worth confirming whether *that* grant
  behaves normally for a proper `.app` bundle even when invoked
  non-interactively from a daemon, since our two failures so far
  (Accessibility for the AppleScript click, and terminal-notifier's
  identity) might both trace back to the same root cause: **things
  launched as a bare Unix child process of a `launchd` agent don't inherit
  permissions the way a real, Info.plist-having `.app` bundle would.**
  That's the most promising thing to verify first.
