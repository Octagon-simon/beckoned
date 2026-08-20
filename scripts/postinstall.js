#!/usr/bin/env node
// npm's postinstall hook. Deliberately does the *build* step only — never
// registers launchd agents or writes to ~/.claude/settings.json. Those are
// system-wide, user-visible changes, and a postinstall script can run
// non-interactively (CI, sudo, whatever invoked `npm install -g`) where
// silently mutating the user's launchd state or editor config would be a
// bad surprise. `beckoned-setup` (scripts/setup.sh) is the explicit,
// user-run step for that.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { platform } from "node:os";

const ROOT_DIR = dirname(dirname(fileURLToPath(import.meta.url)));

if (platform() !== "darwin") {
  console.log("[beckoned] macOS-only for now — installed the CLI, but there's no native notifier for this platform yet.");
  process.exit(0);
}

const notifierBin = join(ROOT_DIR, "native", "Beckoned.app", "Contents", "MacOS", "beckoned-notifier");
const buildScript = join(ROOT_DIR, "scripts", "build-notifier.sh");

if (existsSync(notifierBin)) {
  console.log("[beckoned] native notifier already built.");
} else {
  try {
    execFileSync("which", ["swiftc"], { stdio: "ignore" });
  } catch {
    console.log(`[beckoned] swiftc not found (install Xcode Command Line Tools: xcode-select --install) — skipping native notifier build for now. Run it later with: ${buildScript}`);
    process.exit(0);
  }
  console.log("[beckoned] compiling native notifier...");
  try {
    execFileSync(buildScript, { stdio: "inherit" });
  } catch {
    // Never fail the npm install over this — notify.ts already degrades
    // gracefully (logs and no-ops) if the binary ends up missing.
    console.error(`[beckoned] native notifier build failed — you can retry later with: ${buildScript}`);
    process.exit(0);
  }
}

console.log("");
console.log("beckoned installed. Run `beckoned-setup` to register it as a background service and get the Claude Code hook snippet.");
