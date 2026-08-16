import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

function escapeForAppleScript(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Writes a small AppleScript file that raises the frontmost window whose
 * title contains `query`, and returns the shell command that runs it —
 * meant for terminal-notifier's -execute (fires only when the notification
 * is clicked). Written to a file rather than inlined so we never have to
 * nest AppleScript-string-escaping inside shell-escaping inside a JS
 * template — the file path itself has no characters that need escaping.
 *
 * Best-effort: needs the "assistive access" (Accessibility) permission
 * granted once in System Settings → Privacy & Security → Accessibility
 * (see README) — without it this silently does nothing, same as if no
 * window matched. Works across editors System Events can see windows for
 * (Antigravity, VS Code, Cursor, Terminal, iTerm...), since it matches on
 * window title rather than needing each app's own scripting support.
 */
export function buildFocusCommand(query: string): string {
  const script = `
tell application "System Events"
  repeat with p in (every process whose visible is true)
    try
      set matchingWindows to (every window of p whose name contains "${escapeForAppleScript(query)}")
      if (count of matchingWindows) > 0 then
        set frontmost of p to true
        perform action "AXRaise" of (item 1 of matchingWindows)
        return
      end if
    end try
  end repeat
end tell
`.trim();
  const scriptPath = join(tmpdir(), `beckon-focus-${process.pid}-${Date.now()}.applescript`);
  writeFileSync(scriptPath, script);
  return `osascript ${scriptPath}`;
}
