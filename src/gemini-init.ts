import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const OPT_DIR = join(homedir(), ".beckoned", "opt");
const HOOK_JS = join(OPT_DIR, "dist", "bin", "beckoned-gemini-cli-hook.js");
const SETTINGS_PATH = join(homedir(), ".gemini", "settings.json");

/**
 * Merges beckoned's hooks into the GLOBAL `~/.gemini/settings.json` — run
 * once per machine, not per project. Confirmed live this is genuinely a
 * global registration path for Gemini CLI (unlike Antigravity, which has
 * none), gated only by Gemini CLI's own per-project folder-trust dialog,
 * which stays the user's call and isn't touched here.
 */
export function runGeminiInit(): void {
  if (!existsSync(HOOK_JS)) {
    console.error(`[beckoned] ${HOOK_JS} not found — run \`beckoned-setup\` first.`);
    process.exitCode = 1;
    return;
  }

  mkdirSync(join(homedir(), ".gemini"), { recursive: true });

  let config: Record<string, unknown> = {};
  if (existsSync(SETTINGS_PATH)) {
    try {
      config = JSON.parse(readFileSync(SETTINGS_PATH, "utf8")) as Record<string, unknown>;
    } catch {
      console.error(`[beckoned] ${SETTINGS_PATH} exists but isn't valid JSON — fix or remove it first.`);
      process.exitCode = 1;
      return;
    }
  }

  const existingHooks = (config.hooks as Record<string, unknown> | undefined) ?? {};
  const command = `${process.execPath} ${HOOK_JS}`;
  config.hooks = {
    ...existingHooks,
    Notification: [{ hooks: [{ type: "command", command, timeout: 10000 }] }],
    SessionEnd: [{ hooks: [{ type: "command", command, timeout: 10000 }] }],
  };

  writeFileSync(SETTINGS_PATH, JSON.stringify(config, null, 2) + "\n");
  console.log(`[beckoned] wrote ${SETTINGS_PATH}`);
  console.log(
    "This covers every project — but Gemini CLI still gates hooks behind its own per-project folder-trust dialog. " +
      "If a project doesn't show notifications, check /permissions inside a gemini session there.",
  );
}
