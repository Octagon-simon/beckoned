import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const OPT_DIR = join(homedir(), ".beckoned", "opt");
const HOOK_JS = join(OPT_DIR, "dist", "bin", "beckoned-antigravity-hook.js");

/**
 * Writes (or merges into) `.agents/hooks.json` in the current directory —
 * Antigravity's agent-panel hooks are project-local only; two candidate
 * global paths (`~/.gemini/<product>/hooks.json` and `~/.gemini/settings.json`'s
 * `hooks` key) were tested live and confirmed NOT to work, see EXTENDING.md.
 * Until/unless a real global path turns up, this is the practical fix:
 * one command per project instead of hand-writing JSON each time.
 *
 * Uses `process.execPath` (the node binary actually running this script,
 * not a `command -v node` guess) for the hook command — same reasoning as
 * scripts/setup.sh's NODE_PATH, just resolved a different way since this
 * runs as JS, not shell.
 */
export function runAntigravityInit(): void {
  if (!existsSync(HOOK_JS)) {
    console.error(`[beckoned] ${HOOK_JS} not found — run \`beckoned-setup\` first.`);
    process.exitCode = 1;
    return;
  }

  const hooksDir = join(process.cwd(), ".agents");
  const hooksPath = join(hooksDir, "hooks.json");
  mkdirSync(hooksDir, { recursive: true });

  let config: Record<string, unknown> = {};
  if (existsSync(hooksPath)) {
    try {
      config = JSON.parse(readFileSync(hooksPath, "utf8")) as Record<string, unknown>;
    } catch {
      console.error(`[beckoned] ${hooksPath} exists but isn't valid JSON — fix or remove it first.`);
      process.exitCode = 1;
      return;
    }
  }

  const command = `${process.execPath} ${HOOK_JS}`;
  config.beckoned = {
    PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: `${command} PreToolUse`, timeout: 10 }] }],
    PostToolUse: [{ matcher: "*", hooks: [{ type: "command", command: `${command} PostToolUse`, timeout: 10 }] }],
    Stop: [{ type: "command", command: `${command} Stop`, timeout: 10 }],
  };

  writeFileSync(hooksPath, JSON.stringify(config, null, 2) + "\n");
  console.log(`[beckoned] wrote ${hooksPath}`);
  console.log("Add .agents/ to this project's .gitignore — it bakes in this machine's node path, never share it.");
}
