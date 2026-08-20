import { createConnection } from "node:net";
import { basename } from "node:path";
import { SOCKET_PATH } from "./paths.js";
import { findAncestorApp } from "./ancestorApp.js";
import type { HookPayload, BeckonedEvent } from "./types.js";

// Claude Code's Notification hooks are non-blocking (exit code is ignored),
// but stay defensive anyway: never let a slow/missing daemon add latency or
// hang the user's session. Both stdin reading and the socket write are capped.
const TIMEOUT_MS = 300;

function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => (data += chunk));
    process.stdin.on("end", () => resolve(data));
    setTimeout(() => resolve(data), TIMEOUT_MS);
  });
}

/** Reads one Notification hook payload from stdin and forwards it to the beckoned daemon, if running. */
export async function runHook(): Promise<void> {
  const raw = await readStdin();
  let payload: HookPayload;
  try {
    payload = JSON.parse(raw) as HookPayload;
  } catch {
    return; // Nothing parseable — no-op, never break the session over it.
  }
  if (!payload.cwd || !payload.session_id) return;

  // This hook process is a descendant of the actual terminal/editor app at
  // the moment it's invoked — the daemon has no such relationship to any
  // particular window, so this can only be resolved here, not there.
  const app = findAncestorApp(process.pid);

  const event: BeckonedEvent = {
    source: "claude-code",
    sessionId: payload.session_id,
    project: basename(payload.cwd),
    cwd: payload.cwd,
    kind: payload.notification_type || payload.hook_event_name || "unknown",
    receivedAt: Date.now(),
    appBundleId: app?.bundleId,
    appName: app?.appName,
    editorCliPath: app?.cliPath,
  };

  await new Promise<void>((resolve) => {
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
