import { createServer, type Socket } from "node:net";
import { mkdirSync, unlinkSync } from "node:fs";
import { basename } from "node:path";
import { notifyMac } from "./notify.js";
import { pushToNtfy } from "./ntfy.js";
import { readConfig } from "./config.js";
import { findWorkspaceRoot } from "./workspaceRoot.js";
import { BECKONED_DIR, SOCKET_PATH } from "./paths.js";
import type { BeckonedEvent } from "./types.js";

const KIND_LABELS: Record<string, string> = {
  permission_prompt: "needs permission to run something",
  idle_prompt: "is waiting on you",
  agent_needs_input: "needs input",
  agent_completed: "finished a task",
  test: "is set up and working",
};

function labelFor(kind: string): string {
  if (kind.startsWith("tool:")) {
    const tool = kind.slice("tool:".length).replace(/_/g, " ");
    // Some tool names already read as a verb phrase (e.g. "run_command" ->
    // "run command"), so blindly prepending "wants to run" doubles it into
    // "wants to run run command" — strip a leading "run " if present.
    const trimmed = tool.startsWith("run ") ? tool.slice("run ".length) : tool;
    return `wants to run ${trimmed}`;
  }
  return KIND_LABELS[kind] ?? kind.replace(/_/g, " ");
}

const SOURCE_TITLES: Record<BeckonedEvent["source"], string> = {
  "claude-code": "Claude needs you",
  antigravity: "Antigravity needs you",
  eigent: "Eigent needs you",
  "gemini-cli": "Gemini needs you",
  test: "beckoned",
};

// A burst of hook fires from the same session (several tool calls awaiting
// approval in a row) should read as one notification, not a flood.
const DEBOUNCE_MS = 4000;
const lastNotifiedAt = new Map<string, number>();

// Antigravity's PreToolUse can't tell in advance whether a given tool call
// will auto-resolve or actually pause for a human (confirmed live, and by
// asking Antigravity itself — see BeckonedEvent's phase/correlationKey
// doc). So a "pending" event is held here for delayMs before it becomes a
// real notification, and gets cancelled if the matching "resolved" event
// (same correlationKey, sent once PostToolUse fires) arrives first.
const pendingTimers = new Map<string, NodeJS.Timeout>();

function handleEvent(event: BeckonedEvent): void {
  console.log("[beckoned] event received:", JSON.stringify(event));

  if (event.phase === "resolved") {
    const timer = event.correlationKey ? pendingTimers.get(event.correlationKey) : undefined;
    if (timer) {
      clearTimeout(timer);
      pendingTimers.delete(event.correlationKey!);
      console.log("[beckoned] pending notification cancelled (resolved on its own):", event.correlationKey);
    }
    return;
  }

  if (event.phase === "pending" && event.delayMs) {
    const key = event.correlationKey!;
    const timer = setTimeout(() => {
      pendingTimers.delete(key);
      notifyNow(event);
    }, event.delayMs);
    pendingTimers.set(key, timer);
    return;
  }

  notifyNow(event);
}

function notifyNow(event: BeckonedEvent): void {
  const last = lastNotifiedAt.get(event.sessionId) ?? 0;
  if (Date.now() - last < DEBOUNCE_MS) {
    console.log("[beckoned] debounced, skipping");
    return;
  }
  lastNotifiedAt.set(event.sessionId, Date.now());

  const label = labelFor(event.kind);
  // `event.cwd` is often a monorepo subpackage, or several folders deeper
  // still (a session working inside afriex/packages/business-web/assets/images,
  // say), not the folder the editor actually has open as its workspace
  // root. Two things need this root, for different reasons:
  //   - the reuse call (`-r <path>`) needs an exact match against it, or
  //     it won't reuse the already-open window at all (confirmed live).
  //   - the displayed project name needs it too — `event.project` alone
  //     is just the deepest folder's name (e.g. "images"), which reads as
  //     meaningless on its own once a session is nested more than one
  //     level deep. Showing just the repo name ("afriex") instead reads
  //     clearly; a root+leaf combo like "afriex/images" was tried and
  //     rejected live, since it implies "images" sits directly under the
  //     repo root, which is misleading when it's actually several levels
  //     deeper than that.
  const root = event.cwd ? findWorkspaceRoot(event.cwd) : undefined;
  const displayProject = root ? basename(root) : event.project;
  // Project + the editor/terminal it's running in — readable, and doubles
  // as a preview of what clicking will bring forward. A raw session-id
  // fragment was here first for disambiguation, but wasn't legible enough
  // to be useful (confirmed live) — dropped in favor of this.
  const subtitle = event.appName ? `${displayProject} · ${event.appName}` : displayProject;
  notifyMac(SOURCE_TITLES[event.source], subtitle, label, {
    activateBundleId: event.appBundleId,
    editorCliPath: event.editorCliPath,
    cwd: root ?? event.cwd,
  });
  // Re-read on every event (cheap, debounced to ~1 per 4s per session) so a
  // topic set up after the daemon started takes effect without a restart.
  // Plain hyphen, not an em dash — ntfy's Title goes out as an HTTP header,
  // which fetch() requires to be ASCII-range (confirmed live: an em dash
  // here throws "Cannot convert argument to a ByteString").
  pushToNtfy(`${SOURCE_TITLES[event.source]} - ${displayProject}`, label, readConfig());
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
        handleEvent(JSON.parse(line) as BeckonedEvent);
      } catch {
        // Malformed line from a misbehaving client — ignore, never crash the daemon.
      }
    }
  });
  socket.on("error", () => undefined);
}

export function startDaemon(): void {
  mkdirSync(BECKONED_DIR, { recursive: true });
  try {
    unlinkSync(SOCKET_PATH);
  } catch {
    // No stale socket left over from a previous run — fine.
  }

  const server = createServer(handleConnection);
  server.on("error", (err) => {
    console.error("[beckoned] daemon error:", err);
  });
  server.listen(SOCKET_PATH, () => {
    console.log(`[beckoned] listening on ${SOCKET_PATH}`);
  });

  const shutdown = (): void => {
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
