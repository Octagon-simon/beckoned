import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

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

function bundleIdFromAppPath(appPath: string): string | undefined {
  const plistPath = `${appPath}/Contents/Info.plist`;
  if (!existsSync(plistPath)) return undefined;
  try {
    const plist = readFileSync(plistPath, "utf8");
    const match = plist.match(/<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/);
    return match?.[1];
  } catch {
    return undefined;
  }
}

/**
 * Walks up the process tree from `startPid` looking for the nearest
 * ancestor living inside a .app bundle (an editor's integrated terminal, a
 * standalone terminal app, ...) and returns that app's CFBundleIdentifier.
 * Best-effort: a bounded number of hops, returns undefined on any failure
 * or if nothing is found — this must never throw or hang the hook script.
 */
export function findAncestorAppBundleId(startPid: number): string | undefined {
  let pid = startPid;
  for (let hop = 0; hop < 12; hop++) {
    const execPath = getExecutablePath(pid);
    const appPath = execPath?.match(APP_PATH_RE)?.[1];
    if (appPath) {
      const bundleId = bundleIdFromAppPath(appPath);
      if (bundleId) return bundleId;
    }
    const ppid = getParentPid(pid);
    if (!ppid || ppid <= 1) break;
    pid = ppid;
  }
  return undefined;
}
