import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";

export interface AncestorApp {
  bundleId: string;
  /** Human-friendly name for the notification body — CFBundleDisplayName/Name if present, else the .app filename itself (reliably readable either way, e.g. "Antigravity IDE"). */
  appName: string;
  /**
   * Path to the app's bundled CLI, if it's a VS Code fork (Antigravity,
   * VS Code itself, Cursor, Windsurf, ... all place one at
   * `Contents/Resources/app/bin/<name>`, confirmed live for Antigravity).
   * Lets a click reuse the exact already-open window for a project via
   * `<cli> -r <path>`, instead of just bringing the app forward generically
   * — no per-editor bundle-id registry needed, this works for any fork.
   */
  cliPath?: string;
}

// Shared by every VS Code fork so far checked (just Antigravity, but the
// convention is Electron/VS-Code-wide, not Antigravity-specific).
const VSCODE_FORK_BIN_DIR = "Contents/Resources/app/bin";

function findVscodeForkCli(appPath: string): string | undefined {
  const binDir = join(appPath, VSCODE_FORK_BIN_DIR);
  if (!existsSync(binDir)) return undefined;
  try {
    for (const entry of readdirSync(binDir)) {
      const full = join(binDir, entry);
      const stat = statSync(full);
      // Executable bit for owner/group/other — good enough to distinguish
      // the CLI from any stray non-executable file in the same directory.
      if (stat.isFile() && (stat.mode & 0o111) !== 0) return full;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function getParentPid(pid: number): number | null {
  try {
    const out = execFileSync("ps", ["-o", "ppid=", "-p", String(pid)], { encoding: "utf8" }).trim();
    const ppid = parseInt(out, 10);
    return Number.isFinite(ppid) && ppid > 0 ? ppid : null;
  } catch {
    return null;
  }
}

function getExecutablePath(pid: number): string | null {
  try {
    const out = execFileSync("ps", ["-o", "comm=", "-p", String(pid)], { encoding: "utf8" }).trim();
    return out || null;
  } catch {
    return null;
  }
}

// Outermost (leftmost) .app in the path — deliberately non-greedy so a
// nested helper (".../Antigravity IDE.app/Contents/Frameworks/Antigravity
// IDE Helper.app/Contents/MacOS/...") resolves to the main app, not the
// helper. Confirmed live: the greedy version picked the helper, whose
// bundle id doesn't correspond to an activatable, user-facing app.
const APP_PATH_RE = /^(.*?\.app)\//;

function appInfoFromAppPath(appPath: string): AncestorApp | undefined {
  const plistPath = `${appPath}/Contents/Info.plist`;
  const fallbackName = basename(appPath, ".app");
  if (!existsSync(plistPath)) return undefined;
  try {
    const plist = readFileSync(plistPath, "utf8");
    const bundleId = plist.match(/<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/)?.[1];
    if (!bundleId) return undefined;
    const name =
      plist.match(/<key>CFBundleDisplayName<\/key>\s*<string>([^<]+)<\/string>/)?.[1] ??
      plist.match(/<key>CFBundleName<\/key>\s*<string>([^<]+)<\/string>/)?.[1] ??
      fallbackName;
    return { bundleId, appName: name, cliPath: findVscodeForkCli(appPath) };
  } catch {
    return undefined;
  }
}

/**
 * Walks up the process tree from `startPid` looking for the nearest
 * ancestor living inside a .app bundle (an editor's integrated terminal, a
 * standalone terminal app, ...) and returns that app's identity. Best-
 * effort: a bounded number of hops, returns undefined on any failure or if
 * nothing is found — this must never throw or hang the hook script.
 */
export function findAncestorApp(startPid: number): AncestorApp | undefined {
  let pid = startPid;
  for (let hop = 0; hop < 12; hop++) {
    const execPath = getExecutablePath(pid);
    const appPath = execPath?.match(APP_PATH_RE)?.[1];
    if (appPath) {
      const info = appInfoFromAppPath(appPath);
      if (info) return info;
    }
    const ppid = getParentPid(pid);
    if (!ppid || ppid <= 1) break;
    pid = ppid;
  }
  return undefined;
}
