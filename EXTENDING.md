# Extending beckoned to other tools

beckoned's daemon and socket protocol are already tool-agnostic, see
`src/types.ts`'s `BeckonedEvent`. What's tool-specific is only the **adapter**:
a small script that translates one tool's own "I need you" signal into that
generic event and forwards it over the Unix socket at `~/.beckoned/beckoned.sock`.

`src/hook.ts` (built as `beckoned-hook`) is the reference adapter, for Claude
Code. Read it before writing a new one. Every adapter follows the same
three steps: **get the tool's native signal, map it to a `BeckonedEvent`,
write one line of JSON to the socket, defensively** (never hang, never throw,
skip silently if the daemon isn't running).

## Before writing an adapter: verify, don't guess

A tool can only get an adapter if it does at least one of these:

1. **Runs an external program on an event** (Claude Code's `Notification`
   hook, Codex's `notify` config). This is the clean case, same shape as
   `beckoned-hook`.
2. **Writes an observable log/file on the event.** A log-tailing adapter is
   possible but fragile (format changes silently break it), so it's the
   fallback of last resort, not the first choice.
3. **Neither.** Some tools (chat-style desktop apps in particular) may
   already fire their own native OS notification when they need you. If so,
   there's nothing for beckoned to hook into or add. Aggregating
   notifications *other apps* generate themselves would mean reading
   macOS's Notification Center database, which is heavily locked down and
   not something a third-party tool can rely on. Don't force an adapter
   onto a tool that doesn't need one.

**Do not port a config snippet from memory or a blog post without testing it
against a real install of the tool.** Two adapters that look identical can
differ in exactly the way that matters (see Codex below).

## Click-to-focus reuse: a real destructive bug, and what fixed it

This applies to every adapter that sets `editorCliPath` (Claude Code,
Antigravity, Gemini CLI so far), since they all go through the same
`-r <path>` reuse call in `native/BeckonedNotifier/main.swift`, not
something specific to one tool.

`-r <path>` only "reuses" a window when `path` exactly matches an
already-open workspace root. A session's `cwd` is often a monorepo
subpackage several folders below that root, so `src/workspaceRoot.ts`
walks up looking for the nearest `.git` before it's ever used as the
reuse target (the *displayed* project name in the notification stays the
raw leaf folder's parent repo name, not the deep subpackage, since a bare
leaf name like "images" reads as meaningless on its own).

That still isn't the whole story. Found live, the destructive way: if the
target path doesn't match anything currently open, `-r` doesn't reliably
just open a new window, it can **silently replace the workspace root of
whatever window is currently active**, discarding what someone was
actually working in. So `-r` is now only ever run after independently
confirming the target is genuinely already open, via `--status`.

`--status` itself hides a second trap: it prints **two different
listings**, and they can disagree. Its process table shows live windows
as `window [N] (<root> — <file>)`, and it was seen live to simply be
missing genuinely-open windows, two real open projects didn't appear in
it at all in one capture, while a separate section further down,
`Workspace Stats:`, listing the same shape as
`|  Window (<root> — <file>)`, was complete and accurate in that same
capture. Parse the `Workspace Stats` lines, not the process table.

`--status` is also slow on its own, about 2.7 seconds measured live, has
nothing to do with anything beckoned adds. Running it synchronously at
click time turned "click to focus" into a multi-second wait. Fixed by
kicking it off asynchronously the moment a notification is *posted*
instead (`refreshOpenWorkspaces`, cached per CLI path, guarded by a lock
since the background refresh and a click can race), so by the time a
human actually reacts and clicks, which is almost always more than a
couple of seconds later, the answer is already cached and the click
itself never blocks on a subprocess. If nothing is cached yet for a given
CLI (first notification since the agent started), it fails safe: skip the
reuse call, just activate the app generically, never risk the destructive
path over an unlucky race.

## Status

| Tool | Status | Notes |
|---|---|---|
| Claude Code | ✅ Built, verified live | `src/hook.ts`. Global `Notification` hook in `~/.claude/settings.json`, JSON payload on **stdin**. Matchers: `permission_prompt`, `idle_prompt`, `agent_needs_input`, `agent_completed`. |
| Codex CLI | 📋 Documented, **not built or tested** | `notify = ["…"]` in `~/.codex/config.toml` (must be user-level, not project-local). Key difference from Claude Code: the JSON payload arrives as a **trailing argv argument**, not stdin, so porting `beckoned-hook`'s stdin-read logic as-is would silently do nothing. From public docs and community posts only; it currently appears to fire only on task completion (`agent-turn-complete`), not on approval prompts, and that needs confirming against a real install before relying on it. |
| Gemini CLI | ✅ Built, verified live | `src/adapters/gemini-cli-hook.ts`, built as `beckoned-gemini-cli-hook`. Real `Notification` and `SessionEnd` hooks, JSON on **stdin**, snake_case fields exactly matching the docs shipped inside the actual install (`docs/hooks/reference.md` in the npm package, more reliable than any web page): `session_id`/`cwd`/`hook_event_name`/`timestamp`, plus `notification_type`/`message`/`details` for `Notification` and `reason` for `SessionEnd`. Real captured payload for a permission prompt: `{"hook_event_name":"Notification","notification_type":"ToolPermission","message":"Tool Confirm Shell Command requires execution","details":{"type":"exec","title":"Confirm Shell Command","command":"docker --version","rootCommand":"docker"}}`. `SessionEnd` fires 2 to 3 times in quick succession on exit, all `reason: "exit"`, harmless since the daemon already debounces same-session events within 4 seconds; only `reason: "exit"` triggers a notification, `"clear"`/`"logout"`/`"prompt_input_exit"`/`"other"` are skipped as either "still present" or too ambiguous to guess at. Both events are advisory-only, no decision to answer, unlike Claude Code's hook there's no output contract to honor at all. **Registration is genuinely global**, `~/.gemini/settings.json`'s `hooks` object (confirmed live, `beckoned-gemini-init` merges into it, run once per machine), unlike Antigravity. The catch: Gemini CLI gates ALL config-sourced hooks (global or project) behind its own per-project folder-trust dialog, `security.folderTrust.enabled` defaults to `true` per the authoritative settings reference table (a separate prose doc claims "disabled by default", it's wrong, don't trust it over the reference table). An untrusted folder silently drops every hook with no visible error unless `--debug` happens to surface `debugLogger.warn`, which it may not. Asking Gemini CLI itself to self-diagnose this got a mostly-plausible but partly-wrong answer: it claimed a `schemas/settings.schema.json` ships locally (it doesn't) and that folder trust defaults to disabled (backwards, confirmed against `this.folderTrust = params.folderTrust ?? false` plus the settings reference table showing the real default is `true`). One claim, `hooksConfig.enabled` as a real settings field, turned out to genuinely exist in the source (`settings.hooksConfig.enabled` feeds `enableHooks`), just not confirmed as the actual fix, `enableHooks` defaults to `true` in the Config class regardless, and testing it further got cut short by an unrelated auth error. Point stands either way: verify a tool's self-diagnosis against its actual source, not just its own confident answer. |
| Antigravity (agent panel) | ✅ Built, verified live | `src/adapters/antigravity-hook.ts`, built as `beckoned-antigravity-hook`. Distinct from the editor-window-focus case above: this is Antigravity's own built-in AI agent, not a terminal running Claude Code inside it. Real hooks system confirmed against the docs shipped inside the app itself (`~/.gemini/<product>/builtin/skills/agy-customizations/docs/hooks.md`, more authoritative than any blog post): `.agents/hooks.json` per-project, JSON on **stdin**, `PreToolUse`/`PostToolUse` need a `matcher` group, `PreInvocation`/`PostInvocation`/`Stop` are flat handler lists. `PreToolUse` fires for *every* tool call, not just ones that pause for a human, confirmed live: `list_dir` resolves same-second, `run_command` and the built-in `ask_question` tool genuinely wait, and Antigravity confirmed (when asked directly) there's no way to know in advance which kind a given call is. So the adapter sends a "pending" event with a `delayMs` hold (immediate for `ask_question`, ~1.5s otherwise) and the daemon cancels it if the matching `PostToolUse` "resolved" event arrives first, see `BeckonedEvent`'s `phase`/`correlationKey`. `PreToolUse` always answers `{"decision": "ask"}`, never `allow`/`deny`, confirmed this only defers to Antigravity's own per-tool policy rather than forcing a prompt. Click-to-focus needed `findAncestorApp(process.pid)` (the hook subprocess is a child of Antigravity itself) to get an activation target at all; this was missing in the first build and confirmed live as a real bug (clicking did nothing) before being added. **Registration is project-local only.** Two candidate global paths were tried live and confirmed NOT to work: `~/.gemini/antigravity-ide/hooks.json` (a plausible per-product-namespace path) and `~/.gemini/settings.json`'s own `hooks` key (the file Gemini CLI itself uses, worth trying given Antigravity's hooks system is documented as evolved from Gemini CLI's). Neither fired a hook in a project with no local `.agents/hooks.json`. Until/unless a real global path turns up, `beckoned-antigravity-init` (`src/antigravity-init.ts`) is the mitigation: run once per project to write/merge `.agents/hooks.json` there, instead of hand-authoring JSON per project. |
| Eigent AI | ✅ Built (required patching Eigent's own source) | `src/adapters/eigent-hook.ts`, built as `beckoned-eigent-hook`. Eigent genuinely had no hook system (see below), so this isn't a pure beckoned-side adapter: a generic `EIGENT_NOTIFY_COMMAND` mechanism was added directly to Eigent's own fork (`backend/app/utils/notify.py`, new file), wired into the two real "needs a human" points found by reading the actual source: `HumanToolkit.ask_human_via_gui` (`backend/app/agent/toolkit/human_toolkit.py`, right before it blocks on `task_lock.get_human_input`) and workforce shutdown (`backend/app/utils/workforce.py`'s `stop()`, where `ActionEndData` is queued). Payload arrives on **stdin** as `{"event": "human_input_requested"|"task_end", "taskId", "agentName"?, "question"?, "timestamp"}`; unlike every other adapter here, Eigent's side never reads a response back, it's pure fire-and-forget with no contract to answer. No filesystem project/cwd concept (Eigent is task-id-based, not directory-based) so there's no click-to-reuse-window path, a click can only bring the whole app forward via its bundle id (`com.eigent.app`, hardcoded, not detected via process ancestry, since Eigent's backend isn't guaranteed to be a child process of the Electron app, e.g. it can run in Docker). Verified by directly invoking the real `fire_notify()` with `EIGENT_NOTIFY_COMMAND` pointed at the compiled adapter, confirmed both events reach the daemon and produce a correctly-labeled notification. **Not yet verified**: triggering it through Eigent's actual running GUI with a live agent, only the direct code-path was tested. |
| Claude Desktop | ❓ Not researched | Not a CLI, a chat GUI with MCP support. Searched specifically for this and found nothing conclusive either way: no documented hook system turned up, and no confirmation it already sends its own native notification on a pending tool-permission prompt. Genuinely unresolved, not just unchecked. Needs a real install to test, not more searching. |
| Kimi CLI | ❓ Not researched | |

## Adding one

1. Confirm the signal exists (see "verify, don't guess" above). Read that
   tool's actual docs, and ideally test against a real install.
2. Add `src/adapters/<tool>-hook.ts` following `src/hook.ts`'s shape: parse
   the tool's native payload, build a `BeckonedEvent` (set `source` to the
   tool's name, not `"claude-code"`), and write it to `SOCKET_PATH` the same
   defensive way (short timeout, silent no-op on any failure).
3. Add a `bin/beckoned-<tool>-hook.ts` entry point and register it in
   `package.json`'s `bin`.
4. Update this table and `scripts/setup.sh` (or a per-tool setup script)
   with that tool's actual registration step.
5. Test it live: trigger a real event from that tool and confirm a
   notification fires, the same way `beckoned-hook` was verified for Claude
   Code (a synthetic payload piped into the built adapter, then a real hook
   registration).

Once there are 2 to 3 real, verified adapters, a `beckoned setup` picker
(detect installed tools, offer to wire each one) becomes worth building.
With one adapter, there's nothing to pick between yet.
