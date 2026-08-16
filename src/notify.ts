import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// dist/src/notify.js -> ../../native/Beckon.app (repo root, two levels up
// from dist/src). Built by scripts/build-notifier.sh.
const NOTIFIER_BIN = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "native",
  "Beckon.app",
  "Contents",
  "MacOS",
  "beckon-notifier",
);

/**
 * Fires a native macOS notification via the beckon-notifier helper — a
 * small signed .app bundle (native/BeckonNotifier) built specifically to
 * give beckon a real sender identity, since neither osascript (attributed
 * to Script Editor) nor terminal-notifier (its own generic identity, and a
 * click action that never worked reliably) could do that. See
 * docs/known-issues/notification-sender-identity.md.
 *
 * `activateBundleId`, when known, brings that app forward on click (no
 * Accessibility permission needed for whole-app activation — only a
 * specific window/tab would need that, which this doesn't attempt).
 * Fire-and-forget — a failure here should never take the daemon down.
 */
export function notifyMac(title: string, subtitle: string, message: string, activateBundleId?: string): void {
  if (!existsSync(NOTIFIER_BIN)) {
    console.error(`[beckon] notifier binary missing at ${NOTIFIER_BIN} — run scripts/build-notifier.sh`);
    return;
  }
  const args = ["-title", title, "-subtitle", subtitle, "-message", message];
  if (activateBundleId) args.push("-activate", activateBundleId);
  execFile(NOTIFIER_BIN, args, (err, _stdout, stderr) => {
    if (err) console.error("[beckon] notification failed:", err.message, stderr);
  });
}
