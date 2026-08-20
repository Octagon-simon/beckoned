import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// dist/src/notify.js -> ../../native/Beckoned.app (repo root, two levels up
// from dist/src). Built by scripts/build-notifier.sh.
const NOTIFIER_BIN = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "native",
  "Beckoned.app",
  "Contents",
  "MacOS",
  "beckoned-notifier",
);

export interface ClickTarget {
  /** Brings the app forward generically — used when editorCliPath/cwd aren't available, or as the fallback if the CLI invocation itself fails. */
  activateBundleId?: string;
  /** A VS-Code-fork CLI path — when paired with `cwd`, reuses the exact already-open window for that project instead of just activating the app. */
  editorCliPath?: string;
  cwd?: string;
}

/**
 * Fires a native macOS notification via the beckoned-notifier helper — a
 * small signed .app bundle (native/BeckonedNotifier) built specifically to
 * give beckoned a real sender identity, since neither osascript (attributed
 * to Script Editor) nor terminal-notifier (its own generic identity, and a
 * click action that never worked reliably) could do that. See
 * docs/known-issues/notification-sender-identity.md.
 *
 * `target`, when known, brings the right thing forward on click: the exact
 * window (via the editor's own CLI, e.g. `code -r <path>`) if we found one,
 * else just the whole app. Neither needs Accessibility permission.
 * Fire-and-forget — a failure here should never take the daemon down.
 */
export function notifyMac(title: string, subtitle: string, message: string, target?: ClickTarget): void {
  if (!existsSync(NOTIFIER_BIN)) {
    console.error(`[beckoned] notifier binary missing at ${NOTIFIER_BIN} — run scripts/build-notifier.sh`);
    return;
  }
  const args = ["-title", title, "-subtitle", subtitle, "-message", message];
  if (target?.activateBundleId) args.push("-activate", target.activateBundleId);
  if (target?.editorCliPath && target.cwd) args.push("-reuseCli", target.editorCliPath, "-reuseProject", target.cwd);
  execFile(NOTIFIER_BIN, args, (err, _stdout, stderr) => {
    if (err) console.error("[beckoned] notification failed:", err.message, stderr);
  });
}
