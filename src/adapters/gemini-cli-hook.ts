import { createConnection } from "node:net";
import { basename } from "node:path";
import { findAncestorApp } from "../ancestorApp.js";
import { SOCKET_PATH } from "../paths.js";
import type { BeckonedEvent } from "../types.js";

const TIMEOUT_MS = 300;

interface GeminiHookPayload {
  session_id?: string;
  cwd?: string;
  hook_event_name?: string;
  timestamp?: string;
  // Notification
  notification_type?: string;
  message?: string;
  // SessionEnd
  reason?: "exit" | "clear" | "logout" | "prompt_input_exit" | "other";
}

function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => (data += chunk));
    process.stdin.on("end", () => resolve(data));
    setTimeout(() => resolve(data), TIMEOUT_MS);
  });
}

function send(event: BeckonedEvent): Promise<void> {
  return new Promise((resolve) => {
    const socket = createConnection(SOCKET_PATH);
    const done = (): void => {
      socket.destroy();
      resolve();
    };
    socket.setTimeout(TIMEOUT_MS, done);
    socket.on("connect", () => socket.write(JSON.stringify(event) + "\n", done));
    // Daemon not running, socket missing, permission error, etc. — fine, just skip.
    socket.on("error", done);
  });
}

/**
 * Reads one Gemini CLI hook payload from stdin and forwards it to the
 * beckoned daemon if relevant, then answers `{}` on stdout — both events
 * used here (`Notification`, `SessionEnd`) are documented as
 * observability/advisory only, no decision contract to honor, confirmed
 * live against a real install (v0.55.1): the actual stdin payload matched
 * docs/hooks/reference.md exactly, snake_case fields
 * (`session_id`/`cwd`/`hook_event_name`/`timestamp`), unlike Claude Code's
 * hook this one doesn't need to answer anything meaningful back.
 *
 * Registered globally in `~/.gemini/settings.json`'s `hooks` object (see
 * `src/gemini-init.ts`) — genuinely global, unlike Antigravity, though
 * gated per-project by Gemini CLI's own folder-trust dialog, which is the
 * user's call, not something this touches.
 */
export async function runGeminiCliHook(): Promise<void> {
  const raw = await readStdin();
  let payload: GeminiHookPayload = {};
  try {
    payload = JSON.parse(raw) as GeminiHookPayload;
  } catch {
    process.stdout.write("{}");
    return;
  }

  const cwd = payload.cwd ?? process.cwd();
  // This hook subprocess is a child of the shell gemini-cli itself is
  // running in, same relationship Claude Code's hook has to its own
  // terminal, so the same process-walk finds whatever's actually hosting
  // it (Terminal.app, iTerm, an editor's integrated terminal, ...).
  // Missing this was a real bug caught live: clicking the notification
  // did nothing since notifyMac had no activation target at all.
  const app = findAncestorApp(process.pid);
  const base = {
    source: "gemini-cli" as const,
    sessionId: payload.session_id ?? "unknown",
    project: basename(cwd),
    cwd,
    receivedAt: Date.now(),
    appBundleId: app?.bundleId,
    appName: app?.appName,
    editorCliPath: app?.cliPath,
  };

  if (payload.hook_event_name === "Notification") {
    // "ToolPermission" is the only notification_type documented/confirmed
    // live so far — anything else still genuinely means "needs you",
    // treated as the generic case rather than dropped.
    const kind = payload.notification_type === "ToolPermission" ? "permission_prompt" : "agent_needs_input";
    await send({ ...base, kind });
  } else if (payload.hook_event_name === "SessionEnd" && payload.reason === "exit") {
    // Only "exit" — confirmed live to fire (multiple times in quick
    // succession, harmless: the daemon already debounces per session).
    // Skipping "clear"/"logout"/"prompt_input_exit"/"other": the user is
    // still present for a /clear, and the rest are ambiguous enough not
    // to guess at.
    await send({ ...base, kind: "agent_completed" });
  }

  process.stdout.write("{}");
}
