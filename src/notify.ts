import { execFile } from "node:child_process";

// AppleScript string-literal escaping (not shell escaping — execFile already
// passes argv without a shell). Backslash first, so we don't double-escape
// the backslashes we just inserted for the quotes.
function escapeForAppleScript(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Fires a native macOS notification banner via osascript. Clicking it opens
 * a Finder window at this script's folder instead of just dismissing —
 * macOS attributes osascript's `display notification` to Script Editor by
 * design, with no known workaround (see docs/known-issues/notification-sender-identity.md).
 * terminal-notifier avoids that specific problem but showed as its own
 * generic identity rather than beckon's, so it's not used here.
 * Fire-and-forget — a failure here should never take the daemon down.
 */
export function notifyMac(title: string, subtitle: string, message: string): void {
  const script =
    `display notification "${escapeForAppleScript(message)}" ` +
    `with title "${escapeForAppleScript(title)}" ` +
    `subtitle "${escapeForAppleScript(subtitle)}"`;
  execFile("osascript", ["-e", script], (err, _stdout, stderr) => {
    if (err) console.error("[beckon] notification failed:", err.message, stderr);
  });
}
