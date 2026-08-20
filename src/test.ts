import { createConnection } from "node:net";
import { basename } from "node:path";
import { SOCKET_PATH } from "./paths.js";
import { findAncestorApp } from "./ancestorApp.js";
import type { BeckonedEvent } from "./types.js";

const TIMEOUT_MS = 2000;

/**
 * Fires one real event through the actual socket/daemon/notifier path, the
 * same one every adapter uses, so a fresh install can be checked end to end
 * without needing a real Claude Code/Antigravity/Gemini CLI/Eigent session
 * wired up first. Unlike `hook.ts`, this is invoked directly by a human
 * waiting on the result, so it talks back instead of failing silently.
 */
export async function runTest(): Promise<void> {
  const cwd = process.cwd();
  const app = findAncestorApp(process.pid);

  const event: BeckonedEvent = {
    source: "test",
    sessionId: `test-${Date.now()}`,
    project: basename(cwd),
    cwd,
    kind: "test",
    receivedAt: Date.now(),
    appBundleId: app?.bundleId,
    appName: app?.appName,
    editorCliPath: app?.cliPath,
  };

  const delivered = await new Promise<boolean>((resolve) => {
    const socket = createConnection(SOCKET_PATH);
    const done = (result: boolean): void => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(TIMEOUT_MS, () => done(false));
    socket.on("connect", () => socket.write(JSON.stringify(event) + "\n", () => done(true)));
    socket.on("error", () => done(false));
  });

  if (!delivered) {
    console.error(`Could not reach the beckoned daemon at ${SOCKET_PATH}.`);
    console.error("Is it running? Try `beckoned-setup` (or re-run it), then try this again.");
    process.exitCode = 1;
    return;
  }

  console.log("Sent. You should see a notification in a few seconds.");
  if (app?.appName) {
    console.log(`Click it and ${app.appName} should come forward, this window included.`);
  } else {
    console.log("Click it to confirm it responds, no window to reuse was detected for this terminal.");
  }
}
