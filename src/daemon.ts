import { createServer, type Socket } from "node:net";
import { mkdirSync, unlinkSync } from "node:fs";
import { notifyMac } from "./notify.js";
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
  const last = lastNotifiedAt.get(event.sessionId) ?? 0;
  if (event.receivedAt - last < DEBOUNCE_MS) return;
  lastNotifiedAt.set(event.sessionId, event.receivedAt);
  notifyMac("Claude needs you", event.project, labelFor(event.kind));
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
