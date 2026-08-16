import { execFile } from "node:child_process";

// AppleScript string-literal escaping (not shell escaping — execFile already
// passes argv without a shell). Backslash first, so we don't double-escape
// the backslashes we just inserted for the quotes.
function escapeForAppleScript(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function notifyViaOsascript(title: string, subtitle: string, message: string): void {
  const script =
    `display notification "${escapeForAppleScript(message)}" ` +
    `with title "${escapeForAppleScript(title)}" ` +
    `subtitle "${escapeForAppleScript(subtitle)}"`;
  execFile("osascript", ["-e", script], (err) => {
    if (err) console.error("[beckon] notification failed:", err.message);
  });
}

function notifyViaTerminalNotifier(title: string, subtitle: string, message: string): void {
  // No -execute/-open: clicking just dismisses it. osascript's bare
  // `display notification` instead gets attributed to Script Editor, whose
  // default click action reveals the originating script in Finder — exactly
  // the surprise we're avoiding by using this instead.
  const args = ["-title", title, "-subtitle", subtitle, "-message", message];
  execFile("terminal-notifier", args, (err) => {
    if (err) console.error("[beckon] notification failed:", err.message);
  });
}

// Checked once per process, not per notification — avoids spawning an extra
// `which` for every single event.
let hasTerminalNotifier: boolean | undefined;
function checkTerminalNotifier(cb: (has: boolean) => void): void {
  if (hasTerminalNotifier !== undefined) return cb(hasTerminalNotifier);
  execFile("which", ["terminal-notifier"], (err) => {
    hasTerminalNotifier = !err;
    cb(hasTerminalNotifier);
  });
}

/**
 * Fires a native macOS notification banner. Prefers `terminal-notifier`
 * (proper click behavior — see notifyViaTerminalNotifier), falls back to
 * osascript so beckon still works on a machine without it installed.
 * Fire-and-forget — a failure here should never take the daemon down.
 */
export function notifyMac(title: string, subtitle: string, message: string): void {
  checkTerminalNotifier((has) => {
    if (has) notifyViaTerminalNotifier(title, subtitle, message);
    else notifyViaOsascript(title, subtitle, message);
  });
}
