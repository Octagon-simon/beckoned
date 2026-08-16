import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { buildFocusCommand } from "./focus.js";

// launchd services get a minimal PATH (/usr/bin:/bin:/usr/sbin:/sbin) that
// excludes Homebrew's bin dirs — `which`/bare-name lookup fails inside the
// daemon even though it works fine in an interactive shell (confirmed live:
// notifications kept falling back to osascript despite terminal-notifier
// being installed). Check known absolute install locations instead of
// relying on PATH resolution at all.
const TERMINAL_NOTIFIER_CANDIDATES = [
  "/opt/homebrew/bin/terminal-notifier", // Homebrew, Apple Silicon
  "/usr/local/bin/terminal-notifier", // Homebrew, Intel
];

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

function notifyViaTerminalNotifier(
  binPath: string,
  title: string,
  subtitle: string,
  message: string,
  focusQuery?: string,
): void {
  const args = ["-title", title, "-subtitle", subtitle, "-message", message];
  if (focusQuery) {
    // Click-to-focus: raise the window whose title contains this text (best
    // effort — needs Accessibility permission, see README). Without a
    // focusQuery, clicking just dismisses the notification, same as before.
    args.push("-execute", buildFocusCommand(focusQuery));
  }
  execFile(binPath, args, (err) => {
    if (err) console.error("[beckon] notification failed:", err.message);
  });
}

// Resolved once per process, not per notification.
let terminalNotifierPath: string | null | undefined;
function resolveTerminalNotifier(): string | null {
  if (terminalNotifierPath !== undefined) return terminalNotifierPath;
  terminalNotifierPath = TERMINAL_NOTIFIER_CANDIDATES.find(existsSync) ?? null;
  return terminalNotifierPath;
}

/**
 * Fires a native macOS notification banner. Prefers `terminal-notifier`
 * (proper click behavior — see notifyViaTerminalNotifier), falls back to
 * osascript so beckon still works on a machine without it installed — the
 * osascript path has no click-action support at all, so `focusQuery` only
 * has an effect via terminal-notifier. Fire-and-forget — a failure here
 * should never take the daemon down.
 */
export function notifyMac(title: string, subtitle: string, message: string, focusQuery?: string): void {
  const binPath = resolveTerminalNotifier();
  if (binPath) notifyViaTerminalNotifier(binPath, title, subtitle, message, focusQuery);
  else notifyViaOsascript(title, subtitle, message);
}
