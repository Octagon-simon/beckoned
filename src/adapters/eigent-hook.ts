import { createConnection } from "node:net";
import { SOCKET_PATH } from "../paths.js";
import type { BeckonedEvent } from "../types.js";

const TIMEOUT_MS = 300;

// Eigent's own bundle id (electron-builder.json's appId) — hardcoded, not
// detected via process ancestry the way the other adapters do. Eigent's
// backend (where this hook actually runs, see backend/app/utils/notify.py)
// isn't necessarily a child process of the Electron app at all — it can
// run standalone (Docker, a separately-started uvicorn process) — so
// there's nothing reliable to walk up to. Clicking can only ever bring the
// whole app forward; Eigent has no per-task window/tab to reuse the way
// Claude Code or Antigravity do.
const EIGENT_BUNDLE_ID = "com.eigent.app";

interface EigentNotifyPayload {
  event?: "human_input_requested" | "task_end" | string;
  taskId?: string;
  agentName?: string;
  question?: string;
  timestamp?: number;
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
 * Reads one payload from Eigent's EIGENT_NOTIFY_COMMAND
 * (backend/app/utils/notify.py, a patch added to Eigent's own source — see
 * EXTENDING.md, Eigent had no hook system at all before this) off stdin and
 * forwards it to the beckoned daemon. Unlike the other adapters, Eigent's
 * notify.py doesn't read a response back — it's pure fire-and-forget, no
 * hook "contract" to answer — so this never writes anything to stdout.
 */
export async function runEigentHook(): Promise<void> {
  const raw = await readStdin();
  let payload: EigentNotifyPayload = {};
  try {
    payload = JSON.parse(raw) as EigentNotifyPayload;
  } catch {
    return; // Nothing parseable — no-op, matches src/hook.ts's own behavior.
  }

  const taskId = payload.taskId ?? "unknown";
  const base = {
    source: "eigent" as const,
    sessionId: taskId,
    // No filesystem project for a task-id-based tool — the agent name (if
    // present) is the most readable thing available.
    project: payload.agentName ? `Eigent · ${payload.agentName}` : "Eigent",
    cwd: "",
    receivedAt: Date.now(),
    appBundleId: EIGENT_BUNDLE_ID,
    appName: "Eigent",
  };

  if (payload.event === "human_input_requested") {
    await send({ ...base, kind: "agent_needs_input" });
  } else if (payload.event === "task_end") {
    await send({ ...base, kind: "agent_completed" });
  }
  // Unknown event — silently ignored, matching every other adapter's
  // defensive posture (never throw, never hang the caller).
}
