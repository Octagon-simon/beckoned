import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

// Bounded so a deeply nested path (or a filesystem loop) can't hang this —
// 20 hops is far more than any real monorepo nesting needs.
const MAX_HOPS = 20;

/**
 * Walks up from `cwd` looking for the nearest ancestor with a `.git` entry
 * (a directory for a normal repo, a file for a worktree or submodule) and
 * returns that as the real workspace root. Falls back to `cwd` itself if
 * nothing is found.
 *
 * Exists because `-r <path>` (the VS-Code-fork CLI flag used to reuse an
 * already-open window) needs an exact match against the window's actual
 * workspace root — confirmed live against Antigravity: passing a monorepo
 * subpackage path instead of the repo root it's nested in does not reuse
 * the already-open window for that repo. A session's `cwd` is often that
 * subpackage, not the root the editor actually has open, so the reuse
 * target needs this resolved separately from whatever `cwd` is used for
 * display (the specific subpackage name is more useful to read at a
 * glance than the shared repo name, so that's left alone).
 */
export function findWorkspaceRoot(cwd: string): string {
  let dir = cwd;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    if (existsSync(join(dir, ".git"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break; // reached filesystem root
    dir = parent;
  }
  return cwd;
}
