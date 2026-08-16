# Extending beckon to other tools

beckon's daemon and socket protocol are already tool-agnostic — see
`src/types.ts`'s `BeckonEvent`. What's tool-specific is only the **adapter**:
a small script that translates one tool's own "I need you" signal into that
generic event and forwards it over the Unix socket at `~/.beckon/beckon.sock`.

`src/hook.ts` (built as `beckon-hook`) is the reference adapter, for Claude
Code. Read it before writing a new one — every adapter follows the same
three steps: **get the tool's native signal → map it to a `BeckonEvent` →
write one line of JSON to the socket, defensively (never hang, never throw,
skip silently if the daemon isn't running)**.

## Before writing an adapter: verify, don't guess

A tool can only get an adapter if it does at least one of these:

1. **Runs an external program on an event** (Claude Code's `Notification`
   hook, Codex's `notify` config) — the clean case, same shape as
   `beckon-hook`.
2. **Writes an observable log/file on the event** — a log-tailing adapter is
   possible but fragile (format changes silently break it) and is the
   fallback of last resort, not the first choice.
3. **Neither** — some tools (chat-style desktop apps in particular) may
   already fire their own native OS notification when they need you. If so,
   there's nothing for beckon to hook into or add — aggregating notifications
   *other apps* generate themselves would mean reading macOS's Notification
   Center database, which is heavily locked down and not something a
   third-party tool can rely on. Don't force an adapter onto a tool that
   doesn't need one.

**Do not port a config snippet from memory or a blog post without testing it
against a real install of the tool.** Two adapters that look identical can
differ in exactly the way that matters (see Codex below).

## Status

| Tool | Status | Notes |
|---|---|---|
| Claude Code | ✅ Built, verified live | `src/hook.ts`. Global `Notification` hook in `~/.claude/settings.json`, JSON payload on **stdin**. Matchers: `permission_prompt`, `idle_prompt`, `agent_needs_input`, `agent_completed`. |
| Codex CLI | 📋 Documented, **not built or tested** | `notify = ["…"]` in `~/.codex/config.toml` (must be user-level, not project-local). Key difference from Claude Code: the JSON payload arrives as a **trailing argv argument**, not stdin — porting `beckon-hook`'s stdin-read logic as-is would silently do nothing. From public docs/community posts only, currently appears to fire only on task completion (`agent-turn-complete`), not on approval prompts — needs confirming against a real install before relying on it. |
| Claude Desktop | ❓ Not researched | Not a CLI — a chat GUI with MCP support. No known hook system; may already send its own native notifications, in which case no adapter is meaningful (see "neither" case above). |
| Gemini CLI | ❓ Not researched | |
| Kimi CLI | ❓ Not researched | |
| Eigent AI | ❓ Not researched | |
| Antigravity | ❓ Not researched | As an editor it's mostly relevant to `focus.ts` (window-title matching already works generically here, not just for Claude Code), not as a separate event source. |

## Adding one

1. Confirm the signal exists (see "verify, don't guess" above) — read that
   tool's actual docs, ideally test against a real install.
2. Add `src/adapters/<tool>-hook.ts` following `src/hook.ts`'s shape: parse
   the tool's native payload → build a `BeckonEvent` (set `source` to the
   tool's name, not `"claude-code"`) → write it to `SOCKET_PATH` the same
   defensive way (short timeout, silent no-op on any failure).
3. Add a `bin/beckon-<tool>-hook.ts` entry point and register it in
   `package.json`'s `bin`.
4. Update this table and `scripts/install.sh` (or a per-tool install script)
   with that tool's actual registration step.
5. Test it live: trigger a real event from that tool and confirm a
   notification fires — the same way `beckon-hook` was verified for Claude
   Code (a synthetic payload piped into the built adapter, then a real hook
   registration).

Once there are 2–3 real, verified adapters, a `beckon setup` picker (detect
installed tools, offer to wire each one) becomes worth building. With one
adapter, there's nothing to pick between yet.
