import { createServer, type Socket } from "node:net";
import { mkdirSync, unlinkSync } from "node:fs";
import { notifyMac } from "./notify.js";
import { pushToNtfy } from "./ntfy.js";
import { readConfig } from "./config.js";
import { BECKON_DIR, SOCKET_PATH } from "./paths.js";
import type { BeckonEvent } from "./types.js";

const KIND_LABELS: Record<string, string> = {
  permission_prompt: "needs permission to run something",
  idle_prompt: "is waiting on you",
  agent_needs_input: "needs input",
  agent_completed: "finished a task",
};

function labelFor(kind: string): string {
  return KIND_LABELS[kind] ?? kind.replace(/_/g, " ");
}

// A burst of hook fires from the same session (several tool calls awaiting
// approval in a row) should read as one notification, not a flood.
const DEBOUNCE_MS = 4000;
const lastNotifiedAt = new Map<string, number>();

function handleEvent(event: BeckonEvent): void {
  console.log("[beckon] event received:", JSON.stringify(event));
  const last = lastNotifiedAt.get(event.sessionId) ?? 0;
  if (event.receivedAt - last < DEBOUNCE_MS) {
    console.log("[beckon] debounced, skipping");
    return;
  }
  lastNotifiedAt.set(event.sessionId, event.receivedAt);

  const label = labelFor(event.kind);
  // Project + the editor/terminal it's running in — readable, and doubles
  // as a preview of what clicking will bring forward. A raw session-id
  // fragment was here first for disambiguation, but wasn't legible enough
  // to be useful (confirmed live) — dropped in favor of this.
  const subtitle = event.appName ? `${event.project} · ${event.appName}` : event.project;
  notifyMac("Claude needs you", subtitle, label, {
    activateBundleId: event.appBundleId,
    editorCliPath: event.editorCliPath,
    cwd: event.cwd,
  });
  // Re-read on every event (cheap, debounced to ~1 per 4s per session) so a
  // topic set up after the daemon started takes effect without a restart.
  // Plain hyphen, not an em dash — ntfy's Title goes out as an HTTP header,
  // which fetch() requires to be ASCII-range (confirmed live: an em dash
  // here throws "Cannot convert argument to a ByteString").
  pushToNtfy(`Claude - ${event.project}`, label, readConfig());
}

function handleConnection(socket: Socket): void {
  let buffer = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk) => {
    buffer += chunk;
    let idx: number;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      try {
        handleEvent(JSON.parse(line) as BeckonEvent);
      } catch {
        // Malformed line from a misbehaving client — ignore, never crash the daemon.
      }
    }
  });
  socket.on("error", () => undefined);
}

export function startDaemon(): void {
  mkdirSync(BECKON_DIR, { recursive: true });
  try {
    unlinkSync(SOCKET_PATH);
  } catch {
    // No stale socket left over from a previous run — fine.
  }

  const server = createServer(handleConnection);
  server.on("error", (err) => {
    console.error("[beckon] daemon error:", err);
  });
  server.listen(SOCKET_PATH, () => {
    console.log(`[beckon] listening on ${SOCKET_PATH}`);
  });

  const shutdown = (): void => {
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
