import { createConnection } from "node:net";
import { basename } from "node:path";
import { findAncestorApp } from "../ancestorApp.js";
import { SOCKET_PATH } from "../paths.js";
import type { BeckonedEvent } from "../types.js";

// Same defensive posture as src/hook.ts: never let a slow/missing daemon
// add latency to the agent, or hang Antigravity's hook subprocess.
const TIMEOUT_MS = 300;

// ask_question is the one tool call confirmed live to always genuinely wait
// on a human — no cache-based auto-resolve to race against, so there's no
// reason to hold it. Every other tool goes through the pending/resolved
// dance in the daemon (see BeckonedEvent's doc) since Antigravity gave no
// way to know in advance which ones will pause.
const IMMEDIATE_TOOLS = new Set(["ask_question"]);
const PENDING_DELAY_MS = 1500;

interface AntigravityCommonPayload {
  conversationId?: string;
  workspacePaths?: string[];
}
interface AntigravityPreToolUsePayload extends AntigravityCommonPayload {
  stepIdx?: number;
  toolCall?: { name?: string; args?: Record<string, unknown> };
}
interface AntigravityPostToolUsePayload extends AntigravityCommonPayload {
  stepIdx?: number;
}
interface AntigravityStopPayload extends AntigravityCommonPayload {
  fullyIdle?: boolean;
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
 * Reads one Antigravity lifecycle-hook payload from stdin, forwards it to
 * the beckoned daemon if relevant, and always answers on stdout per
 * Antigravity's own hook contract (`.agents/hooks.json`'s
 * PreToolUse/PostToolUse/Stop, confirmed live against a real install — see
 * docs shipped at `~/.gemini/<product>/builtin/skills/agy-customizations/docs/hooks.md`,
 * where <product> is antigravity, antigravity-ide, or antigravity-cli).
 *
 * `eventName` comes from the hook's own `command` string in hooks.json
 * (Antigravity has no separate arg — the event name is baked into the
 * command itself, e.g. `beckoned-antigravity-hook PreToolUse`).
 */
export async function runAntigravityHook(eventName: string | undefined): Promise<void> {
  const raw = await readStdin();
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    // Unreadable payload — still must answer the hook contract below.
  }

  const cwd = (payload as AntigravityCommonPayload).workspacePaths?.[0] ?? process.cwd();
  const sessionId = (payload as AntigravityCommonPayload).conversationId ?? "unknown";
  // This hook subprocess is spawned by Antigravity itself (per hooks.md:
  // run via `sh -c`), so walking up its own process ancestry finds
  // Antigravity IDE.app the same way src/hook.ts finds whatever terminal/
  // editor is hosting a Claude Code session — without this, notifyMac gets
  // no activation target at all and a click just dismisses (confirmed live:
  // this was missing initially, and clicking did nothing).
  const app = findAncestorApp(process.pid);
  const base = {
    source: "antigravity" as const,
    sessionId,
    project: basename(cwd),
    cwd,
    receivedAt: Date.now(),
    appBundleId: app?.bundleId,
    appName: app?.appName,
    editorCliPath: app?.cliPath,
  };

  switch (eventName) {
    case "PreToolUse": {
      const toolName = (payload as AntigravityPreToolUsePayload).toolCall?.name ?? "unknown";
      const stepIdx = (payload as AntigravityPreToolUsePayload).stepIdx;
      const correlationKey = `${sessionId}:${stepIdx}`;
      await send({
        ...base,
        kind: `tool:${toolName}`,
        phase: "pending",
        correlationKey,
        delayMs: IMMEDIATE_TOOLS.has(toolName) ? 0 : PENDING_DELAY_MS,
      });
      // Never anything but "ask" — this hook only observes. "allow"/"deny"
      // would actually change what happens to a real tool call, and "ask"
      // is confirmed safe: it defers to Antigravity's own per-tool policy
      // rather than forcing a prompt (list_dir stayed instant under it).
      process.stdout.write(JSON.stringify({ decision: "ask" }));
      return;
    }
    case "PostToolUse": {
      const stepIdx = (payload as AntigravityPostToolUsePayload).stepIdx;
      await send({ ...base, kind: "tool_resolved", phase: "resolved", correlationKey: `${sessionId}:${stepIdx}` });
      process.stdout.write("{}");
      return;
    }
    case "Stop": {
      if ((payload as AntigravityStopPayload).fullyIdle !== false) {
        await send({ ...base, kind: "idle_prompt" });
      }
      process.stdout.write("{}");
      return;
    }
    default:
      // PreInvocation/PostInvocation carry nothing beckoned needs.
      process.stdout.write("{}");
      return;
  }
}
